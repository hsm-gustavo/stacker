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
)

type healthResponse struct {
	Status    string `json:"status"`
	Service   string `json:"service"`
	Timestamp string `json:"timestamp"`
}

type errorResponse struct {
	Error string `json:"error"`
}

// NewHandler creates the HTTP mux serving /api/*, /ws, static assets, and SPA fallback.
func NewHandler(staticFS fs.FS) http.Handler {
	mux := http.NewServeMux()

	mux.HandleFunc("GET /api/health", handleHealth)
	mux.HandleFunc("/api/", handleUnknownAPI)
	mux.HandleFunc("GET /ws", handleWebSocketPlaceholder)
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

func handleUnknownAPI(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusNotFound, errorResponse{
		Error: "api route not found",
	})
}

func handleWebSocketPlaceholder(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusNotImplemented, errorResponse{
		Error: "websocket hub scheduled for phase 3",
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
