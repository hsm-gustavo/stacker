package rooms

import (
	"crypto/rand"
	"errors"
	"sync"

	"github.com/hsm-gustavo/stacker/server/internal/protocol"
)

const roomIDAlphabet = "abcdefghjkmnpqrstuvwxyz23456789"

// ErrInvalidRoomID indicates that a requested room ID does not satisfy [a-z0-9-_] (2..32 chars).
var ErrInvalidRoomID = errors.New("invalid room id")

// Hub maintains the active registry of 1v1 rooms.
type Hub struct {
	cfg   Config
	mu    sync.RWMutex
	rooms map[string]*Room
}

// NewHub initializes a concurrent Room registry with optional configuration overrides.
func NewHub(cfg Config) *Hub {
	return &Hub{
		cfg:   cfg.withDefaults(),
		rooms: make(map[string]*Room),
	}
}

// CreateRoom creates a new room (or returns an existing active room with the same normalized ID).
// The boolean return value reports whether a brand-new room was created.
func (h *Hub) CreateRoom(requestedID string) (*Room, RoomSnapshot, bool, error) {
	var normalizedID string
	if requestedID != "" {
		id, ok := protocol.NormalizeRoomID(requestedID)
		if !ok {
			return nil, RoomSnapshot{}, false, ErrInvalidRoomID
		}
		normalizedID = id
	}

	h.mu.Lock()
	if normalizedID == "" {
		normalizedID = h.generateUniqueIDLocked()
	} else if existing, ok := h.rooms[normalizedID]; ok {
		h.mu.Unlock()
		if snap, alive := existing.Snapshot(); alive {
			return existing, snap, false, nil
		}
		// Existing room expired concurrently; retry creation cleanly.
		return h.CreateRoom(normalizedID)
	}

	room := newRoom(normalizedID, h.cfg, h.removeIfSame)
	h.rooms[normalizedID] = room
	h.mu.Unlock()

	snap := RoomSnapshot{
		RoomID:      normalizedID,
		Phase:       protocol.PhaseWaiting,
		PlayerCount: 0,
		MaxPlayers:  MaxPlayersPerRoom,
	}
	return room, snap, true, nil
}

// GetRoom looks up an active room by its identifier.
func (h *Hub) GetRoom(rawID string) (*Room, bool) {
	id, ok := protocol.NormalizeRoomID(rawID)
	if !ok {
		return nil, false
	}

	h.mu.RLock()
	room, exists := h.rooms[id]
	h.mu.RUnlock()
	if !exists {
		return nil, false
	}

	select {
	case <-room.Done():
		return nil, false
	default:
		return room, true
	}
}

// Count returns the number of currently registered rooms.
func (h *Hub) Count() int {
	h.mu.RLock()
	defer h.mu.RUnlock()
	return len(h.rooms)
}

// Close stops all active room goroutines cleanly.
func (h *Hub) Close() {
	h.mu.Lock()
	active := make([]*Room, 0, len(h.rooms))
	for _, r := range h.rooms {
		active = append(active, r)
	}
	h.rooms = make(map[string]*Room)
	h.mu.Unlock()

	for _, r := range active {
		r.Stop()
	}
}

func (h *Hub) removeIfSame(roomID string, target *Room) {
	h.mu.Lock()
	if current, ok := h.rooms[roomID]; ok && current == target {
		delete(h.rooms, roomID)
	}
	h.mu.Unlock()
}

func (h *Hub) generateUniqueIDLocked() string {
	var raw [6]byte
	for {
		if _, err := rand.Read(raw[:]); err != nil {
			return "duel01"
		}
		var out [6]byte
		for i, b := range raw {
			out[i] = roomIDAlphabet[int(b)%len(roomIDAlphabet)]
		}
		candidate := string(out[:])
		if _, exists := h.rooms[candidate]; !exists {
			return candidate
		}
	}
}
