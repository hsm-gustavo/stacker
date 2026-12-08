/**
 * Board coordinate convention used throughout Stacker's pure engine:
 * - `x`: column index from `0` (left wall) to `BOARD_COLS - 1` (`9`, right wall).
 * - `y`: row index from `0` (top of the 20-row invisible buffer) to `TOTAL_ROWS - 1` (`39`, floor).
 *   - Buffer rows: `0 .. 19` (`BUFFER_ROWS = 20`)
 *   - Visible playfield rows: `20 .. 39` (`VISIBLE_ROWS = 20`, where `20` is top visible row and `39` is bottom row)
 *
 * Within a piece's local bounding box:
 * - `(x, y)` denotes the top-left corner of the piece's bounding box on the board (`4x4` for `I`, `3x3` for `O/T/S/Z/J/L`).
 * - Each mino offset `[dx, dy]` is added to `(x, y)` (`boardX = x + dx`, `boardY = y + dy`).
 */

import { BUFFER_ROWS, type PieceType, type RotationState } from "./types";

export type CellOffset = readonly [dx: number, dy: number];

/**
 * Numeric cell encoding stored inside the `10x40` board `Uint8Array`:
 * `0` = empty, `1..7` = locked piece colors, `8` = neutral garbage cell.
 */
export const CELL_EMPTY = 0;
export const CELL_GARBAGE = 8;

export type CellValue = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

export const PIECE_TO_CELL: Readonly<Record<PieceType, CellValue>> = {
	I: 1,
	O: 2,
	T: 3,
	S: 4,
	Z: 5,
	J: 6,
	L: 7,
};

export const CELL_TO_PIECE: Readonly<Record<number, PieceType | undefined>> = {
	1: "I",
	2: "O",
	3: "T",
	4: "S",
	5: "Z",
	6: "J",
	7: "L",
};

/**
 * High-contrast hex colors (0xRRGGBB) for WebGL / PixiJS rendering.
 */
export const CELL_COLORS_HEX: Readonly<Record<CellValue, number>> = {
	0: 0x000000,
	1: 0x38bdf8, // I - Cyan
	2: 0xfacc15, // O - Yellow
	3: 0xc084fc, // T - Purple
	4: 0x4ade80, // S - Green
	5: 0xf87171, // Z - Red
	6: 0x60a5fa, // J - Blue
	7: 0xfb923c, // L - Orange
	8: 0x64748b, // Garbage - Slate
};

export interface PieceDefinition {
	readonly type: PieceType;
	readonly size: 3 | 4;
	readonly spawnX: number;
	readonly spawnY: number;
	readonly shapes: Readonly<
		Record<
			RotationState,
			readonly [CellOffset, CellOffset, CellOffset, CellOffset]
		>
	>;
}

/**
 * Standard SRS spawn position:
 * - Centered horizontally (`x = 3`, placing 3-wide pieces in cols 3..5 and 4-wide `I` in cols 3..6).
 * - Spawned at `y = BUFFER_ROWS - 2` (`18`), so the bottom minos of the spawn orientation sit at row `19`
 *   (immediately above visible row `20`) or row `20`, matching competitive guideline stackers.
 */
const DEFAULT_SPAWN_X = 3;
const DEFAULT_SPAWN_Y = BUFFER_ROWS - 2;

export const PIECE_DEFINITIONS: Readonly<Record<PieceType, PieceDefinition>> = {
	I: {
		type: "I",
		size: 4,
		spawnX: DEFAULT_SPAWN_X,
		spawnY: DEFAULT_SPAWN_Y,
		shapes: {
			0: [
				[0, 1],
				[1, 1],
				[2, 1],
				[3, 1],
			],
			1: [
				[2, 0],
				[2, 1],
				[2, 2],
				[2, 3],
			],
			2: [
				[0, 2],
				[1, 2],
				[2, 2],
				[3, 2],
			],
			3: [
				[1, 0],
				[1, 1],
				[1, 2],
				[1, 3],
			],
		},
	},
	O: {
		type: "O",
		size: 3,
		spawnX: DEFAULT_SPAWN_X,
		spawnY: DEFAULT_SPAWN_Y,
		shapes: {
			0: [
				[1, 0],
				[2, 0],
				[1, 1],
				[2, 1],
			],
			1: [
				[1, 0],
				[2, 0],
				[1, 1],
				[2, 1],
			],
			2: [
				[1, 0],
				[2, 0],
				[1, 1],
				[2, 1],
			],
			3: [
				[1, 0],
				[2, 0],
				[1, 1],
				[2, 1],
			],
		},
	},
	T: {
		type: "T",
		size: 3,
		spawnX: DEFAULT_SPAWN_X,
		spawnY: DEFAULT_SPAWN_Y,
		shapes: {
			0: [
				[1, 0],
				[0, 1],
				[1, 1],
				[2, 1],
			],
			1: [
				[1, 0],
				[1, 1],
				[2, 1],
				[1, 2],
			],
			2: [
				[0, 1],
				[1, 1],
				[2, 1],
				[1, 2],
			],
			3: [
				[1, 0],
				[0, 1],
				[1, 1],
				[1, 2],
			],
		},
	},
	S: {
		type: "S",
		size: 3,
		spawnX: DEFAULT_SPAWN_X,
		spawnY: DEFAULT_SPAWN_Y,
		shapes: {
			0: [
				[1, 0],
				[2, 0],
				[0, 1],
				[1, 1],
			],
			1: [
				[1, 0],
				[1, 1],
				[2, 1],
				[2, 2],
			],
			2: [
				[1, 1],
				[2, 1],
				[0, 2],
				[1, 2],
			],
			3: [
				[0, 0],
				[0, 1],
				[1, 1],
				[1, 2],
			],
		},
	},
	Z: {
		type: "Z",
		size: 3,
		spawnX: DEFAULT_SPAWN_X,
		spawnY: DEFAULT_SPAWN_Y,
		shapes: {
			0: [
				[0, 0],
				[1, 0],
				[1, 1],
				[2, 1],
			],
			1: [
				[2, 0],
				[1, 1],
				[2, 1],
				[1, 2],
			],
			2: [
				[0, 1],
				[1, 1],
				[1, 2],
				[2, 2],
			],
			3: [
				[1, 0],
				[0, 1],
				[1, 1],
				[0, 2],
			],
		},
	},
	J: {
		type: "J",
		size: 3,
		spawnX: DEFAULT_SPAWN_X,
		spawnY: DEFAULT_SPAWN_Y,
		shapes: {
			0: [
				[0, 0],
				[0, 1],
				[1, 1],
				[2, 1],
			],
			1: [
				[1, 0],
				[2, 0],
				[1, 1],
				[1, 2],
			],
			2: [
				[0, 1],
				[1, 1],
				[2, 1],
				[2, 2],
			],
			3: [
				[1, 0],
				[1, 1],
				[0, 2],
				[1, 2],
			],
		},
	},
	L: {
		type: "L",
		size: 3,
		spawnX: DEFAULT_SPAWN_X,
		spawnY: DEFAULT_SPAWN_Y,
		shapes: {
			0: [
				[2, 0],
				[0, 1],
				[1, 1],
				[2, 1],
			],
			1: [
				[1, 0],
				[1, 1],
				[1, 2],
				[2, 2],
			],
			2: [
				[0, 1],
				[1, 1],
				[2, 1],
				[0, 2],
			],
			3: [
				[0, 0],
				[1, 0],
				[1, 1],
				[1, 2],
			],
		},
	},
};

export interface BoardCoord {
	readonly x: number;
	readonly y: number;
}

/**
 * Returns the 4 local `[dx, dy]` mino offsets for a piece and rotation state.
 */
export function getPieceOffsets(
	piece: PieceType,
	rotation: RotationState,
): readonly [CellOffset, CellOffset, CellOffset, CellOffset] {
	return PIECE_DEFINITIONS[piece].shapes[rotation];
}

/**
 * Projects a piece's 4 minos onto absolute board coordinates.
 */
export function getPieceCells(
	piece: PieceType,
	x: number,
	y: number,
	rotation: RotationState,
): [BoardCoord, BoardCoord, BoardCoord, BoardCoord] {
	const [a, b, c, d] = PIECE_DEFINITIONS[piece].shapes[rotation];
	return [
		{ x: x + a[0], y: y + a[1] },
		{ x: x + b[0], y: y + b[1] },
		{ x: x + c[0], y: y + c[1] },
		{ x: x + d[0], y: y + d[1] },
	];
}
