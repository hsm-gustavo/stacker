import {
	BOARD_COLS,
	type EngineSnapshot,
	type MatchPhase,
	type PieceType,
	TOTAL_ROWS,
} from "#/engine/types";
import type { BoardStatePayload } from "#/net/protocol";

export const BOARD_TOTAL_CELLS = BOARD_COLS * TOTAL_ROWS;

const MAX_CELL_VALUE = 8;
const VALID_PIECES = new Set<PieceType>(["I", "O", "T", "S", "Z", "J", "L"]);

/**
 * Encodes a 400-byte `Uint8Array` board matrix (`10x40`) into standard Base64.
 */
export function encodeBoardCells(cells: Uint8Array): string {
	if (cells.length !== BOARD_TOTAL_CELLS) {
		throw new Error(
			`Expected ${BOARD_TOTAL_CELLS} board cells, received ${cells.length}`,
		);
	}
	let binary = "";
	for (let i = 0; i < cells.length; i++) {
		const value = cells[i] ?? 0;
		if (value > MAX_CELL_VALUE) {
			throw new Error(`Invalid board cell value ${value} at index ${i}`);
		}
		binary += String.fromCharCode(value);
	}
	return btoa(binary);
}

/**
 * Decodes and validates a Base64-encoded `10x40` board matrix back into a `Uint8Array(400)`.
 */
export function decodeBoardCells(encoded: string): Uint8Array {
	if (!encoded) {
		throw new Error("Encoded board cells string cannot be empty");
	}
	const binary = atob(encoded);
	if (binary.length !== BOARD_TOTAL_CELLS) {
		throw new Error(
			`Decoded board length must be ${BOARD_TOTAL_CELLS}, got ${binary.length}`,
		);
	}
	const cells = new Uint8Array(BOARD_TOTAL_CELLS);
	for (let i = 0; i < BOARD_TOTAL_CELLS; i++) {
		const code = binary.charCodeAt(i);
		if (code > MAX_CELL_VALUE) {
			throw new Error(`Invalid decoded cell value ${code} at index ${i}`);
		}
		cells[i] = code;
	}
	return cells;
}

/**
 * Converts a local `EngineSnapshot` into a compact wire `BoardStatePayload`.
 */
export function serializeBoardState(
	snapshot: EngineSnapshot,
): BoardStatePayload {
	return {
		cells: encodeBoardCells(snapshot.cells),
		activePiece: snapshot.activePiece
			? {
					type: snapshot.activePiece.type,
					x: snapshot.activePiece.x,
					y: snapshot.activePiece.y,
					ghostY: snapshot.activePiece.ghostY,
					rotation: snapshot.activePiece.rotation,
					lockProgress: snapshot.activePiece.lockProgress,
					lockResetsUsed: snapshot.activePiece.lockResetsUsed,
				}
			: null,
		holdPiece: snapshot.holdPiece,
		holdLocked: snapshot.holdLocked,
		nextQueue: [...snapshot.nextQueue],
		pendingGarbage: snapshot.pendingGarbage,
		stats: { ...snapshot.stats },
		lastAction: snapshot.lastAction
			? {
					id: snapshot.lastAction.id,
					label: snapshot.lastAction.label,
					backToBack: snapshot.lastAction.backToBack,
					combo: snapshot.lastAction.combo,
					attackLines: snapshot.lastAction.attackLines,
					clearedRows: [...snapshot.lastAction.clearedRows],
				}
			: null,
	};
}

/**
 * Reconstructs an `EngineSnapshot` ready for PixiJS `BoardView` from a wire `BoardStatePayload`.
 */
export function deserializeBoardState(
	payload: BoardStatePayload,
	phase: MatchPhase = "playing",
	countdownSeconds = 0,
): EngineSnapshot {
	const cells = decodeBoardCells(payload.cells);

	if (payload.holdPiece !== null && !VALID_PIECES.has(payload.holdPiece)) {
		throw new Error(`Invalid holdPiece ${String(payload.holdPiece)}`);
	}
	for (const piece of payload.nextQueue) {
		if (!VALID_PIECES.has(piece)) {
			throw new Error(`Invalid nextQueue piece ${String(piece)}`);
		}
	}

	return {
		mode: "versus",
		phase,
		countdownSeconds,
		gameOverReason: phase === "finished" ? "topOut" : null,
		cells,
		activePiece: payload.activePiece
			? {
					type: payload.activePiece.type,
					x: payload.activePiece.x,
					y: payload.activePiece.y,
					ghostY: payload.activePiece.ghostY,
					rotation: payload.activePiece.rotation,
					lockProgress: payload.activePiece.lockProgress,
					lockResetsUsed: payload.activePiece.lockResetsUsed,
				}
			: null,
		holdPiece: payload.holdPiece,
		holdLocked: payload.holdLocked,
		nextQueue: [...payload.nextQueue],
		pendingGarbage: Math.max(0, Math.min(TOTAL_ROWS, payload.pendingGarbage)),
		stats: { ...payload.stats },
		lastAction: payload.lastAction
			? {
					id: payload.lastAction.id,
					label: payload.lastAction.label,
					backToBack: payload.lastAction.backToBack,
					combo: payload.lastAction.combo,
					attackLines: payload.lastAction.attackLines,
					clearedRows: [...payload.lastAction.clearedRows],
				}
			: null,
	};
}

/**
 * Creates a clean empty opponent `EngineSnapshot` before the first `opponent_state` frame arrives.
 */
export function createEmptyOpponentSnapshot(
	phase: MatchPhase = "countdown",
	countdownSeconds = 3,
): EngineSnapshot {
	return {
		mode: "versus",
		phase,
		countdownSeconds,
		gameOverReason: null,
		cells: new Uint8Array(BOARD_TOTAL_CELLS),
		activePiece: null,
		holdPiece: null,
		holdLocked: false,
		nextQueue: [],
		pendingGarbage: 0,
		stats: {
			ticks: 0,
			elapsedMs: 0,
			linesCleared: 0,
			piecesLocked: 0,
			attacksSent: 0,
			combo: 0,
			backToBack: false,
		},
		lastAction: null,
	};
}
