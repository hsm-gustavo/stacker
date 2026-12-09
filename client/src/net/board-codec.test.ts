import { describe, expect, it } from "vitest";
import { GameEngine } from "#/engine/game-engine";
import {
	BOARD_TOTAL_CELLS,
	decodeBoardCells,
	deserializeBoardState,
	encodeBoardCells,
	serializeBoardState,
} from "#/net/board-codec";

describe("board-codec", () => {
	it("round-trips a live GameEngine snapshot losslessly", () => {
		const engine = new GameEngine({
			mode: "zen",
			seed: 0x1234abcd,
			countdownTicks: 0,
		});

		engine.enqueueGarbage(3, 4);
		engine.hold();
		engine.tick();
		engine.hardDrop();
		engine.tick();
		engine.setMoveLeft(true);
		engine.rotateCW();
		engine.tick();
		engine.setMoveLeft(false);

		const original = engine.getSnapshot();
		const wire = serializeBoardState(original);
		expect(wire.cells.length).toBe(536);

		const restored = deserializeBoardState(wire, original.phase, 0);
		expect(Array.from(restored.cells)).toEqual(Array.from(original.cells));
		expect(restored.activePiece).toEqual(original.activePiece);
		expect(restored.holdPiece).toBe(original.holdPiece);
		expect(restored.holdLocked).toBe(original.holdLocked);
		expect(restored.nextQueue).toEqual(original.nextQueue);
		expect(restored.pendingGarbage).toBe(0);
		expect(restored.stats).toEqual(original.stats);
	});

	it("preserves all valid cell values 0..8 including garbage (8)", () => {
		const cells = new Uint8Array(BOARD_TOTAL_CELLS);
		for (let i = 0; i <= 8; i++) {
			cells[390 + i] = i;
		}
		const encoded = encodeBoardCells(cells);
		const decoded = decodeBoardCells(encoded);
		expect(Array.from(decoded)).toEqual(Array.from(cells));
	});

	it("rejects malformed cell buffer sizes and out-of-range cell values", () => {
		expect(() => encodeBoardCells(new Uint8Array(10))).toThrow();

		const invalidCell = new Uint8Array(BOARD_TOTAL_CELLS);
		invalidCell[12] = 9;
		expect(() => encodeBoardCells(invalidCell)).toThrow();

		const badDecoded = btoa(
			String.fromCharCode(...new Array(BOARD_TOTAL_CELLS).fill(15)),
		);
		expect(() => decodeBoardCells(badDecoded)).toThrow();
	});
});
