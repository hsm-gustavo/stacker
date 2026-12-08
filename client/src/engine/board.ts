import {
	CELL_EMPTY,
	CELL_GARBAGE,
	type CellValue,
	getPieceCells,
	PIECE_DEFINITIONS,
	PIECE_TO_CELL,
} from "./pieces";
import {
	BOARD_COLS,
	BUFFER_ROWS,
	type PieceType,
	type RotationState,
	TOTAL_ROWS,
	VISIBLE_ROWS,
} from "./types";

export interface ClearLinesResult {
	readonly count: number;
	readonly clearedRows: readonly number[];
}

/**
 * Pure 10x40 playfield matrix (`0..19` invisible top buffer + `20..39` visible rows).
 * Backed by a flat `Uint8Array(400)` for zero-overhead cloning, fast collision checks,
 * and compact network serialization in Phase 3.
 */
export class Board {
	readonly cols = BOARD_COLS;
	readonly totalRows = TOTAL_ROWS;
	readonly visibleRows = VISIBLE_ROWS;
	readonly bufferRows = BUFFER_ROWS;

	private readonly cells: Uint8Array;

	constructor(initialCells?: Uint8Array) {
		if (initialCells) {
			if (initialCells.length !== BOARD_COLS * TOTAL_ROWS) {
				throw new Error(
					`Invalid board buffer length: expected ${BOARD_COLS * TOTAL_ROWS}, got ${initialCells.length}`,
				);
			}
			this.cells = new Uint8Array(initialCells);
		} else {
			this.cells = new Uint8Array(BOARD_COLS * TOTAL_ROWS);
		}
	}

	/** Resets every cell in the 10x40 grid to empty. */
	clear(): void {
		this.cells.fill(CELL_EMPTY);
	}

	/** Deep-clones the current board matrix. */
	clone(): Board {
		return new Board(this.cells);
	}

	/** Returns a copy of the underlying `Uint8Array(400)` snapshot. */
	toUint8Array(): Uint8Array {
		return new Uint8Array(this.cells);
	}

	/** Reads the cell value at `(x, y)`. Out-of-bounds coordinates return `CELL_EMPTY`. */
	getCell(x: number, y: number): CellValue {
		if (x < 0 || x >= BOARD_COLS || y < 0 || y >= TOTAL_ROWS) {
			return CELL_EMPTY;
		}
		return this.cells[y * BOARD_COLS + x] as CellValue;
	}

	/** Sets the cell value at `(x, y)` when inside bounds. */
	setCell(x: number, y: number, value: CellValue): void {
		if (x < 0 || x >= BOARD_COLS || y < 0 || y >= TOTAL_ROWS) {
			return;
		}
		this.cells[y * BOARD_COLS + x] = value;
	}

	/**
	 * Returns true if `(x, y)` is outside the horizontal/bottom walls or occupied by a locked block.
	 * Coordinates above `y < 0` are treated as ceiling-blocked; `0 <= y < BUFFER_ROWS` are valid buffer rows.
	 */
	isCellBlocked(x: number, y: number): boolean {
		if (x < 0 || x >= BOARD_COLS || y < 0 || y >= TOTAL_ROWS) {
			return true;
		}
		return this.cells[y * BOARD_COLS + x] !== CELL_EMPTY;
	}

	/** Checks whether a piece fits at `(x, y)` with `rotation` without overlapping walls, floor, or blocks. */
	canPlace(
		piece: PieceType,
		x: number,
		y: number,
		rotation: RotationState,
	): boolean {
		const coords = getPieceCells(piece, x, y, rotation);
		for (const coord of coords) {
			if (this.isCellBlocked(coord.x, coord.y)) {
				return false;
			}
		}
		return true;
	}

	/** Checks whether the piece's default spawn location is valid (false = Block Out / Top Out). */
	canSpawn(piece: PieceType): boolean {
		const def = PIECE_DEFINITIONS[piece];
		return this.canPlace(piece, def.spawnX, def.spawnY, 0);
	}

	/**
	 * Projects the piece straight down from `(x, y)` to find the lowest valid `y`
	 * used for Ghost Piece rendering and Hard Drop execution.
	 */
	computeGhostY(
		piece: PieceType,
		x: number,
		y: number,
		rotation: RotationState,
	): number {
		if (!this.canPlace(piece, x, y, rotation)) {
			return y;
		}
		let ghostY = y;
		while (this.canPlace(piece, x, ghostY + 1, rotation)) {
			ghostY++;
		}
		return ghostY;
	}

	/**
	 * Writes the 4 minos of `piece` into the grid.
	 * Returns `{ lockedOut: true }` if ALL 4 locked minos sit strictly above the visible playfield (`y < BUFFER_ROWS`),
	 * which is the standard Guideline Lock Out (Top Out) condition.
	 */
	lockPiece(
		piece: PieceType,
		x: number,
		y: number,
		rotation: RotationState,
	): { readonly lockedOut: boolean } {
		const cellValue = PIECE_TO_CELL[piece];
		const coords = getPieceCells(piece, x, y, rotation);
		let allAboveVisible = true;

		for (const coord of coords) {
			this.setCell(coord.x, coord.y, cellValue);
			if (coord.y >= BUFFER_ROWS) {
				allAboveVisible = false;
			}
		}

		return { lockedOut: allAboveVisible };
	}

	/**
	 * Scans all 40 rows, removes completely filled lines, compacts rows above downward,
	 * and returns the number and indices of cleared rows.
	 */
	clearFullLines(): ClearLinesResult {
		const clearedRows: number[] = [];

		for (let y = 0; y < TOTAL_ROWS; y++) {
			if (this.isRowFull(y)) {
				clearedRows.push(y);
			}
		}

		if (clearedRows.length === 0) {
			return { count: 0, clearedRows };
		}

		let writeRow = TOTAL_ROWS - 1;
		for (let readRow = TOTAL_ROWS - 1; readRow >= 0; readRow--) {
			if (this.isRowFull(readRow)) {
				continue;
			}
			if (writeRow !== readRow) {
				this.copyRow(readRow, writeRow);
			}
			writeRow--;
		}

		while (writeRow >= 0) {
			this.clearRow(writeRow);
			writeRow--;
		}

		return {
			count: clearedRows.length,
			clearedRows,
		};
	}

	/**
	 * Pushes existing stack upward by `lines` rows and inserts `lines` garbage rows at the bottom
	 * sharing `holeColumn` (`0..9`). Returns `{ toppedOut: true }` if blocks are pushed past row `0`.
	 */
	insertGarbageLines(
		lines: number,
		holeColumn: number,
	): { readonly toppedOut: boolean } {
		if (lines <= 0) {
			return { toppedOut: false };
		}
		if (holeColumn < 0 || holeColumn >= BOARD_COLS) {
			throw new RangeError(
				`holeColumn must be between 0 and ${BOARD_COLS - 1}, got ${holeColumn}`,
			);
		}

		const clampedLines = Math.min(lines, TOTAL_ROWS);
		let toppedOut = false;

		for (let y = 0; y < clampedLines; y++) {
			if (!this.isRowEmpty(y)) {
				toppedOut = true;
				break;
			}
		}

		// Shift surviving rows upward
		for (let destY = 0; destY < TOTAL_ROWS - clampedLines; destY++) {
			this.copyRow(destY + clampedLines, destY);
		}

		// Fill bottom rows with garbage cells except at holeColumn
		for (let y = TOTAL_ROWS - clampedLines; y < TOTAL_ROWS; y++) {
			const rowOffset = y * BOARD_COLS;
			for (let x = 0; x < BOARD_COLS; x++) {
				this.cells[rowOffset + x] =
					x === holeColumn ? CELL_EMPTY : CELL_GARBAGE;
			}
		}

		return { toppedOut };
	}

	private isRowFull(y: number): boolean {
		const rowOffset = y * BOARD_COLS;
		for (let x = 0; x < BOARD_COLS; x++) {
			if (this.cells[rowOffset + x] === CELL_EMPTY) {
				return false;
			}
		}
		return true;
	}

	private isRowEmpty(y: number): boolean {
		const rowOffset = y * BOARD_COLS;
		for (let x = 0; x < BOARD_COLS; x++) {
			if (this.cells[rowOffset + x] !== CELL_EMPTY) {
				return false;
			}
		}
		return true;
	}

	private copyRow(fromY: number, toY: number): void {
		const srcStart = fromY * BOARD_COLS;
		const destStart = toY * BOARD_COLS;
		this.cells.copyWithin(destStart, srcStart, srcStart + BOARD_COLS);
	}

	private clearRow(y: number): void {
		const start = y * BOARD_COLS;
		this.cells.fill(CELL_EMPTY, start, start + BOARD_COLS);
	}
}
