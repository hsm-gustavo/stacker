import { describe, expect, it } from "vitest";
import { Board } from "./board";
import {
	CELL_EMPTY,
	CELL_GARBAGE,
	PIECE_DEFINITIONS,
	PIECE_TO_CELL,
} from "./pieces";
import { BOARD_COLS, BUFFER_ROWS, TOTAL_ROWS, VISIBLE_ROWS } from "./types";

describe("Board (10x40)", () => {
	it("initializes a 10x40 matrix (20 buffer + 20 visible rows)", () => {
		const board = new Board();
		expect(board.cols).toBe(10);
		expect(board.bufferRows).toBe(20);
		expect(board.visibleRows).toBe(20);
		expect(board.totalRows).toBe(40);
		expect(board.toUint8Array()).toHaveLength(BOARD_COLS * TOTAL_ROWS);
		expect(VISIBLE_ROWS + BUFFER_ROWS).toBe(TOTAL_ROWS);
	});

	it("enforces wall, floor, and block collisions", () => {
		const board = new Board();

		// Horizontal I in state 0 occupies dx = 0..3, dy = 1
		expect(board.canPlace("I", 0, 20, 0)).toBe(true);
		expect(board.canPlace("I", -1, 20, 0)).toBe(false); // Left wall
		expect(board.canPlace("I", 6, 20, 0)).toBe(true); // Rightmost valid (cols 6..9)
		expect(board.canPlace("I", 7, 20, 0)).toBe(false); // Right wall
		expect(board.canPlace("I", 3, 38, 0)).toBe(true); // Bottom row (38 + 1 = 39)
		expect(board.canPlace("I", 3, 39, 0)).toBe(false); // Past floor (40)

		// Place an obstacle at (4, 30)
		board.setCell(4, 30, PIECE_TO_CELL.T);
		expect(board.canPlace("I", 3, 29, 0)).toBe(false);
	});

	it("projects accurate Ghost Piece Y coordinates", () => {
		const board = new Board();
		const def = PIECE_DEFINITIONS.T;

		// Empty board: state 0 T has bottom minos at dy=1, so ghostY should be 38 (minos on row 39)
		expect(board.computeGhostY("T", def.spawnX, def.spawnY, 0)).toBe(38);

		// Add stack block in column 4 at row 32 -> T's bottom row (dy=1) must stop at row 31 -> ghostY = 30
		board.setCell(4, 32, PIECE_TO_CELL.O);
		expect(board.computeGhostY("T", def.spawnX, def.spawnY, 0)).toBe(30);
	});

	it("clears single and non-contiguous / quad lines and compacts upper blocks downward", () => {
		const board = new Board();

		// Fill rows 39, 38, 36, 35 completely (4 lines), leave row 37 incomplete with a marker at col 2,
		// and place a floating marker above at (5, 30).
		for (const fullY of [35, 36, 38, 39]) {
			for (let x = 0; x < BOARD_COLS; x++) {
				board.setCell(x, fullY, PIECE_TO_CELL.I);
			}
		}
		board.setCell(2, 37, PIECE_TO_CELL.Z);
		board.setCell(5, 30, PIECE_TO_CELL.L);

		const result = board.clearFullLines();
		expect(result.count).toBe(4);
		expect(result.clearedRows).toEqual([35, 36, 38, 39]);

		// Row 37 had 2 cleared lines below it (38, 39), so it drops to row 39
		expect(board.getCell(2, 39)).toBe(PIECE_TO_CELL.Z);
		// Row 30 had all 4 cleared lines below it, so it drops to row 34
		expect(board.getCell(5, 34)).toBe(PIECE_TO_CELL.L);
		expect(board.getCell(5, 30)).toBe(CELL_EMPTY);
	});

	it("detects Block Out on spawn and Lock Out above visible playfield", () => {
		const board = new Board();
		expect(board.canSpawn("T")).toBe(true);

		// Lock a piece completely inside the invisible buffer (rows 10..11 < 20)
		const highLock = board.lockPiece("O", 3, 10, 0);
		expect(highLock.lockedOut).toBe(true);

		// Lock a piece partially visible (y=19 -> minos on rows 19 and 20) -> NOT locked out
		const partialVisibleLock = board.lockPiece("O", 3, 19, 0);
		expect(partialVisibleLock.lockedOut).toBe(false);

		// Block the spawn cells of T (spawnX=3, spawnY=18 -> occupies (4,18), (3..5,19))
		board.setCell(4, 18, PIECE_TO_CELL.S);
		expect(board.canSpawn("T")).toBe(false);
	});

	it("inserts garbage lines from the bottom with a deterministic shared hole column", () => {
		const board = new Board();
		board.setCell(0, 39, PIECE_TO_CELL.J);

		const { toppedOut } = board.insertGarbageLines(3, 6);
		expect(toppedOut).toBe(false);

		// Previous bottom block at (0, 39) moved up by 3 to (0, 36)
		expect(board.getCell(0, 36)).toBe(PIECE_TO_CELL.J);

		// Bottom 3 rows (37, 38, 39) are garbage with hole at column 6
		for (const y of [37, 38, 39]) {
			for (let x = 0; x < BOARD_COLS; x++) {
				expect(board.getCell(x, y)).toBe(x === 6 ? CELL_EMPTY : CELL_GARBAGE);
			}
		}
	});
});
