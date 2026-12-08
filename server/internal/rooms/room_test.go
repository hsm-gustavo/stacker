package rooms_test

import (
	"encoding/base64"
	"encoding/json"
	"testing"
	"time"

	"github.com/hsm-gustavo/stacker/server/internal/protocol"
	"github.com/hsm-gustavo/stacker/server/internal/rooms"
)

func mustPayload(t *testing.T, v any) json.RawMessage {
	t.Helper()
	b, err := json.Marshal(v)
	if err != nil {
		t.Fatalf("marshal payload: %v", err)
	}
	return b
}

func readNextOfType[T any](t *testing.T, ch <-chan []byte, want protocol.MessageType) T {
	t.Helper()
	deadline := time.After(2 * time.Second)
	for {
		select {
		case frame, ok := <-ch:
			if !ok {
				t.Fatalf("outbound channel closed while waiting for %q", want)
			}
			var env protocol.InboundEnvelope
			if err := json.Unmarshal(frame, &env); err != nil {
				t.Fatalf("unmarshal envelope: %v", err)
			}
			if env.Type != want {
				continue
			}
			var payload T
			if err := json.Unmarshal(env.Payload, &payload); err != nil {
				t.Fatalf("unmarshal %q payload: %v", want, err)
			}
			return payload
		case <-deadline:
			t.Fatalf("timed out waiting for message type %q", want)
		}
	}
}

func validBase64Board(fill byte) string {
	cells := make([]byte, protocol.BoardTotalCells)
	for i := range cells {
		cells[i] = fill
	}
	return base64.StdEncoding.EncodeToString(cells)
}

func TestRoomFullMatchLifecycleAndRematch(t *testing.T) {
	t.Parallel()

	seeds := []uint32{0x12345678, 0xCAFEBABE}
	seedIdx := 0

	hub := rooms.NewHub(rooms.Config{
		EmptyRoomTTL:      2 * time.Second,
		CountdownDuration: 30 * time.Millisecond,
		NextSeed: func() uint32 {
			s := seeds[seedIdx%len(seeds)]
			seedIdx++
			return s
		},
	})
	defer hub.Close()

	room, _, created, err := hub.CreateRoom("duel-alpha")
	if err != nil || !created {
		t.Fatalf("expected newly created room, got created=%v err=%v", created, err)
	}

	p1, ok := room.Join("Alice")
	if !ok || p1.ErrCode != "" {
		t.Fatalf("p1 join failed: ok=%v err=%s", ok, p1.ErrCode)
	}
	_ = readNextOfType[protocol.RoomStatePayload](t, p1.Outbound, protocol.TypeRoomState)

	p2, ok := room.Join("Bob")
	if !ok || p2.ErrCode != "" {
		t.Fatalf("p2 join failed: ok=%v err=%s", ok, p2.ErrCode)
	}
	_ = readNextOfType[protocol.RoomStatePayload](t, p1.Outbound, protocol.TypeRoomState)
	p2Initial := readNextOfType[protocol.RoomStatePayload](t, p2.Outbound, protocol.TypeRoomState)
	if len(p2Initial.Players) != 2 {
		t.Fatalf("expected 2 players in room_state, got %d", len(p2Initial.Players))
	}

	// 3rd player must be rejected with room_full.
	p3, ok := room.Join("Intruder")
	if !ok || p3.ErrCode != protocol.ErrRoomFull {
		t.Fatalf("expected room_full for 3rd player, got ok=%v code=%q", ok, p3.ErrCode)
	}

	// Update nickname while unready.
	room.HandleMessage(p1.PlayerID, protocol.InboundEnvelope{
		Type:    protocol.TypeSetNickname,
		Payload: mustPayload(t, protocol.SetNicknamePayload{Nickname: "AlicePro"}),
	})
	updatedState := readNextOfType[protocol.RoomStatePayload](t, p2.Outbound, protocol.TypeRoomState)
	if updatedState.Players[0].Nickname != "AlicePro" {
		t.Fatalf("expected updated nickname AlicePro, got %q", updatedState.Players[0].Nickname)
	}

	// Both players ready -> match_start with identical seed.
	room.HandleMessage(p1.PlayerID, protocol.InboundEnvelope{
		Type:    protocol.TypePlayerReady,
		Payload: mustPayload(t, protocol.PlayerReadyPayload{Ready: true}),
	})
	room.HandleMessage(p2.PlayerID, protocol.InboundEnvelope{
		Type:    protocol.TypePlayerReady,
		Payload: mustPayload(t, protocol.PlayerReadyPayload{Ready: true}),
	})

	start1 := readNextOfType[protocol.MatchStartPayload](t, p1.Outbound, protocol.TypeMatchStart)
	start2 := readNextOfType[protocol.MatchStartPayload](t, p2.Outbound, protocol.TypeMatchStart)
	if start1.Seed != 0x12345678 || start1.Seed != start2.Seed {
		t.Fatalf("expected matching seed 0x12345678, got p1=%x p2=%x", start1.Seed, start2.Seed)
	}
	if start1.MatchID != 1 {
		t.Fatalf("expected MatchID=1, got %d", start1.MatchID)
	}

	// Wait for countdown -> playing room_state transition.
	for {
		st := readNextOfType[protocol.RoomStatePayload](t, p1.Outbound, protocol.TypeRoomState)
		if st.Phase == protocol.PhasePlaying {
			break
		}
	}

	// Relay board_state from P1 -> opponent_state on P2.
	hold := "T"
	boardMsg := protocol.BoardStatePayload{
		Cells:          validBase64Board(1),
		HoldPiece:      &hold,
		HoldLocked:     true,
		NextQueue:      []string{"I", "O", "S", "Z", "L"},
		PendingGarbage: 2,
		Stats: protocol.MatchStats{
			LinesCleared: 4,
			AttacksSent:  4,
		},
	}
	room.HandleMessage(p1.PlayerID, protocol.InboundEnvelope{
		Type:    protocol.TypeBoardState,
		Payload: mustPayload(t, boardMsg),
	})

	oppState := readNextOfType[protocol.OpponentStatePayload](t, p2.Outbound, protocol.TypeOpponentState)
	if oppState.PlayerID != p1.PlayerID || oppState.Stats.LinesCleared != 4 {
		t.Fatalf("unexpected opponent_state: %+v", oppState)
	}

	// Invalid board_state returns bad_payload error to sender.
	room.HandleMessage(p1.PlayerID, protocol.InboundEnvelope{
		Type:    protocol.TypeBoardState,
		Payload: mustPayload(t, protocol.BoardStatePayload{Cells: "not-400-bytes"}),
	})
	errMsg := readNextOfType[protocol.ErrorPayload](t, p1.Outbound, protocol.TypeError)
	if errMsg.Code != protocol.ErrBadPayload {
		t.Fatalf("expected bad_payload error, got %+v", errMsg)
	}

	// send_garbage from P1 -> receive_garbage on P2 with deterministic holeColumn in [0..9].
	room.HandleMessage(p1.PlayerID, protocol.InboundEnvelope{
		Type:    protocol.TypeSendGarbage,
		Payload: mustPayload(t, protocol.SendGarbagePayload{Lines: 4}),
	})
	garb := readNextOfType[protocol.ReceiveGarbagePayload](t, p2.Outbound, protocol.TypeReceiveGarbage)
	if garb.Lines != 4 || garb.HoleColumn < 0 || garb.HoleColumn >= protocol.BoardCols {
		t.Fatalf("invalid receive_garbage payload: %+v", garb)
	}

	// P2 tops out -> P1 wins Match 1.
	room.HandleMessage(p2.PlayerID, protocol.InboundEnvelope{
		Type: protocol.TypePlayerTopOut,
		Payload: mustPayload(t, protocol.PlayerTopOutPayload{
			Stats: protocol.MatchStats{LinesCleared: 1, PiecesLocked: 18},
		}),
	})
	end1 := readNextOfType[protocol.MatchEndPayload](t, p1.Outbound, protocol.TypeMatchEnd)
	end2 := readNextOfType[protocol.MatchEndPayload](t, p2.Outbound, protocol.TypeMatchEnd)
	if end1.WinnerID != p1.PlayerID || end2.WinnerID != p1.PlayerID {
		t.Fatalf("expected P1 (%s) as winner, got %+v", p1.PlayerID, end1)
	}
	if end1.Reason != protocol.ReasonOpponentTopOut {
		t.Fatalf("expected opponent_top_out reason, got %s", end1.Reason)
	}

	// Rematch: both players ready again -> Match 2 starts with second seed.
	room.HandleMessage(p1.PlayerID, protocol.InboundEnvelope{
		Type:    protocol.TypePlayerReady,
		Payload: mustPayload(t, protocol.PlayerReadyPayload{Ready: true}),
	})
	room.HandleMessage(p2.PlayerID, protocol.InboundEnvelope{
		Type:    protocol.TypePlayerReady,
		Payload: mustPayload(t, protocol.PlayerReadyPayload{Ready: true}),
	})

	rematch1 := readNextOfType[protocol.MatchStartPayload](t, p1.Outbound, protocol.TypeMatchStart)
	rematch2 := readNextOfType[protocol.MatchStartPayload](t, p2.Outbound, protocol.TypeMatchStart)
	if rematch1.MatchID != 2 || rematch1.Seed != 0xCAFEBABE || rematch2.Seed != 0xCAFEBABE {
		t.Fatalf("unexpected rematch start payloads: p1=%+v p2=%+v", rematch1, rematch2)
	}

	// Mid-match disconnect awards win to remaining player.
	room.Leave(p1.PlayerID)
	disconnectEnd := readNextOfType[protocol.MatchEndPayload](t, p2.Outbound, protocol.TypeMatchEnd)
	if disconnectEnd.WinnerID != p2.PlayerID || disconnectEnd.Reason != protocol.ReasonOpponentDisconnect {
		t.Fatalf("expected P2 win by opponent_disconnect, got %+v", disconnectEnd)
	}
}

func TestEmptyRoomAutomaticCleanup(t *testing.T) {
	t.Parallel()

	hub := rooms.NewHub(rooms.Config{
		EmptyRoomTTL: 45 * time.Millisecond,
	})
	defer hub.Close()

	// 1. An untouched room expires after EmptyRoomTTL.
	roomA, _, _, err := hub.CreateRoom("ephemeral-a")
	if err != nil {
		t.Fatalf("create roomA: %v", err)
	}
	select {
	case <-roomA.Done():
	case <-time.After(1 * time.Second):
		t.Fatal("expected untouched empty roomA to expire")
	}
	if _, exists := hub.GetRoom("ephemeral-a"); exists {
		t.Fatal("expected expired roomA to be removed from Hub")
	}

	// 2. Joining cancels expiry; leaving restarts the timer and cleans up after TTL.
	roomB, _, _, err := hub.CreateRoom("ephemeral-b")
	if err != nil {
		t.Fatalf("create roomB: %v", err)
	}
	joined, ok := roomB.Join("SoloTester")
	if !ok || joined.ErrCode != "" {
		t.Fatalf("join roomB failed: ok=%v code=%s", ok, joined.ErrCode)
	}

	// Stay connected longer than EmptyRoomTTL: room must remain alive.
	time.Sleep(80 * time.Millisecond)
	if _, exists := hub.GetRoom("ephemeral-b"); !exists {
		t.Fatal("occupied roomB must not expire while player is connected")
	}

	// Player leaves -> EmptyRoomTTL restarts -> room expires.
	roomB.Leave(joined.PlayerID)
	select {
	case <-roomB.Done():
	case <-time.After(1 * time.Second):
		t.Fatal("expected roomB to expire after last player left")
	}
	if hub.Count() != 0 {
		t.Fatalf("expected hub count 0 after cleanup, got %d", hub.Count())
	}
}
