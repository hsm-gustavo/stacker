package httpserver

import (
	"context"
	"encoding/json"
	"net/http"
	"time"

	"github.com/coder/websocket"

	"github.com/hsm-gustavo/stacker/server/internal/protocol"
	"github.com/hsm-gustavo/stacker/server/internal/rooms"
)

const (
	wsMaxFrameBytes = 16 * 1024
	wsJoinTimeout   = 10 * time.Second
	wsWriteTimeout  = 5 * time.Second
	wsPingInterval  = 20 * time.Second
	wsPingTimeout   = 5 * time.Second
)

func handleWebSocket(hub *rooms.Hub, w http.ResponseWriter, r *http.Request) {
	conn, err := websocket.Accept(w, r, &websocket.AcceptOptions{
		OriginPatterns: []string{"localhost:*", "127.0.0.1:*"},
	})
	if err != nil {
		return
	}
	conn.SetReadLimit(wsMaxFrameBytes)
	defer conn.CloseNow()

	ctx, cancel := context.WithCancel(r.Context())
	defer cancel()

	// Step 1: Require initial join_room handshake within wsJoinTimeout.
	joinCtx, joinCancel := context.WithTimeout(ctx, wsJoinTimeout)
	firstType, firstBytes, err := conn.Read(joinCtx)
	joinCancel()
	if err != nil {
		return
	}
	if firstType != websocket.MessageText {
		writeDirectError(ctx, conn, protocol.ErrBadPayload, "frames binários não são suportados")
		_ = conn.Close(websocket.StatusUnsupportedData, "text frames required")
		return
	}

	var firstEnv protocol.InboundEnvelope
	if err := json.Unmarshal(firstBytes, &firstEnv); err != nil || firstEnv.Type != protocol.TypeJoinRoom {
		writeDirectError(ctx, conn, protocol.ErrBadPayload, "primeiro evento deve ser join_room")
		_ = conn.Close(websocket.StatusPolicyViolation, "expected join_room")
		return
	}

	var joinPayload protocol.JoinRoomPayload
	if err := json.Unmarshal(firstEnv.Payload, &joinPayload); err != nil {
		writeDirectError(ctx, conn, protocol.ErrBadPayload, "payload inválido para join_room")
		_ = conn.Close(websocket.StatusPolicyViolation, "invalid join_room payload")
		return
	}

	roomID, validID := protocol.NormalizeRoomID(joinPayload.RoomID)
	if !validID {
		writeDirectError(ctx, conn, protocol.ErrBadPayload, "código de sala inválido")
		_ = conn.Close(websocket.StatusPolicyViolation, "invalid roomId")
		return
	}

	room, exists := hub.GetRoom(roomID)
	if !exists {
		writeDirectError(ctx, conn, protocol.ErrRoomNotFound, "sala não encontrada")
		_ = conn.Close(websocket.StatusNormalClosure, string(protocol.ErrRoomNotFound))
		return
	}

	joinRes, alive := room.Join(joinPayload.Nickname)
	if !alive {
		writeDirectError(ctx, conn, protocol.ErrRoomNotFound, "sala não encontrada")
		_ = conn.Close(websocket.StatusNormalClosure, string(protocol.ErrRoomNotFound))
		return
	}
	if joinRes.ErrCode != "" {
		writeDirectError(ctx, conn, joinRes.ErrCode, joinRes.ErrMsg)
		_ = conn.Close(websocket.StatusNormalClosure, string(joinRes.ErrCode))
		return
	}

	defer room.Leave(joinRes.PlayerID)

	// Step 2: Dedicated outbound writer + keepalive ping loop.
	writerDone := make(chan struct{})
	go func() {
		defer close(writerDone)
		defer cancel()

		pingTicker := time.NewTicker(wsPingInterval)
		defer pingTicker.Stop()

		for {
			select {
			case <-ctx.Done():
				return
			case frame, ok := <-joinRes.Outbound:
				if !ok {
					return
				}
				writeCtx, writeCancel := context.WithTimeout(ctx, wsWriteTimeout)
				writeErr := conn.Write(writeCtx, websocket.MessageText, frame)
				writeCancel()
				if writeErr != nil {
					return
				}
			case <-pingTicker.C:
				pingCtx, pingCancel := context.WithTimeout(ctx, wsPingTimeout)
				pingErr := conn.Ping(pingCtx)
				pingCancel()
				if pingErr != nil {
					return
				}
			}
		}
	}()

	// Step 3: Inbound reader loop forwarding envelopes sequentially to the Room actor.
	for {
		msgType, data, readErr := conn.Read(ctx)
		if readErr != nil {
			break
		}
		if msgType != websocket.MessageText {
			continue
		}

		var env protocol.InboundEnvelope
		if err := json.Unmarshal(data, &env); err != nil {
			room.HandleMessage(joinRes.PlayerID, protocol.InboundEnvelope{
				Type: "__malformed_json__",
			})
			continue
		}
		room.HandleMessage(joinRes.PlayerID, env)
	}

	cancel()
	<-writerDone
	_ = conn.Close(websocket.StatusNormalClosure, "bye")
}

func writeDirectError(ctx context.Context, conn *websocket.Conn, code protocol.ErrorCode, message string) {
	frame, err := protocol.EncodeMessage(protocol.TypeError, protocol.ErrorPayload{
		Code:    code,
		Message: message,
	})
	if err != nil {
		return
	}
	writeCtx, cancel := context.WithTimeout(ctx, wsWriteTimeout)
	defer cancel()
	_ = conn.Write(writeCtx, websocket.MessageText, frame)
}
