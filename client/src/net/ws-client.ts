import type { ClientMessage, ServerMessage } from "#/net/protocol";

export type WsConnectionStatus =
	| "connecting"
	| "connected"
	| "disconnected"
	| "error";

export interface RoomWsClientHandlers {
	onStatusChange?: (status: WsConnectionStatus) => void;
	onMessage?: (message: ServerMessage) => void;
}

export function resolveWebSocketUrl(pathname = "/ws"): string {
	if (typeof window === "undefined") {
		return `ws://localhost:8080${pathname}`;
	}
	const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
	return `${protocol}//${window.location.host}${pathname}`;
}

/**
 * Lifecycle-managed WebSocket client for `/room/$roomId`.
 * Automatically queues outbound messages sent while `CONNECTING` and guarantees
 * deterministic teardown on `dispose()` (safe under `React.StrictMode`).
 */
export class RoomWsClient {
	private socket: WebSocket | null = null;
	private status: WsConnectionStatus = "disconnected";
	private disposed = false;
	private pendingQueue: string[] = [];
	private readonly handlers: RoomWsClientHandlers;
	private readonly url: string;

	constructor(handlers: RoomWsClientHandlers, url = resolveWebSocketUrl()) {
		this.handlers = handlers;
		this.url = url;
	}

	connect(initialJoin?: Extract<ClientMessage, { type: "join_room" }>): void {
		if (this.disposed || this.socket !== null) {
			return;
		}

		this.pendingQueue = [];
		if (initialJoin) {
			this.pendingQueue.push(JSON.stringify(initialJoin));
		}

		this.setStatus("connecting");
		const ws = new WebSocket(this.url);
		this.socket = ws;

		ws.addEventListener("open", () => {
			if (this.disposed || this.socket !== ws) {
				ws.close();
				return;
			}
			this.setStatus("connected");
			for (const frame of this.pendingQueue) {
				ws.send(frame);
			}
			this.pendingQueue = [];
		});

		ws.addEventListener("message", (event) => {
			if (
				this.disposed ||
				this.socket !== ws ||
				typeof event.data !== "string"
			) {
				return;
			}
			try {
				const parsed = JSON.parse(event.data) as ServerMessage;
				if (parsed && typeof parsed.type === "string") {
					this.handlers.onMessage?.(parsed);
				}
			} catch {
				// Ignore malformed frames cleanly.
			}
		});

		ws.addEventListener("error", () => {
			if (this.disposed || this.socket !== ws) {
				return;
			}
			this.setStatus("error");
		});

		ws.addEventListener("close", () => {
			if (this.disposed || this.socket !== ws) {
				return;
			}
			this.socket = null;
			this.pendingQueue = [];
			this.setStatus("disconnected");
		});
	}

	send(message: ClientMessage): boolean {
		if (this.disposed || !this.socket) {
			return false;
		}
		const encoded = JSON.stringify(message);
		if (this.socket.readyState === WebSocket.OPEN) {
			this.socket.send(encoded);
			return true;
		}
		if (this.socket.readyState === WebSocket.CONNECTING) {
			this.pendingQueue.push(encoded);
			return true;
		}
		return false;
	}

	getStatus(): WsConnectionStatus {
		return this.status;
	}

	dispose(): void {
		this.disposed = true;
		this.pendingQueue = [];
		const current = this.socket;
		this.socket = null;
		if (
			current &&
			(current.readyState === WebSocket.OPEN ||
				current.readyState === WebSocket.CONNECTING)
		) {
			current.close(1000, "client_dispose");
		}
	}

	private setStatus(next: WsConnectionStatus): void {
		if (this.status === next) {
			return;
		}
		this.status = next;
		this.handlers.onStatusChange?.(next);
	}
}
