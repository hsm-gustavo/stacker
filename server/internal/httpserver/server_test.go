package httpserver_test

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/fstest"

	"github.com/hsm-gustavo/stacker/server/internal/httpserver"
)

func TestHealthEndpoint(t *testing.T) {
	t.Parallel()

	handler := httpserver.NewHandler(fstest.MapFS{})
	req := httptest.NewRequest(http.MethodGet, "/api/health", nil)
	rec := httptest.NewRecorder()

	handler.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("expected status 200, got %d", rec.Code)
	}

	var body map[string]string
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatalf("failed to decode JSON response: %v", err)
	}
	if body["status"] != "ok" {
		t.Fatalf("expected status=ok, got %q", body["status"])
	}
}

func TestAPIAndWSRoutesNeverFallbackToSPA(t *testing.T) {
	t.Parallel()

	mockFS := fstest.MapFS{
		"index.html": &fstest.MapFile{Data: []byte("<!doctype html><div id=\"app\"></div>")},
	}
	handler := httpserver.NewHandler(mockFS)

	cases := []struct {
		path       string
		wantStatus int
	}{
		{path: "/api/does-not-exist", wantStatus: http.StatusNotFound},
		{path: "/ws", wantStatus: http.StatusNotImplemented},
	}

	for _, tc := range cases {
		req := httptest.NewRequest(http.MethodGet, tc.path, nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		if rec.Code != tc.wantStatus {
			t.Errorf("%s: expected status %d, got %d", tc.path, tc.wantStatus, rec.Code)
		}
		if strings.Contains(rec.Body.String(), "<div id=\"app\">") {
			t.Errorf("%s: unexpectedly returned SPA index.html", tc.path)
		}
	}
}

func TestStaticAssetsAndSPAFallback(t *testing.T) {
	t.Parallel()

	const indexHTML = "<!doctype html><title>Stacker</title><div id=\"app\"></div>"
	const appJS = "console.log('stacker');"

	mockFS := fstest.MapFS{
		"index.html":     &fstest.MapFile{Data: []byte(indexHTML)},
		"assets/main.js": &fstest.MapFile{Data: []byte(appJS)},
		".keep":          &fstest.MapFile{Data: []byte("")},
	}
	handler := httpserver.NewHandler(mockFS)

	// Static file should be served directly.
	assetReq := httptest.NewRequest(http.MethodGet, "/assets/main.js", nil)
	assetRec := httptest.NewRecorder()
	handler.ServeHTTP(assetRec, assetReq)
	if assetRec.Code != http.StatusOK {
		t.Fatalf("expected 200 for static asset, got %d", assetRec.Code)
	}
	if assetRec.Body.String() != appJS {
		t.Fatalf("unexpected static asset content: %q", assetRec.Body.String())
	}

	// Client-side TanStack Router routes must fallback to index.html.
	spaRoutes := []string{"/", "/play?mode=sprint", "/room/duel-42", "/settings"}
	for _, route := range spaRoutes {
		req := httptest.NewRequest(http.MethodGet, route, nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		if rec.Code != http.StatusOK {
			t.Errorf("route %s: expected 200, got %d", route, rec.Code)
		}
		if rec.Body.String() != indexHTML {
			t.Errorf("route %s: expected index.html fallback, got %q", route, rec.Body.String())
		}
	}
}
