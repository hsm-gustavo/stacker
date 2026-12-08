package httpserver

import (
	"encoding/json"
	"errors"
	"io"
	"io/fs"
	"net/http"
	"path"
	"strings"
	"time"

	"github.com/hsm-gustavo/stacker/server/internal/protocol"
	"github.com/hsm-gustavo/stacker/server/internal/rooms"
)

type healthResponse struct {
	Status    string `json:"status"`
	Service   string `json:"service"`
	Timestamp string `json:"timestamp"`
}

type errorResponse struct {
	Error string `json:"error"`
}

// CreateRoomRequest is the optional JSON body for POST /api/rooms.
type CreateRoomRequest struct {
	RoomID string `json:"roomId"`
}

// RoomInfoResponse describes room existence and occupancy for GET/POST /api/rooms.
type RoomInfoResponse struct {
	Exists      bool               `json:"exists"`
	Created     bool               `json:"created,omitempty"`
	RoomID      string             `json:"roomId"`
	Phase       protocol.RoomPhase `json:"phase,omitempty"`
	PlayerCount int                `json:"playerCount"`
	MaxPlayers  int                `json:"maxPlayers"`
}

// NewHandler creates the HTTP mux with a default Room Hub.
func NewHandler(staticFS fs.FS) http.Handler {
	return NewHandlerWithHub(staticFS, rooms.NewHub(rooms.Config{}))
}

// NewHandlerWithHub creates the HTTP mux serving /api/*, /ws, static assets, and SPA fallback.
func NewHandlerWithHub(staticFS fs.FS, hub *rooms.Hub) http.Handler {
	if hub == nil {
		hub = rooms.NewHub(rooms.Config{})
	}

	mux := http.NewServeMux()

	mux.HandleFunc("GET /api/health", handleHealth)
	mux.HandleFunc("POST /api/rooms", func(w http.ResponseWriter, r *http.Request) {
		handleCreateRoom(hub, w, r)
	})
	mux.HandleFunc("GET /api/rooms/{roomId}", func(w http.ResponseWriter, r *http.Request) {
		handleGetRoom(hub, w, r)
	})
	mux.HandleFunc("/api/", handleUnknownAPI)
	mux.HandleFunc("GET /ws", func(w http.ResponseWriter, r *http.Request) {
		handleWebSocket(hub, w, r)
	})
	mux.Handle("/", newSPAHandler(staticFS))

	return mux
}

func handleHealth(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, healthResponse{
		Status:    "ok",
		Service:   "stacker-server",
		Timestamp: time.Now().UTC().Format(time.RFC3339),
	})
}

func handleCreateRoom(hub *rooms.Hub, w http.ResponseWriter, r *http.Request) {
	var req CreateRoomRequest
	if r.Body != nil {
		limited := io.LimitReader(r.Body, 1024)
		dec := json.NewDecoder(limited)
		if err := dec.Decode(&req); err != nil && !errors.Is(err, io.EOF) {
			writeJSON(w, http.StatusBadRequest, errorResponse{
				Error: "json inválido",
			})
			return
		}
	}

	_, snap, created, err := hub.CreateRoom(req.RoomID)
	if err != nil {
		if errors.Is(err, rooms.ErrInvalidRoomID) {
			writeJSON(w, http.StatusBadRequest, errorResponse{
				Error: "código de sala inválido",
			})
			return
		}
		writeJSON(w, http.StatusInternalServerError, errorResponse{
			Error: "falha ao criar sala",
		})
		return
	}

	status := http.StatusOK
	if created {
		status = http.StatusCreated
	}
	writeJSON(w, status, RoomInfoResponse{
		Exists:      true,
		Created:     created,
		RoomID:      snap.RoomID,
		Phase:       snap.Phase,
		PlayerCount: snap.PlayerCount,
		MaxPlayers:  snap.MaxPlayers,
	})
}

func handleGetRoom(hub *rooms.Hub, w http.ResponseWriter, r *http.Request) {
	normalizedID, ok := protocol.NormalizeRoomID(r.PathValue("roomId"))
	if !ok {
		writeJSON(w, http.StatusBadRequest, errorResponse{
			Error: "código de sala inválido",
		})
		return
	}

	if room, exists := hub.GetRoom(normalizedID); exists {
		if snap, alive := room.Snapshot(); alive {
			writeJSON(w, http.StatusOK, RoomInfoResponse{
				Exists:      true,
				RoomID:      snap.RoomID,
				Phase:       snap.Phase,
				PlayerCount: snap.PlayerCount,
				MaxPlayers:  snap.MaxPlayers,
			})
			return
		}
	}

	writeJSON(w, http.StatusOK, RoomInfoResponse{
		Exists:      false,
		RoomID:      normalizedID,
		PlayerCount: 0,
		MaxPlayers:  rooms.MaxPlayersPerRoom,
	})
}

func handleUnknownAPI(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusNotFound, errorResponse{
		Error: "api route not found",
	})
}

func newSPAHandler(staticFS fs.FS) http.Handler {
	if staticFS == nil {
		return http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			http.Error(w, "frontend assets not configured", http.StatusServiceUnavailable)
		})
	}

	fileServer := http.FileServerFS(staticFS)

	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/api" || strings.HasPrefix(r.URL.Path, "/api/") ||
			r.URL.Path == "/ws" || strings.HasPrefix(r.URL.Path, "/ws/") {
			http.NotFound(w, r)
			return
		}

		cleanPath := strings.TrimPrefix(path.Clean("/"+r.URL.Path), "/")
		if cleanPath == "" {
			serveIndexHTML(w, staticFS)
			return
		}

		// Never expose placeholder dotfiles from embed directory.
		if path.Base(cleanPath) == ".keep" {
			serveIndexHTML(w, staticFS)
			return
		}

		info, err := fs.Stat(staticFS, cleanPath)
		if err == nil && !info.IsDir() {
			fileServer.ServeHTTP(w, r)
			return
		}

		// Unknown non-API/non-WS route -> SPA fallback to index.html.
		serveIndexHTML(w, staticFS)
	})
}

func serveIndexHTML(w http.ResponseWriter, staticFS fs.FS) {
	indexFile, err := staticFS.Open("index.html")
	if err != nil {
		if errors.Is(err, fs.ErrNotExist) {
			w.Header().Set("Content-Type", "text/plain; charset=utf-8")
			w.WriteHeader(http.StatusServiceUnavailable)
			_, _ = io.WriteString(
				w,
				"Stacker frontend bundle is not embedded yet. Use Vite on http://localhost:3000 during `make dev`, or run `make build` first.\n",
			)
			return
		}
		http.Error(w, "failed to read embedded index.html", http.StatusInternalServerError)
		return
	}
	defer indexFile.Close()

	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Cache-Control", "no-cache")
	w.WriteHeader(http.StatusOK)
	_, _ = io.Copy(w, indexFile)
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}
