import { describe, expect, it } from "vitest";
import { Board } from "./board";
import { getPieceCells, PIECE_TO_CELL } from "./pieces";
import { ALL_PIECES } from "./rng";
import { detectTSpin, tryRotatePiece } from "./rotation";
import { type RotationState, TOTAL_ROWS } from "./types";

describe("Piece geometry & SRS rotations", () => {
	it("defines 4 distinct mino cells for every piece across all 4 rotation states", () => {
		const rotations: RotationState[] = [0, 1, 2, 3];

		for (const piece of ALL_PIECES) {
			for (const rot of rotations) {
				const cells = getPieceCells(piece, 0, 0, rot);
				expect(cells).toHaveLength(4);
				const uniqueKeys = new Set(cells.map((c) => `${c.x},${c.y}`));
				expect(uniqueKeys.size).toBe(4);
			}
		}
	});

	it("kicks vertical I piece away from the left and right walls on 90° rotation", () => {
		const board = new Board();

		// Vertical I in state 3 has minos at local dx=1 -> place at x=-1 so minos sit on column 0
		expect(board.canPlace("I", -1, 25, 3)).toBe(true);

		const leftKick = tryRotatePiece("I", -1, 25, 3, "cw", (p, x, y, r) =>
			board.canPlace(p, x, y, r),
		);
		expect(leftKick.success).toBe(true);
		expect(leftKick.rotation).toBe(0);
		expect(leftKick.x).toBe(0); // Kicked +1 right so horizontal I fits cols 0..3
		expect(leftKick.kickIndex).toBeGreaterThan(0);

		// Vertical I in state 1 has minos at local dx=2 -> place at x=7 so minos sit on column 9
		expect(board.canPlace("I", 7, 25, 1)).toBe(true);

		const rightKick = tryRotatePiece("I", 7, 25, 1, "ccw", (p, x, y, r) =>
			board.canPlace(p, x, y, r),
		);
		expect(rightKick.success).toBe(true);
		expect(rightKick.rotation).toBe(0);
		expect(rightKick.x).toBe(6); // Kicked -1 left so horizontal I fits cols 6..9
		expect(rightKick.kickIndex).toBeGreaterThan(0);
	});

	it("kicks pieces upward off the floor when rotating near row 39", () => {
		const board = new Board();

		// Horizontal T in state 0 at y=38 sits on rows 38 and 39 (floor).
		// Rotating CW to state 1 extends to dy=2 (row 40, out of bounds), requiring an upward floor kick.
		expect(board.canPlace("T", 4, 38, 0)).toBe(true);

		const floorKick = tryRotatePiece("T", 4, 38, 0, "cw", (p, x, y, r) =>
			board.canPlace(p, x, y, r),
		);
		expect(floorKick.success).toBe(true);
		expect(floorKick.rotation).toBe(1);
		expect(floorKick.y).toBe(37);
	});

	it("supports 180° rotation with wall kicks when basic 180° rotation is obstructed", () => {
		const board = new Board();

		// Place T in state 0 at (4, 37) and block (5, 39) where state 2's bottom tip would land.
		board.setCell(5, 39, PIECE_TO_CELL.O);
		expect(board.canPlace("T", 4, 37, 0)).toBe(true);
		expect(board.canPlace("T", 4, 37, 2)).toBe(false);

		const rot180 = tryRotatePiece("T", 4, 37, 0, "180", (p, x, y, r) =>
			board.canPlace(p, x, y, r),
		);
		expect(rot180.success).toBe(true);
		expect(rot180.rotation).toBe(2);
		expect(rot180.y).toBe(36); // Kicked 1 row upward (`0>2` kick [0, -1])
		expect(rot180.kickIndex).toBe(1);
	});

	it("detects T-Spin Double overhang slot and distinguishes T-Spin Mini", () => {
		const board = new Board();
		const bottom = TOTAL_ROWS - 1; // 39

		// Build a classic T-Spin Double slot centered at column 4 (T bounding box x=3, y=37):
		// Row 37: . . . X . . X X X X (left overhang at col 3, right stack wall at cols 6..9)
		// Row 38: X X X . . . X X X X
		// Row 39: X X X X . X X X X X
		for (let x = 0; x < 10; x++) {
			if (x !== 4) board.setCell(x, bottom, PIECE_TO_CELL.J);
			if (x < 3 || x > 5) board.setCell(x, bottom - 1, PIECE_TO_CELL.J);
			if (x >= 6) board.setCell(x, bottom - 2, PIECE_TO_CELL.J);
		}
		board.setCell(3, bottom - 2, PIECE_TO_CELL.L);

		// T rests against the right wall in state 3 (pointing left) at (4, 36):
		// occupies (5,36), (4,37), (5,37), (5,38).
		// Basic `3>2` rotation at (4,36) is blocked by (6,37), so SRS kick #2 [-1, +1] tucks T into (3, 37, state 2)!
		expect(board.canPlace("T", 4, bottom - 3, 3)).toBe(true);
		const rotated = tryRotatePiece("T", 4, bottom - 3, 3, "ccw", (p, x, y, r) =>
			board.canPlace(p, x, y, r),
		);

		expect(rotated.success).toBe(true);
		expect(rotated.x).toBe(3);
		expect(rotated.y).toBe(bottom - 2);
		expect(rotated.rotation).toBe(2);
		expect(rotated.kickIndex).toBe(2);

		// In state 2 (pointing down), front corners are (3, 39) and (5, 39) — both occupied -> full T-Spin!
		const spin = detectTSpin(
			"T",
			rotated.x,
			rotated.y,
			rotated.rotation,
			true,
			rotated.kickIndex,
			(bx, by) => board.isCellBlocked(bx, by),
		);
		expect(spin).toBe("tspin");

		// Calling clearFullLines after locking T clears both rows 38 and 39 (T-Spin Double)
		board.lockPiece("T", rotated.x, rotated.y, rotated.rotation);
		expect(board.clearFullLines().count).toBe(2);

		// If last move was NOT a rotation, spin must be "none"
		const noSpin = detectTSpin(
			"T",
			rotated.x,
			rotated.y,
			rotated.rotation,
			false,
			rotated.kickIndex,
			(bx, by) => board.isCellBlocked(bx, by),
		);
		expect(noSpin).toBe("none");

		// Mini scenario: T in state 0 (pointing up) at (0, 38) touching floor:
		// Corners: (0,38)=occupied, (2,38)=empty, (0,40)=floor, (2,40)=floor -> 3 corners, only 1 front corner!
		const miniBoard = new Board();
		miniBoard.setCell(0, 38, PIECE_TO_CELL.Z);
		const miniSpin = detectTSpin("T", 0, 38, 0, true, 1, (bx, by) =>
			miniBoard.isCellBlocked(bx, by),
		);
		expect(miniSpin).toBe("tspinMini");
	});
});
