package protocol

import (
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"unicode"
	"unicode/utf8"
)

const (
	BoardCols       = 10
	BoardTotalRows  = 40
	BoardTotalCells = BoardCols * BoardTotalRows
	MaxGarbageLines = 20
	MaxNextQueueLen = 8
	MaxNicknameLen  = 20
)

// MessageType identifies every WebSocket event exchanged between client and server.
type MessageType string

const (
	// Client -> Server events (SPEC.md Section 5).
	TypeJoinRoom     MessageType = "join_room"
	TypePlayerReady  MessageType = "player_ready"
	TypeSetNickname  MessageType = "set_nickname"
	TypeBoardState   MessageType = "board_state"
	TypeSendGarbage  MessageType = "send_garbage"
	TypePlayerTopOut MessageType = "player_top_out"

	// Server -> Client events (SPEC.md Section 5).
	TypeRoomState      MessageType = "room_state"
	TypeMatchStart     MessageType = "match_start"
	TypeOpponentState  MessageType = "opponent_state"
	TypeReceiveGarbage MessageType = "receive_garbage"
	TypeMatchEnd       MessageType = "match_end"
	TypeError          MessageType = "error"
)

// RoomPhase represents the lifecycle state of a 1v1 room.
type RoomPhase string

const (
	PhaseWaiting   RoomPhase = "waiting"
	PhaseCountdown RoomPhase = "countdown"
	PhasePlaying   RoomPhase = "playing"
	PhaseFinished  RoomPhase = "finished"
)

// MatchEndReason explains why an active 1v1 match ended.
type MatchEndReason string

const (
	ReasonOpponentTopOut     MatchEndReason = "opponent_top_out"
	ReasonOpponentDisconnect MatchEndReason = "opponent_disconnect"
)

// ErrorCode provides machine-readable failure codes to WebSocket clients.
type ErrorCode string

const (
	ErrRoomNotFound ErrorCode = "room_not_found"
	ErrRoomFull     ErrorCode = "room_full"
	ErrInvalidState ErrorCode = "invalid_state"
	ErrBadPayload   ErrorCode = "bad_payload"
)

// InboundEnvelope is used to decode incoming JSON frames from a client.
type InboundEnvelope struct {
	Type    MessageType     `json:"type"`
	Payload json.RawMessage `json:"payload"`
}

// OutboundEnvelope wraps typed server payloads into compact JSON frames.
type OutboundEnvelope struct {
	Type    MessageType `json:"type"`
	Payload any         `json:"payload"`
}

// EncodeMessage serializes a server event into a single JSON byte slice.
func EncodeMessage(msgType MessageType, payload any) ([]byte, error) {
	return json.Marshal(OutboundEnvelope{
		Type:    msgType,
		Payload: payload,
	})
}

// JoinRoomPayload is sent by the client right after opening GET /ws.
type JoinRoomPayload struct {
	RoomID   string `json:"roomId"`
	Nickname string `json:"nickname"`
}

// PlayerReadyPayload toggles the player's readiness in waiting or finished (rematch) state.
type PlayerReadyPayload struct {
	Ready bool `json:"ready"`
}

// SetNicknamePayload updates the player's display name while unready in the lobby.
type SetNicknamePayload struct {
	Nickname string `json:"nickname"`
}

// ActivePieceState mirrors ActivePieceSnapshot from client/src/engine/types.ts.
type ActivePieceState struct {
	Type           string  `json:"type"`
	X              int     `json:"x"`
	Y              int     `json:"y"`
	GhostY         int     `json:"ghostY"`
	Rotation       int     `json:"rotation"`
	LockProgress   float64 `json:"lockProgress"`
	LockResetsUsed int     `json:"lockResetsUsed"`
}

// ActionBannerState mirrors ActionBanner from client/src/engine/types.ts.
type ActionBannerState struct {
	ID          int    `json:"id"`
	Label       string `json:"label"`
	BackToBack  bool   `json:"backToBack"`
	Combo       int    `json:"combo"`
	AttackLines int    `json:"attackLines"`
	ClearedRows []int  `json:"clearedRows"`
}

// MatchStats mirrors EngineStats from client/src/engine/types.ts.
type MatchStats struct {
	Ticks        int     `json:"ticks"`
	ElapsedMs    float64 `json:"elapsedMs"`
	LinesCleared int     `json:"linesCleared"`
	PiecesLocked int     `json:"piecesLocked"`
	AttacksSent  int     `json:"attacksSent"`
	Combo        int     `json:"combo"`
	BackToBack   bool    `json:"backToBack"`
}

// BoardStatePayload carries a compact snapshot of a player's 10x40 matrix and HUD queues.
type BoardStatePayload struct {
	// Cells is the Base64 encoding of the 400-byte Uint8Array board buffer (values 0..8).
	Cells          string             `json:"cells"`
	ActivePiece    *ActivePieceState  `json:"activePiece"`
	HoldPiece      *string            `json:"holdPiece"`
	HoldLocked     bool               `json:"holdLocked"`
	NextQueue      []string           `json:"nextQueue"`
	PendingGarbage int                `json:"pendingGarbage"`
	Stats          MatchStats         `json:"stats"`
	LastAction     *ActionBannerState `json:"lastAction"`
}

// Validate checks structural and bounds invariants before relaying BoardStatePayload to an opponent.
func (b *BoardStatePayload) Validate() error {
	if b.Cells == "" {
		return errors.New("cells buffer is required")
	}
	raw, err := base64.StdEncoding.DecodeString(b.Cells)
	if err != nil {
		return fmt.Errorf("invalid base64 cells: %w", err)
	}
	if len(raw) != BoardTotalCells {
		return fmt.Errorf("cells length must be %d, got %d", BoardTotalCells, len(raw))
	}
	for i, cell := range raw {
		if cell > 8 {
			return fmt.Errorf("invalid cell value %d at index %d", cell, i)
		}
	}
	if b.ActivePiece != nil {
		if !isValidPieceType(b.ActivePiece.Type) {
			return fmt.Errorf("invalid activePiece type %q", b.ActivePiece.Type)
		}
		if b.ActivePiece.Rotation < 0 || b.ActivePiece.Rotation > 3 {
			return fmt.Errorf("invalid activePiece rotation %d", b.ActivePiece.Rotation)
		}
	}
	if b.HoldPiece != nil && !isValidPieceType(*b.HoldPiece) {
		return fmt.Errorf("invalid holdPiece type %q", *b.HoldPiece)
	}
	if len(b.NextQueue) > MaxNextQueueLen {
		return fmt.Errorf("nextQueue exceeds maximum length %d", MaxNextQueueLen)
	}
	for _, piece := range b.NextQueue {
		if !isValidPieceType(piece) {
			return fmt.Errorf("invalid nextQueue piece %q", piece)
		}
	}
	if b.PendingGarbage < 0 || b.PendingGarbage > BoardTotalRows {
		return fmt.Errorf("invalid pendingGarbage %d", b.PendingGarbage)
	}
	if b.LastAction != nil && len(b.LastAction.ClearedRows) > 4 {
		return errors.New("clearedRows exceeds 4 lines")
	}
	return nil
}

// SendGarbagePayload requests sending net attack lines to the opponent.
type SendGarbagePayload struct {
	Lines int `json:"lines"`
}

// Validate ensures garbage attack batches are within legal bounds.
func (s SendGarbagePayload) Validate() error {
	if s.Lines < 1 || s.Lines > MaxGarbageLines {
		return fmt.Errorf("garbage lines must be between 1 and %d, got %d", MaxGarbageLines, s.Lines)
	}
	return nil
}

// PlayerTopOutPayload reports that the local player topped out.
type PlayerTopOutPayload struct {
	Stats MatchStats `json:"stats"`
}

// PlayerSummary represents a player slot inside room_state.
type PlayerSummary struct {
	ID       string `json:"id"`
	Slot     int    `json:"slot"`
	Nickname string `json:"nickname"`
	Ready    bool   `json:"ready"`
	Wins     int    `json:"wins"`
}

// RoomStatePayload synchronizes lobby and room membership state to connected clients.
type RoomStatePayload struct {
	RoomID     string          `json:"roomId"`
	SelfID     string          `json:"selfId"`
	Phase      RoomPhase       `json:"phase"`
	MatchCount int             `json:"matchCount"`
	Players    []PlayerSummary `json:"players"`
}

// MatchStartPayload delivers the shared 7-Bag PRNG seed and synchronized start timestamp.
type MatchStartPayload struct {
	MatchID int    `json:"matchId"`
	Seed    uint32 `json:"seed"`
	StartAt int64  `json:"startAt"`
}

// OpponentStatePayload relays the opponent's validated board snapshot.
type OpponentStatePayload struct {
	PlayerID string `json:"playerId"`
	BoardStatePayload
}

// ReceiveGarbagePayload delivers an attack batch with a deterministic hole column (0..9).
type ReceiveGarbagePayload struct {
	Lines      int `json:"lines"`
	HoleColumn int `json:"holeColumn"`
}

// PlayerMatchResult summarizes a participant's final telemetry in match_end.
type PlayerMatchResult struct {
	PlayerID string     `json:"playerId"`
	Slot     int        `json:"slot"`
	Nickname string     `json:"nickname"`
	Wins     int        `json:"wins"`
	Stats    MatchStats `json:"stats"`
}

// MatchEndPayload announces the winner and comparative stats when a match finishes.
type MatchEndPayload struct {
	MatchID  int                 `json:"matchId"`
	WinnerID string              `json:"winnerId"`
	Reason   MatchEndReason      `json:"reason"`
	Players  []PlayerMatchResult `json:"players"`
}

// ErrorPayload reports protocol or room-admission errors back to the client.
type ErrorPayload struct {
	Code    ErrorCode `json:"code"`
	Message string    `json:"message"`
}

// NormalizeRoomID trims, lowercases, and validates room identifiers ([a-z0-9-_], 2..32 chars).
func NormalizeRoomID(raw string) (string, bool) {
	cleaned := strings.ToLower(strings.TrimSpace(raw))
	if len(cleaned) < 2 || len(cleaned) > 32 {
		return "", false
	}
	for i := 0; i < len(cleaned); i++ {
		ch := cleaned[i]
		isAlphaNum := (ch >= 'a' && ch <= 'z') || (ch >= '0' && ch <= '9')
		isSep := ch == '-' || ch == '_'
		if !isAlphaNum && !isSep {
			return "", false
		}
	}
	return cleaned, true
}

// NormalizeNickname trims control characters, enforces MaxNicknameLen runes, and falls back to "Player".
func NormalizeNickname(raw string) string {
	var b strings.Builder
	b.Grow(len(raw))
	for _, r := range strings.TrimSpace(raw) {
		if unicode.IsControl(r) {
			continue
		}
		b.WriteRune(r)
	}
	cleaned := strings.TrimSpace(b.String())
	if cleaned == "" {
		return "Player"
	}
	if utf8.RuneCountInString(cleaned) > MaxNicknameLen {
		runes := []rune(cleaned)
		return strings.TrimSpace(string(runes[:MaxNicknameLen]))
	}
	return cleaned
}

func isValidPieceType(piece string) bool {
	switch piece {
	case "I", "O", "T", "S", "Z", "J", "L":
		return true
	default:
		return false
	}
}
