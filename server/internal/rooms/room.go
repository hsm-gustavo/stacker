package rooms

import (
	"crypto/rand"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"sort"
	"sync/atomic"
	"time"

	"github.com/hsm-gustavo/stacker/server/internal/protocol"
)

const (
	MaxPlayersPerRoom        = 2
	DefaultEmptyRoomTTL      = 30 * time.Second
	DefaultCountdownDuration = 3 * time.Second

	outboundBufferSize    = 64
	snapshotHighWatermark = 48
)

// Config controls room timers and deterministic hooks for tests.
type Config struct {
	EmptyRoomTTL      time.Duration
	CountdownDuration time.Duration
	Now               func() time.Time
	NextSeed          func() uint32
}

func (c Config) withDefaults() Config {
	if c.EmptyRoomTTL <= 0 {
		c.EmptyRoomTTL = DefaultEmptyRoomTTL
	}
	if c.CountdownDuration <= 0 {
		c.CountdownDuration = DefaultCountdownDuration
	}
	if c.Now == nil {
		c.Now = time.Now
	}
	if c.NextSeed == nil {
		c.NextSeed = cryptoUint32Seed
	}
	return c
}

// RoomSnapshot provides read-only metadata for HTTP endpoints without exposing internal memory.
type RoomSnapshot struct {
	RoomID      string             `json:"roomId"`
	Phase       protocol.RoomPhase `json:"phase"`
	PlayerCount int                `json:"playerCount"`
	MaxPlayers  int                `json:"maxPlayers"`
}

// JoinResult is returned when a WebSocket client requests admission to a Room.
type JoinResult struct {
	PlayerID string
	Outbound <-chan []byte
	ErrCode  protocol.ErrorCode
	ErrMsg   string
}

type joinRequest struct {
	nickname string
	reply    chan JoinResult
}

type clientCommand struct {
	playerID string
	envelope protocol.InboundEnvelope
}

type playerSession struct {
	id        string
	slot      int
	nickname  string
	ready     bool
	wins      int
	lastStats protocol.MatchStats
	outCh     chan []byte
}

// Room runs a dedicated event-loop goroutine managing up to 2 players via channels.
type Room struct {
	id       string
	cfg      Config
	onExpire func(roomID string, room *Room)

	joinCh  chan joinRequest
	leaveCh chan string
	msgCh   chan clientCommand
	snapCh  chan chan RoomSnapshot
	stopCh  chan struct{}
	doneCh  chan struct{}

	// Mutable state owned exclusively by run() goroutine.
	phase      protocol.RoomPhase
	matchCount int
	players    map[string]*playerSession
	garbageRNG mulberry32
}

var playerSeq uint64

func newRoom(id string, cfg Config, onExpire func(roomID string, room *Room)) *Room {
	r := &Room{
		id:       id,
		cfg:      cfg.withDefaults(),
		onExpire: onExpire,
		joinCh:   make(chan joinRequest),
		leaveCh:  make(chan string, 8),
		msgCh:    make(chan clientCommand, 64),
		snapCh:   make(chan chan RoomSnapshot),
		stopCh:   make(chan struct{}),
		doneCh:   make(chan struct{}),
		phase:    protocol.PhaseWaiting,
		players:  make(map[string]*playerSession, MaxPlayersPerRoom),
	}
	go r.run()
	return r
}

// ID returns the immutable normalized room identifier.
func (r *Room) ID() string {
	return r.id
}

// Done returns a channel closed once the room's event-loop goroutine has exited.
func (r *Room) Done() <-chan struct{} {
	return r.doneCh
}

// Join admits a player into the room if capacity permits and the room is still alive.
func (r *Room) Join(nickname string) (JoinResult, bool) {
	req := joinRequest{
		nickname: protocol.NormalizeNickname(nickname),
		reply:    make(chan JoinResult, 1),
	}
	select {
	case r.joinCh <- req:
		select {
		case res := <-req.reply:
			return res, true
		case <-r.doneCh:
			return JoinResult{}, false
		}
	case <-r.doneCh:
		return JoinResult{}, false
	}
}

// Leave notifies the room actor that a player disconnected.
func (r *Room) Leave(playerID string) {
	if playerID == "" {
		return
	}
	select {
	case r.leaveCh <- playerID:
	case <-r.doneCh:
	}
}

// HandleMessage enqueues a client protocol envelope for sequential processing by the room actor.
func (r *Room) HandleMessage(playerID string, env protocol.InboundEnvelope) {
	select {
	case r.msgCh <- clientCommand{playerID: playerID, envelope: env}:
	case <-r.doneCh:
	}
}

// Snapshot queries current room metadata through the actor goroutine.
func (r *Room) Snapshot() (RoomSnapshot, bool) {
	reply := make(chan RoomSnapshot, 1)
	select {
	case r.snapCh <- reply:
		select {
		case snap := <-reply:
			return snap, true
		case <-r.doneCh:
			return RoomSnapshot{}, false
		}
	case <-r.doneCh:
		return RoomSnapshot{}, false
	}
}

// Stop terminates the room goroutine immediately.
func (r *Room) Stop() {
	select {
	case <-r.stopCh:
	default:
		close(r.stopCh)
	}
	<-r.doneCh
}

func (r *Room) run() {
	defer func() {
		for _, p := range r.players {
			close(p.outCh)
		}
		close(r.doneCh)
	}()

	emptyTimer := time.NewTimer(r.cfg.EmptyRoomTTL)
	emptyTimerActive := true
	defer emptyTimer.Stop()

	var countdownTimer *time.Timer
	var countdownCh <-chan time.Time
	countdownMatchID := 0
	stopCountdown := func() {
		if countdownTimer != nil {
			countdownTimer.Stop()
			countdownTimer = nil
			countdownCh = nil
		}
	}
	defer stopCountdown()

	stopEmptyTimer := func() {
		if !emptyTimerActive {
			return
		}
		if !emptyTimer.Stop() {
			select {
			case <-emptyTimer.C:
			default:
			}
		}
		emptyTimerActive = false
	}

	restartEmptyTimer := func() {
		stopEmptyTimer()
		emptyTimer.Reset(r.cfg.EmptyRoomTTL)
		emptyTimerActive = true
	}

	for {
		var emptyCh <-chan time.Time
		if emptyTimerActive {
			emptyCh = emptyTimer.C
		}

		select {
		case <-r.stopCh:
			if r.onExpire != nil {
				r.onExpire(r.id, r)
			}
			return

		case <-emptyCh:
			emptyTimerActive = false
			if len(r.players) == 0 {
				if r.onExpire != nil {
					r.onExpire(r.id, r)
				}
				return
			}

		case <-countdownCh:
			countdownCh = nil
			countdownTimer = nil
			if r.phase == protocol.PhaseCountdown && r.matchCount == countdownMatchID {
				r.phase = protocol.PhasePlaying
				r.broadcastRoomState()
			}

		case reply := <-r.snapCh:
			reply <- RoomSnapshot{
				RoomID:      r.id,
				Phase:       r.phase,
				PlayerCount: len(r.players),
				MaxPlayers:  MaxPlayersPerRoom,
			}

		case req := <-r.joinCh:
			if len(r.players) >= MaxPlayersPerRoom {
				req.reply <- JoinResult{
					ErrCode: protocol.ErrRoomFull,
					ErrMsg:  "esta sala já está com 2 jogadores ativos",
				}
				continue
			}

			stopEmptyTimer()

			// If a previous match ended and a new challenger joins the remaining player, return to waiting lobby.
			if r.phase == protocol.PhaseFinished && len(r.players) < MaxPlayersPerRoom {
				r.phase = protocol.PhaseWaiting
				for _, existing := range r.players {
					existing.ready = false
				}
			}

			slot := r.nextAvailableSlot()
			pid := fmt.Sprintf("p%d", atomic.AddUint64(&playerSeq, 1))
			session := &playerSession{
				id:       pid,
				slot:     slot,
				nickname: req.nickname,
				ready:    false,
				outCh:    make(chan []byte, outboundBufferSize),
			}
			r.players[pid] = session

			req.reply <- JoinResult{
				PlayerID: pid,
				Outbound: session.outCh,
			}

			r.broadcastRoomState()

		case pid := <-r.leaveCh:
			departing, exists := r.players[pid]
			if !exists {
				continue
			}
			delete(r.players, pid)
			close(departing.outCh)

			if r.isMatchActive() {
				stopCountdown()
				r.finishByDisconnect(departing)
			} else {
				for _, remaining := range r.players {
					remaining.ready = false
				}
				if r.phase == protocol.PhaseFinished {
					r.phase = protocol.PhaseWaiting
				}
			}

			if len(r.players) == 0 {
				restartEmptyTimer()
			} else {
				r.broadcastRoomState()
			}

		case cmd := <-r.msgCh:
			sender, exists := r.players[cmd.playerID]
			if !exists {
				continue
			}
			r.handleClientCommand(
				sender,
				cmd.envelope,
				func(matchID int) {
					stopCountdown()
					countdownMatchID = matchID
					countdownTimer = time.NewTimer(r.cfg.CountdownDuration)
					countdownCh = countdownTimer.C
				},
				stopCountdown,
			)
		}
	}
}

func (r *Room) handleClientCommand(
	sender *playerSession,
	env protocol.InboundEnvelope,
	startCountdown func(matchID int),
	stopCountdown func(),
) {
	switch env.Type {
	case protocol.TypePlayerReady:
		if r.isMatchActive() {
			r.sendError(sender, protocol.ErrInvalidState, "não é possível alterar ready durante a partida")
			return
		}
		var payload protocol.PlayerReadyPayload
		if err := json.Unmarshal(env.Payload, &payload); err != nil {
			r.sendError(sender, protocol.ErrBadPayload, "payload inválido para player_ready")
			return
		}
		sender.ready = payload.Ready

		if len(r.players) == MaxPlayersPerRoom && r.allPlayersReady() {
			r.startMatch(startCountdown)
			return
		}
		r.broadcastRoomState()

	case protocol.TypeSetNickname:
		if r.isMatchActive() || sender.ready {
			r.sendError(sender, protocol.ErrInvalidState, "desmarque ready antes de alterar o nickname")
			return
		}
		var payload protocol.SetNicknamePayload
		if err := json.Unmarshal(env.Payload, &payload); err != nil {
			r.sendError(sender, protocol.ErrBadPayload, "payload inválido para set_nickname")
			return
		}
		sender.nickname = protocol.NormalizeNickname(payload.Nickname)
		r.broadcastRoomState()

	case protocol.TypeJoinRoom:
		// Allow idempotent nickname refresh if already joined in the same room while unready.
		if r.isMatchActive() || sender.ready {
			return
		}
		var payload protocol.JoinRoomPayload
		if err := json.Unmarshal(env.Payload, &payload); err != nil {
			r.sendError(sender, protocol.ErrBadPayload, "payload inválido para join_room")
			return
		}
		if normalizedID, ok := protocol.NormalizeRoomID(payload.RoomID); ok && normalizedID == r.id {
			sender.nickname = protocol.NormalizeNickname(payload.Nickname)
			r.broadcastRoomState()
		}

	case protocol.TypeBoardState:
		if !r.isMatchActive() {
			return
		}
		var payload protocol.BoardStatePayload
		if err := json.Unmarshal(env.Payload, &payload); err != nil {
			r.sendError(sender, protocol.ErrBadPayload, "payload inválido para board_state")
			return
		}
		if err := payload.Validate(); err != nil {
			r.sendError(sender, protocol.ErrBadPayload, err.Error())
			return
		}
		sender.lastStats = payload.Stats

		opp := r.opponentOf(sender.id)
		if opp == nil {
			return
		}
		frame, err := protocol.EncodeMessage(protocol.TypeOpponentState, protocol.OpponentStatePayload{
			PlayerID:          sender.id,
			BoardStatePayload: payload,
		})
		if err == nil {
			sendSnapshotFrame(opp, frame)
		}

	case protocol.TypeSendGarbage:
		if !r.isMatchActive() {
			return
		}
		var payload protocol.SendGarbagePayload
		if err := json.Unmarshal(env.Payload, &payload); err != nil {
			r.sendError(sender, protocol.ErrBadPayload, "payload inválido para send_garbage")
			return
		}
		if err := payload.Validate(); err != nil {
			r.sendError(sender, protocol.ErrBadPayload, err.Error())
			return
		}

		opp := r.opponentOf(sender.id)
		if opp == nil {
			return
		}
		holeColumn := r.garbageRNG.IntN(protocol.BoardCols)
		r.sendCritical(opp, protocol.TypeReceiveGarbage, protocol.ReceiveGarbagePayload{
			Lines:      payload.Lines,
			HoleColumn: holeColumn,
		})

	case protocol.TypePlayerTopOut:
		if !r.isMatchActive() {
			return
		}
		var payload protocol.PlayerTopOutPayload
		if len(env.Payload) > 0 {
			if err := json.Unmarshal(env.Payload, &payload); err != nil {
				r.sendError(sender, protocol.ErrBadPayload, "payload inválido para player_top_out")
				return
			}
			sender.lastStats = payload.Stats
		}

		stopCountdown()
		r.finishByTopOut(sender)

	default:
		r.sendError(sender, protocol.ErrBadPayload, fmt.Sprintf("evento desconhecido: %q", env.Type))
	}
}

func (r *Room) startMatch(startCountdown func(matchID int)) {
	r.matchCount++
	seed := r.cfg.NextSeed()
	if seed == 0 {
		seed = 1
	}
	r.garbageRNG = newMulberry32(seed ^ 0x9E3779B9)
	r.phase = protocol.PhaseCountdown

	for _, p := range r.players {
		p.lastStats = protocol.MatchStats{}
	}

	startAt := r.cfg.Now().Add(r.cfg.CountdownDuration).UnixMilli()
	startCountdown(r.matchCount)

	r.broadcastRoomState()
	r.broadcastCritical(protocol.TypeMatchStart, protocol.MatchStartPayload{
		MatchID: r.matchCount,
		Seed:    seed,
		StartAt: startAt,
	})
}

func (r *Room) finishByTopOut(loser *playerSession) {
	r.phase = protocol.PhaseFinished
	winner := r.opponentOf(loser.id)
	winnerID := ""
	if winner != nil {
		winner.wins++
		winnerID = winner.id
	}

	results := make([]protocol.PlayerMatchResult, 0, len(r.players))
	for _, p := range r.sortedPlayers() {
		p.ready = false
		results = append(results, protocol.PlayerMatchResult{
			PlayerID: p.id,
			Slot:     p.slot,
			Nickname: p.nickname,
			Wins:     p.wins,
			Stats:    p.lastStats,
		})
	}

	r.broadcastCritical(protocol.TypeMatchEnd, protocol.MatchEndPayload{
		MatchID:  r.matchCount,
		WinnerID: winnerID,
		Reason:   protocol.ReasonOpponentTopOut,
		Players:  results,
	})
	r.broadcastRoomState()
}

func (r *Room) finishByDisconnect(departed *playerSession) {
	r.phase = protocol.PhaseFinished
	var winner *playerSession
	for _, p := range r.players {
		winner = p
		break
	}

	winnerID := ""
	results := make([]protocol.PlayerMatchResult, 0, 2)
	if winner != nil {
		winner.wins++
		winner.ready = false
		winnerID = winner.id
		results = append(results, protocol.PlayerMatchResult{
			PlayerID: winner.id,
			Slot:     winner.slot,
			Nickname: winner.nickname,
			Wins:     winner.wins,
			Stats:    winner.lastStats,
		})
	}
	results = append(results, protocol.PlayerMatchResult{
		PlayerID: departed.id,
		Slot:     departed.slot,
		Nickname: departed.nickname,
		Wins:     departed.wins,
		Stats:    departed.lastStats,
	})
	sort.Slice(results, func(i, j int) bool {
		return results[i].Slot < results[j].Slot
	})

	if winner != nil {
		r.sendCritical(winner, protocol.TypeMatchEnd, protocol.MatchEndPayload{
			MatchID:  r.matchCount,
			WinnerID: winnerID,
			Reason:   protocol.ReasonOpponentDisconnect,
			Players:  results,
		})
	}
}

func (r *Room) isMatchActive() bool {
	return r.phase == protocol.PhaseCountdown || r.phase == protocol.PhasePlaying
}

func (r *Room) allPlayersReady() bool {
	if len(r.players) < MaxPlayersPerRoom {
		return false
	}
	for _, p := range r.players {
		if !p.ready {
			return false
		}
	}
	return true
}

func (r *Room) nextAvailableSlot() int {
	usedSlot1 := false
	for _, p := range r.players {
		if p.slot == 1 {
			usedSlot1 = true
			break
		}
	}
	if !usedSlot1 {
		return 1
	}
	return 2
}

func (r *Room) opponentOf(playerID string) *playerSession {
	for id, p := range r.players {
		if id != playerID {
			return p
		}
	}
	return nil
}

func (r *Room) sortedPlayers() []*playerSession {
	list := make([]*playerSession, 0, len(r.players))
	for _, p := range r.players {
		list = append(list, p)
	}
	sort.Slice(list, func(i, j int) bool {
		return list[i].slot < list[j].slot
	})
	return list
}

func (r *Room) broadcastRoomState() {
	ordered := r.sortedPlayers()
	summaries := make([]protocol.PlayerSummary, 0, len(ordered))
	for _, p := range ordered {
		summaries = append(summaries, protocol.PlayerSummary{
			ID:       p.id,
			Slot:     p.slot,
			Nickname: p.nickname,
			Ready:    p.ready,
			Wins:     p.wins,
		})
	}

	for _, recipient := range ordered {
		r.sendCritical(recipient, protocol.TypeRoomState, protocol.RoomStatePayload{
			RoomID:     r.id,
			SelfID:     recipient.id,
			Phase:      r.phase,
			MatchCount: r.matchCount,
			Players:    summaries,
		})
	}
}

func (r *Room) broadcastCritical(msgType protocol.MessageType, payload any) {
	frame, err := protocol.EncodeMessage(msgType, payload)
	if err != nil {
		return
	}
	for _, p := range r.players {
		sendCriticalFrame(p, frame)
	}
}

func (r *Room) sendCritical(p *playerSession, msgType protocol.MessageType, payload any) {
	frame, err := protocol.EncodeMessage(msgType, payload)
	if err != nil {
		return
	}
	sendCriticalFrame(p, frame)
}

func (r *Room) sendError(p *playerSession, code protocol.ErrorCode, message string) {
	r.sendCritical(p, protocol.TypeError, protocol.ErrorPayload{
		Code:    code,
		Message: message,
	})
}

func sendCriticalFrame(p *playerSession, frame []byte) {
	select {
	case p.outCh <- frame:
	default:
		// Outbound buffer is completely saturated; drop oldest queued frame to ensure control delivery.
		select {
		case <-p.outCh:
		default:
		}
		select {
		case p.outCh <- frame:
		default:
		}
	}
}

func sendSnapshotFrame(p *playerSession, frame []byte) {
	if len(p.outCh) >= snapshotHighWatermark {
		return
	}
	select {
	case p.outCh <- frame:
	default:
	}
}

// mulberry32 matches client/src/engine/rng.ts for deterministic 32-bit PRNG sequences.
type mulberry32 struct {
	state uint32
}

func newMulberry32(seed uint32) mulberry32 {
	return mulberry32{state: seed}
}

func (m *mulberry32) nextUint32() uint32 {
	m.state += 0x6D2B79F5
	t := m.state
	t = (t ^ (t >> 15)) * (t | 1)
	t ^= t + (t^(t>>7))*(t|61)
	return t ^ (t >> 14)
}

func (m *mulberry32) IntN(bound int) int {
	if bound <= 1 {
		return 0
	}
	return int((uint64(m.nextUint32()) * uint64(bound)) >> 32)
}

func cryptoUint32Seed() uint32 {
	var buf [4]byte
	if _, err := rand.Read(buf[:]); err != nil {
		return uint32(time.Now().UnixNano()) | 1
	}
	val := binary.LittleEndian.Uint32(buf[:])
	if val == 0 {
		return 1
	}
	return val
}
