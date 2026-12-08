package main

import (
	"context"
	"errors"
	"log"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"github.com/hsm-gustavo/stacker/server/internal/httpserver"
	"github.com/hsm-gustavo/stacker/server/internal/rooms"
	"github.com/hsm-gustavo/stacker/server/internal/web"
)

func main() {
	addr := resolveAddr()

	distFS, err := web.DistFS()
	if err != nil {
		log.Fatalf("failed to load embedded dist filesystem: %v", err)
	}

	hub := rooms.NewHub(rooms.Config{})
	defer hub.Close()

	srv := &http.Server{
		Addr:              addr,
		Handler:           httpserver.NewHandlerWithHub(distFS, hub),
		ReadHeaderTimeout: 5 * time.Second,
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	go func() {
		log.Printf("stacker server listening on http://localhost%s", normalizeDisplayAddr(addr))
		if serveErr := srv.ListenAndServe(); serveErr != nil && !errors.Is(serveErr, http.ErrServerClosed) {
			log.Fatalf("http server error: %v", serveErr)
		}
	}()

	<-ctx.Done()
	log.Println("shutting down stacker server...")

	shutdownCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	if shutdownErr := srv.Shutdown(shutdownCtx); shutdownErr != nil {
		log.Printf("graceful shutdown failed: %v", shutdownErr)
	}
}

func resolveAddr() string {
	if addr := strings.TrimSpace(os.Getenv("ADDR")); addr != "" {
		return addr
	}
	if port := strings.TrimSpace(os.Getenv("PORT")); port != "" {
		if strings.HasPrefix(port, ":") {
			return port
		}
		return ":" + port
	}
	return ":8080"
}

func normalizeDisplayAddr(addr string) string {
	if strings.HasPrefix(addr, ":") {
		return addr
	}
	if idx := strings.LastIndex(addr, ":"); idx != -1 {
		return addr[idx:]
	}
	return ":" + addr
}
