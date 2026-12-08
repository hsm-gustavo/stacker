package protocol_test

import (
	"encoding/base64"
	"strings"
	"testing"

	"github.com/hsm-gustavo/stacker/server/internal/protocol"
)

func TestNormalizeRoomID(t *testing.T) {
	t.Parallel()

	id, ok := protocol.NormalizeRoomID("  Duel_42-A ")
	if !ok || id != "duel_42-a" {
		t.Fatalf("expected duel_42-a, got %q (ok=%v)", id, ok)
	}

	invalid := []string{"", "a", "bad/room", "space here", strings.Repeat("x", 33)}
	for _, raw := range invalid {
		if _, ok := protocol.NormalizeRoomID(raw); ok {
			t.Errorf("expected %q to be rejected", raw)
		}
	}
}

func TestNormalizeNickname(t *testing.T) {
	t.Parallel()

	if got := protocol.NormalizeNickname("   \n\t "); got != "Player" {
		t.Fatalf("expected fallback Player, got %q", got)
	}
	long := "JogadorMuitoLongoDemais12345"
	if got := protocol.NormalizeNickname(long); len([]rune(got)) != protocol.MaxNicknameLen {
		t.Fatalf("expected nickname clamped to %d runes, got %q", protocol.MaxNicknameLen, got)
	}
}

func TestBoardStateAndGarbageValidation(t *testing.T) {
	t.Parallel()

	raw := make([]byte, protocol.BoardTotalCells)
	raw[399] = 8
	valid := protocol.BoardStatePayload{
		Cells:          base64.StdEncoding.EncodeToString(raw),
		NextQueue:      []string{"I", "O", "T", "S", "Z"},
		PendingGarbage: 4,
	}
	if err := valid.Validate(); err != nil {
		t.Fatalf("expected valid board payload, got %v", err)
	}

	raw[0] = 99
	invalidCell := valid
	invalidCell.Cells = base64.StdEncoding.EncodeToString(raw)
	if err := invalidCell.Validate(); err == nil {
		t.Fatal("expected out-of-range cell value 99 to fail validation")
	}

	if err := (protocol.SendGarbagePayload{Lines: 0}).Validate(); err == nil {
		t.Fatal("expected 0 garbage lines to fail validation")
	}
	if err := (protocol.SendGarbagePayload{Lines: 4}).Validate(); err != nil {
		t.Fatalf("expected 4 garbage lines to validate, got %v", err)
	}
}
