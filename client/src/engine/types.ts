/**
 * Pure TypeScript contracts for Stacker's deterministic core engine.
 * Decoupled 100% from React, DOM, WebSocket, and PixiJS per SPEC.md Section 2 & 3.
 */

export const BOARD_COLS = 10;
export const VISIBLE_ROWS = 20;
export const BUFFER_ROWS = 20;
export const TOTAL_ROWS = VISIBLE_ROWS + BUFFER_ROWS;

export const ENGINE_TICK_HZ = 60;
export const ENGINE_TICK_MS = 1000 / ENGINE_TICK_HZ;
export const LOCK_DELAY_MS = 500;
export const MAX_LOCK_RESETS = 15;
export const NEXT_QUEUE_SIZE = 5;
export const SPRINT_TARGET_LINES = 40;
export const DEFAULT_COUNTDOWN_TICKS = 180; // 3 seconds at 60 Hz
export const DEFAULT_GRAVITY_MS = 1000; // 1 row per second baseline gravity

export type SoloMode = "sprint" | "zen";

export type GameMode = SoloMode | "versus";

export type PieceType = "I" | "O" | "T" | "S" | "Z" | "J" | "L";

export type RotationState = 0 | 1 | 2 | 3;

export type SpinKind = "none" | "tspin" | "tspinMini";

export type MatchPhase = "countdown" | "playing" | "finished";

export type GameOverReason = "topOut" | "sprintComplete";

export interface HandlingConfig {
	/** Delayed Auto Shift in milliseconds (default: 133ms) */
	dasMs: number;
	/** Auto Repeat Rate in milliseconds (default: 10ms; 0ms = instant to wall) */
	arrMs: number;
	/** Soft Drop Factor multiplier (default: 20; 0 or >40 represents instant/infinite soft drop) */
	sdf: number;
}

export type GameAction =
	| "moveLeft"
	| "moveRight"
	| "softDrop"
	| "hardDrop"
	| "rotateCW"
	| "rotateCCW"
	| "rotate180"
	| "hold"
	| "restart";

export type KeyBindings = Record<GameAction, string>;

export interface ActivePieceSnapshot {
	readonly type: PieceType;
	readonly x: number;
	readonly y: number;
	readonly ghostY: number;
	readonly rotation: RotationState;
	/** Progress of lock delay in [0, 1] when grounded (`0` while airborne). */
	readonly lockProgress: number;
	readonly lockResetsUsed: number;
}

export interface ActionBanner {
	readonly id: number;
	readonly label: string;
	readonly backToBack: boolean;
	readonly combo: number;
	readonly attackLines: number;
	readonly clearedRows: readonly number[];
}

export interface EngineStats {
	readonly ticks: number;
	readonly elapsedMs: number;
	readonly linesCleared: number;
	readonly piecesLocked: number;
	readonly attacksSent: number;
	readonly combo: number;
	readonly backToBack: boolean;
}

export interface EngineSnapshot {
	readonly mode: GameMode;
	readonly phase: MatchPhase;
	/** Remaining countdown value (`3`, `2`, `1`, or `0` during active play). */
	readonly countdownSeconds: number;
	readonly gameOverReason: GameOverReason | null;
	/** Flat 10x40 board buffer (`400` cells: rows `0..19` buffer, `20..39` visible). */
	readonly cells: Uint8Array;
	readonly activePiece: ActivePieceSnapshot | null;
	readonly holdPiece: PieceType | null;
	readonly holdLocked: boolean;
	readonly nextQueue: readonly PieceType[];
	readonly pendingGarbage: number;
	readonly stats: EngineStats;
	readonly lastAction: ActionBanner | null;
}

export interface EngineEventMap {
	lineClear: {
		linesCleared: number;
		spin: SpinKind;
		backToBack: boolean;
		combo: number;
		attackLines: number;
		clearedRows: readonly number[];
		label: string;
	};
	garbageSent: {
		lines: number;
		canceledLines: number;
	};
	pieceLocked: {
		piece: PieceType;
	};
	gameOver: {
		reason: GameOverReason;
		elapsedMs: number;
		linesCleared: number;
		piecesLocked: number;
	};
}
