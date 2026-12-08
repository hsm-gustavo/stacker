/**
 * Pure TypeScript contracts for Stacker's deterministic core engine.
 * Decoupled 100% from React, DOM, and PixiJS per SPEC.md Section 2 & 3.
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

export type SoloMode = "sprint" | "zen";

export type PieceType = "I" | "O" | "T" | "S" | "Z" | "J" | "L";

export type RotationState = 0 | 1 | 2 | 3;

export interface HandlingConfig {
	/** Delayed Auto Shift in milliseconds (default: 133ms) */
	dasMs: number;
	/** Auto Repeat Rate in milliseconds (default: 10ms; 0ms = instant to wall) */
	arrMs: number;
	/** Soft Drop Factor multiplier (default: 20; 0 represents instant/infinite soft drop) */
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

export interface EngineEventMap {
	lineClear: {
		linesCleared: number;
		isSpin: boolean;
		backToBack: boolean;
		combo: number;
	};
	garbageSent: {
		lines: number;
		canceledLines: number;
	};
	pieceLocked: {
		piece: PieceType;
	};
	gameOver: {
		reason: "topOut" | "sprintComplete";
		elapsedMs: number;
		linesCleared: number;
	};
}
