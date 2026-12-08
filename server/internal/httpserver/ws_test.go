package httpserver_test

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/fstest"
	"time"

	"github.com/coder/websocket"

	"github.com/hsm-gustavo/stacker/server/internal/httpserver"
	"github.com/hsm-gustavo/stacker/server/internal/protocol"
	"github.com/hsm-gustavo/stacker/server/internal/rooms"
)

func wsURLFromHTTP(httpURL string) string {
	return "ws" + strings.TrimPrefix(httpURL, "http") + "/ws"
}

func writeWSMessage(t *testing.T, ctx context.Context, conn *websocket.Conn, msgType protocol.MessageType, payload any) {
	t.Helper()
	frame, err := protocol.EncodeMessage(msgType, payload)
	if err != nil {
		t.Fatalf("encode message: %v", err)
	}
	if err := conn.Write(ctx, websocket.MessageText, frame); err != nil {
		t.Fatalf("write ws message %q: %v", msgType, err)
	}
}

func readWSUntil[T any](t *testing.T, ctx context.Context, conn *websocket.Conn, want protocol.MessageType) T {
	t.Helper()
	for {
		_, data, err := conn.Read(ctx)
		if err != nil {
			t.Fatalf("read ws waiting for %q: %v", want, err)
		}
		var env protocol.InboundEnvelope
		if err := json.Unmarshal(data, &env); err != nil {
			t.Fatalf("unmarshal ws envelope: %v", err)
		}
		if env.Type != want {
			continue
		}
		var out T
		if err := json.Unmarshal(env.Payload, &out); err != nil {
			t.Fatalf("unmarshal %q payload: %v", want, err)
		}
		return out
	}
}

func TestRoomsRESTAndWebSocketEndToEnd(t *testing.T) {
	t.Parallel()

	hub := rooms.NewHub(rooms.Config{
		EmptyRoomTTL:      5 * time.Second,
		CountdownDuration: 25 * time.Millisecond,
	})
	defer hub.Close()

	srv := httptest.NewServer(httpserver.NewHandlerWithHub(fstest.MapFS{}, hub))
	defer srv.Close()

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	// 1. GET /api/rooms/missing-room returns exists=false cleanly.
	getMissingResp, err := http.Get(srv.URL + "/api/rooms/missing-room")
	if err != nil {
		t.Fatalf("GET missing room: %v", err)
	}
	defer getMissingResp.Body.Close()
	if getMissingResp.StatusCode != http.StatusOK {
		t.Fatalf("expected 200 for missing room probe, got %d", getMissingResp.StatusCode)
	}
	var missingInfo httpserver.RoomInfoResponse
	if err := json.NewDecoder(getMissingResp.Body).Decode(&missingInfo); err != nil {
		t.Fatalf("decode missing room response: %v", err)
	}
	if missingInfo.Exists {
		t.Fatalf("expected exists=false, got %+v", missingInfo)
	}

	// 2. Joining a non-existent room over WebSocket emits room_not_found error.
	ghostConn, _, err := websocket.Dial(ctx, wsURLFromHTTP(srv.URL), nil)
	if err != nil {
		t.Fatalf("dial ws for missing room: %v", err)
	}
	writeWSMessage(t, ctx, ghostConn, protocol.TypeJoinRoom, protocol.JoinRoomPayload{
		RoomID:   "missing-room",
		Nickname: "Ghost",
	})
	notFoundErr := readWSUntil[protocol.ErrorPayload](t, ctx, ghostConn, protocol.TypeError)
	if notFoundErr.Code != protocol.ErrRoomNotFound {
		t.Fatalf("expected room_not_found, got %+v", notFoundErr)
	}
	_ = ghostConn.CloseNow()

	// 3. Create room via POST /api/rooms with explicit roomId.
	createBody, _ := json.Marshal(httpserver.CreateRoomRequest{RoomID: "arena-01"})
	createResp, err := http.Post(srv.URL+"/api/rooms", "application/json", bytes.NewReader(createBody))
	if err != nil {
		t.Fatalf("POST /api/rooms: %v", err)
	}
	defer createResp.Body.Close()
	if createResp.StatusCode != http.StatusCreated {
		t.Fatalf("expected 201 Created, got %d", createResp.StatusCode)
	}
	var createdInfo httpserver.RoomInfoResponse
	if err := json.NewDecoder(createResp.Body).Decode(&createdInfo); err != nil {
		t.Fatalf("decode created room response: %v", err)
	}
	if !createdInfo.Exists || !createdInfo.Created || createdInfo.RoomID != "arena-01" {
		t.Fatalf("unexpected created room info: %+v", createdInfo)
	}

	// 4. Connect Alice & Bob over WebSocket.
	c1, _, err := websocket.Dial(ctx, wsURLFromHTTP(srv.URL), nil)
	if err != nil {
		t.Fatalf("dial c1: %v", err)
	}
	defer c1.CloseNow()

	c2, _, err := websocket.Dial(ctx, wsURLFromHTTP(srv.URL), nil)
	if err != nil {
		t.Fatalf("dial c2: %v", err)
	}
	defer c2.CloseNow()

	writeWSMessage(t, ctx, c1, protocol.TypeJoinRoom, protocol.JoinRoomPayload{
		RoomID:   "arena-01",
		Nickname: "Alice",
	})
	s1 := readWSUntil[protocol.RoomStatePayload](t, ctx, c1, protocol.TypeRoomState)

	writeWSMessage(t, ctx, c2, protocol.TypeJoinRoom, protocol.JoinRoomPayload{
		RoomID:   "arena-01",
		Nickname: "Bob",
	})
	_ = readWSUntil[protocol.RoomStatePayload](t, ctx, c1, protocol.TypeRoomState)
	s2 := readWSUntil[protocol.RoomStatePayload](t, ctx, c2, protocol.TypeRoomState)

	if s1.SelfID == "" || s2.SelfID == "" || s1.SelfID == s2.SelfID {
		t.Fatalf("invalid player IDs: s1=%q s2=%q", s1.SelfID, s2.SelfID)
	}

	// Verify GET /api/rooms/arena-01 reports playerCount=2.
	liveResp, err := http.Get(srv.URL + "/api/rooms/arena-01")
	if err != nil {
		t.Fatalf("GET live room: %v", err)
	}
	defer liveResp.Body.Close()
	var liveInfo httpserver.RoomInfoResponse
	if err := json.NewDecoder(liveResp.Body).Decode(&liveInfo); err != nil {
		t.Fatalf("decode live room: %v", err)
	}
	if !liveInfo.Exists || liveInfo.PlayerCount != 2 {
		t.Fatalf("expected live room with 2 players, got %+v", liveInfo)
	}

	// 5. Third WebSocket connection gets room_full.
	c3, _, err := websocket.Dial(ctx, wsURLFromHTTP(srv.URL), nil)
	if err != nil {
		t.Fatalf("dial c3: %v", err)
	}
	writeWSMessage(t, ctx, c3, protocol.TypeJoinRoom, protocol.JoinRoomPayload{
		RoomID:   "arena-01",
		Nickname: "Charlie",
	})
	fullErr := readWSUntil[protocol.ErrorPayload](t, ctx, c3, protocol.TypeError)
	if fullErr.Code != protocol.ErrRoomFull {
		t.Fatalf("expected room_full, got %+v", fullErr)
	}
	_ = c3.CloseNow()

	// 6. Both ready -> match_start -> exchange board_state + garbage -> top_out -> match_end.
	writeWSMessage(t, ctx, c1, protocol.TypePlayerReady, protocol.PlayerReadyPayload{Ready: true})
	writeWSMessage(t, ctx, c2, protocol.TypePlayerReady, protocol.PlayerReadyPayload{Ready: true})

	ms1 := readWSUntil[protocol.MatchStartPayload](t, ctx, c1, protocol.TypeMatchStart)
	ms2 := readWSUntil[protocol.MatchStartPayload](t, ctx, c2, protocol.TypeMatchStart)
	if ms1.Seed == 0 || ms1.Seed != ms2.Seed {
		t.Fatalf("expected identical non-zero seed, got %d vs %d", ms1.Seed, ms2.Seed)
	}

	emptyCells := base64.StdEncoding.EncodeToString(make([]byte, protocol.BoardTotalCells))
	writeWSMessage(t, ctx, c1, protocol.TypeBoardState, protocol.BoardStatePayload{
		Cells:     emptyCells,
		NextQueue: []string{"T", "I", "O", "J", "L"},
		Stats:     protocol.MatchStats{LinesCleared: 4},
	})
	relayed := readWSUntil[protocol.OpponentStatePayload](t, ctx, c2, protocol.TypeOpponentState)
	if relayed.PlayerID != s1.SelfID || relayed.Stats.LinesCleared != 4 {
		t.Fatalf("unexpected opponent_state over WS: %+v", relayed)
	}

	writeWSMessage(t, ctx, c1, protocol.TypeSendGarbage, protocol.SendGarbagePayload{Lines: 2})
	rxGarbage := readWSUntil[protocol.ReceiveGarbagePayload](t, ctx, c2, protocol.TypeReceiveGarbage)
	if rxGarbage.Lines != 2 || rxGarbage.HoleColumn < 0 || rxGarbage.HoleColumn >= protocol.BoardCols {
		t.Fatalf("unexpected receive_garbage over WS: %+v", rxGarbage)
	}

	writeWSMessage(t, ctx, c2, protocol.TypePlayerTopOut, protocol.PlayerTopOutPayload{
		Stats: protocol.MatchStats{PiecesLocked: 12},
	})
	endPayload := readWSUntil[protocol.MatchEndPayload](t, ctx, c1, protocol.TypeMatchEnd)
	if endPayload.WinnerID != s1.SelfID || endPayload.Reason != protocol.ReasonOpponentTopOut {
		t.Fatalf("unexpected match_end over WS: %+v", endPayload)
	}
}
