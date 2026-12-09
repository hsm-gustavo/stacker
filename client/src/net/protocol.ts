import type {
	ActionBanner,
	ActivePieceSnapshot,
	EngineStats,
	PieceType,
} from "#/engine/types";

export type RoomPhase = "waiting" | "countdown" | "playing" | "finished";

export type MatchEndReason = "opponent_top_out" | "opponent_disconnect";

export type ProtocolErrorCode =
	| "room_not_found"
	| "room_full"
	| "invalid_state"
	| "bad_payload";

export interface RoomInfoResponse {
	readonly exists: boolean;
	readonly created?: boolean;
	readonly roomId: string;
	readonly phase?: RoomPhase;
	readonly playerCount: number;
	readonly maxPlayers: number;
}

export interface JoinRoomPayload {
	readonly roomId: string;
	readonly nickname: string;
}

export interface PlayerReadyPayload {
	readonly ready: boolean;
}

export interface SetNicknamePayload {
	readonly nickname: string;
}

export interface BoardStatePayload {
	/** Base64-encoded 400-byte Uint8Array (`10x40` board cells, values `0..8`). */
	readonly cells: string;
	readonly activePiece: ActivePieceSnapshot | null;
	readonly holdPiece: PieceType | null;
	readonly holdLocked: boolean;
	readonly nextQueue: readonly PieceType[];
	readonly pendingGarbage: number;
	readonly stats: EngineStats;
	readonly lastAction: ActionBanner | null;
}

export interface SendGarbagePayload {
	readonly lines: number;
}

export interface PlayerTopOutPayload {
	readonly stats: EngineStats;
}

export interface PlayerSummary {
	readonly id: string;
	readonly slot: number;
	readonly nickname: string;
	readonly ready: boolean;
	readonly wins: number;
}

export interface RoomStatePayload {
	readonly roomId: string;
	readonly selfId: string;
	readonly phase: RoomPhase;
	readonly matchCount: number;
	readonly players: readonly PlayerSummary[];
}

export interface MatchStartPayload {
	readonly matchId: number;
	readonly seed: number;
	readonly startAt: number;
}

export interface OpponentStatePayload extends BoardStatePayload {
	readonly playerId: string;
}

export interface ReceiveGarbagePayload {
	readonly lines: number;
	readonly holeColumn: number;
}

export interface PlayerMatchResult {
	readonly playerId: string;
	readonly slot: number;
	readonly nickname: string;
	readonly wins: number;
	readonly stats: EngineStats;
}

export interface MatchEndPayload {
	readonly matchId: number;
	readonly winnerId: string;
	readonly reason: MatchEndReason;
	readonly players: readonly PlayerMatchResult[];
}

export interface ErrorPayload {
	readonly code: ProtocolErrorCode;
	readonly message: string;
}

export type ClientMessage =
	| { readonly type: "join_room"; readonly payload: JoinRoomPayload }
	| { readonly type: "player_ready"; readonly payload: PlayerReadyPayload }
	| { readonly type: "set_nickname"; readonly payload: SetNicknamePayload }
	| { readonly type: "board_state"; readonly payload: BoardStatePayload }
	| { readonly type: "send_garbage"; readonly payload: SendGarbagePayload }
	| { readonly type: "player_top_out"; readonly payload: PlayerTopOutPayload };

export type ServerMessage =
	| { readonly type: "room_state"; readonly payload: RoomStatePayload }
	| { readonly type: "match_start"; readonly payload: MatchStartPayload }
	| { readonly type: "opponent_state"; readonly payload: OpponentStatePayload }
	| {
			readonly type: "receive_garbage";
			readonly payload: ReceiveGarbagePayload;
	  }
	| { readonly type: "match_end"; readonly payload: MatchEndPayload }
	| { readonly type: "error"; readonly payload: ErrorPayload };

export function normalizeRoomId(raw: string): string | null {
	const cleaned = raw.trim().toLowerCase();
	if (cleaned.length < 2 || cleaned.length > 32) {
		return null;
	}
	if (!/^[a-z0-9-_]+$/.test(cleaned)) {
		return null;
	}
	return cleaned;
}

export async function createRoomApi(
	requestedRoomId?: string,
): Promise<RoomInfoResponse> {
	const body = requestedRoomId
		? JSON.stringify({ roomId: requestedRoomId })
		: "{}";
	const response = await fetch("/api/rooms", {
		method: "POST",
		headers: {
			"Content-Type": "application/json",
		},
		body,
	});
	if (!response.ok) {
		const errBody = (await response.json().catch(() => null)) as {
			error?: string;
		} | null;
		throw new Error(errBody?.error ?? "Falha ao criar sala no servidor");
	}
	return (await response.json()) as RoomInfoResponse;
}

export async function fetchRoomInfoApi(
	roomId: string,
	signal?: AbortSignal,
): Promise<RoomInfoResponse> {
	const normalized = normalizeRoomId(roomId);
	if (!normalized) {
		throw new Error("Código de sala inválido");
	}
	const response = await fetch(`/api/rooms/${encodeURIComponent(normalized)}`, {
		method: "GET",
		signal,
	});
	if (!response.ok) {
		const errBody = (await response.json().catch(() => null)) as {
			error?: string;
		} | null;
		throw new Error(errBody?.error ?? "Falha ao consultar sala");
	}
	return (await response.json()) as RoomInfoResponse;
}
