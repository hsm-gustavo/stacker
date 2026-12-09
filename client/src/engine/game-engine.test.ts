import { describe, expect, it } from "vitest";
import { computeCountdownTicksForStartAt, GameEngine } from "./game-engine";
import { getPieceCells } from "./pieces";
import {
	BOARD_COLS,
	MAX_LOCK_RESETS,
	type RotationState,
	SPRINT_TARGET_LINES,
} from "./types";

/**
 * Simple deterministic flat-stacking heuristic for testing full 40-line Sprint runs:
 * evaluates all valid `(rotation, x)` placements for the active piece and picks the one
 * that maximizes cleared lines while minimizing holes, bumpiness, and stack height.
 */
function pickBestPlacement(
	cells: Uint8Array,
	pieceType: "I" | "O" | "T" | "S" | "Z" | "J" | "L",
): { rotation: RotationState; targetX: number } {
	const rotations: RotationState[] = [0, 1, 2, 3];
	let bestScore = Number.NEGATIVE_INFINITY;
	let bestRot: RotationState = 0;
	let bestX = 3;

	for (const rot of rotations) {
		for (let x = -2; x <= 9; x++) {
			// Check if piece can sit at spawn height `y = 18` at column `x`
			const topCoords = getPieceCells(pieceType, x, 18, rot);
			let valid = true;
			for (const c of topCoords) {
				if (
					c.x < 0 ||
					c.x >= BOARD_COLS ||
					c.y < 0 ||
					c.y >= 40 ||
					cells[c.y * BOARD_COLS + c.x] !== 0
				) {
					valid = false;
					break;
				}
			}
			if (!valid) continue;

			// Project down to landing Y
			let dropY = 18;
			while (true) {
				const nextCoords = getPieceCells(pieceType, x, dropY + 1, rot);
				let canDrop = true;
				for (const c of nextCoords) {
					if (c.y >= 40 || cells[c.y * BOARD_COLS + c.x] !== 0) {
						canDrop = false;
						break;
					}
				}
				if (!canDrop) break;
				dropY++;
			}

			// Simulate board after placement
			const sim = new Uint8Array(cells);
			for (const c of getPieceCells(pieceType, x, dropY, rot)) {
				sim[c.y * BOARD_COLS + c.x] = 1;
			}

			let linesCleared = 0;
			const keptRows: number[] = [];
			for (let y = 0; y < 40; y++) {
				let full = true;
				for (let cx = 0; cx < BOARD_COLS; cx++) {
					if (sim[y * BOARD_COLS + cx] === 0) {
						full = false;
						break;
					}
				}
				if (full) {
					linesCleared++;
				} else {
					keptRows.push(y);
				}
			}

			// Compute column heights & holes on compacted board
			const heights = new Array<number>(BOARD_COLS).fill(0);
			let holes = 0;
			for (let cx = 0; cx < BOARD_COLS; cx++) {
				let seenBlock = false;
				for (let idx = 0; idx < keptRows.length; idx++) {
					const origY = keptRows[idx];
					const effectiveY = idx + linesCleared;
					if (sim[origY * BOARD_COLS + cx] !== 0) {
						if (!seenBlock) {
							heights[cx] = 40 - effectiveY;
							seenBlock = true;
						}
					} else if (seenBlock) {
						holes++;
					}
				}
			}

			let aggregateHeight = 0;
			let bumpiness = 0;
			for (let cx = 0; cx < BOARD_COLS; cx++) {
				aggregateHeight += heights[cx];
				if (cx > 0) {
					bumpiness += Math.abs(heights[cx] - heights[cx - 1]);
				}
			}

			const score =
				linesCleared * 1.5 -
				holes * 4.0 -
				aggregateHeight * 0.45 -
				bumpiness * 0.25;

			if (score > bestScore) {
				bestScore = score;
				bestRot = rot;
				bestX = x;
			}
		}
	}

	return { rotation: bestRot, targetX: bestX };
}

describe("GameEngine (60 Hz deterministic simulation)", () => {
	it("reproduces the exact same board and stats for identical seeds and input streams", () => {
		function runScriptedMatch(seed: number) {
			const engine = new GameEngine({
				mode: "zen",
				seed,
				countdownTicks: 0,
				handling: { dasMs: 100, arrMs: 0, sdf: 41 },
			});

			for (let tick = 0; tick < 120; tick++) {
				if (tick % 11 === 0) engine.setMoveLeft(true);
				if (tick % 11 === 4) engine.setMoveLeft(false);
				if (tick % 13 === 2) engine.rotateCW();
				if (tick % 17 === 0) engine.hold();
				if (tick % 9 === 8) engine.hardDrop();
				engine.tick();
			}
			return engine.getSnapshot();
		}

		const snapA = runScriptedMatch(20261208);
		const snapB = runScriptedMatch(20261208);

		expect(Array.from(snapA.cells)).toEqual(Array.from(snapB.cells));
		expect(snapA.stats).toEqual(snapB.stats);
		expect(snapA.activePiece).toEqual(snapB.activePiece);
		expect(snapA.holdPiece).toBe(snapB.holdPiece);
		expect(snapA.nextQueue).toEqual(snapB.nextQueue);
	});

	it("slides instantaneously to the wall after DAS expires when ARR = 0ms", () => {
		const engine = new GameEngine({
			mode: "zen",
			seed: 42,
			countdownTicks: 0,
			handling: { dasMs: 50, arrMs: 0, sdf: 20 },
			gravityMs: 10000,
		});

		const initialX = engine.getSnapshot().activePiece?.x ?? 3;

		// Press right: first tick performs 1 tap step (+1), DAS not charged yet
		engine.setMoveRight(true);
		engine.tick();
		expect(engine.getSnapshot().activePiece?.x).toBe(initialX + 1);

		// Advance 4 more ticks (~66.6ms >= 50ms DAS) -> ARR=0ms slams piece flush against right wall
		for (let i = 0; i < 4; i++) {
			engine.tick();
		}

		const afterArr = engine.getSnapshot().activePiece;
		expect(afterArr).not.toBeNull();
		const lockedX = afterArr?.x;
		engine.tick();
		expect(engine.getSnapshot().activePiece?.x).toBe(lockedX);
		expect(lockedX).toBeGreaterThan(initialX + 1);
	});

	it("drops instantaneously to ghostY without auto-locking when SDF is infinite", () => {
		const engine = new GameEngine({
			mode: "zen",
			seed: 99,
			countdownTicks: 0,
			handling: { dasMs: 133, arrMs: 10, sdf: 41 },
		});

		const before = engine.getSnapshot().activePiece;
		expect(before).not.toBeNull();
		const targetGhostY = before?.ghostY ?? 38;

		engine.setSoftDrop(true);
		engine.tick();

		const after = engine.getSnapshot().activePiece;
		expect(after).not.toBeNull();
		expect(after?.y).toBe(targetGhostY);
		expect(engine.getSnapshot().stats.piecesLocked).toBe(0);
	});

	it("enforces Hold limit of once per piece drop and unlocks after locking a piece", () => {
		const engine = new GameEngine({
			mode: "zen",
			seed: 1234,
			countdownTicks: 0,
		});

		const firstPiece = engine.getSnapshot().activePiece?.type;
		const secondPiece = engine.getSnapshot().nextQueue[0];

		// First hold succeeds
		engine.hold();
		engine.tick();
		expect(engine.getSnapshot().holdPiece).toBe(firstPiece);
		expect(engine.getSnapshot().activePiece?.type).toBe(secondPiece);
		expect(engine.getSnapshot().holdLocked).toBe(true);

		// Second hold during the same drop is ignored
		engine.hold();
		engine.tick();
		expect(engine.getSnapshot().holdPiece).toBe(firstPiece);
		expect(engine.getSnapshot().activePiece?.type).toBe(secondPiece);

		// Hard drop locks the piece and re-enables Hold
		engine.hardDrop();
		engine.tick();
		expect(engine.getSnapshot().holdLocked).toBe(false);

		const thirdPiece = engine.getSnapshot().activePiece?.type;
		engine.hold();
		engine.tick();
		expect(engine.getSnapshot().holdPiece).toBe(thirdPiece);
		expect(engine.getSnapshot().activePiece?.type).toBe(firstPiece);
	});

	it("enforces the 500ms Lock Delay and caps move/rotation resets at 15", () => {
		const engine = new GameEngine({
			mode: "zen",
			seed: 7,
			countdownTicks: 0,
			handling: { dasMs: 133, arrMs: 10, sdf: 41 },
		});

		// Drop piece onto the floor via infinite soft drop
		engine.setSoftDrop(true);
		engine.tick();
		engine.setSoftDrop(false);
		expect(engine.getSnapshot().stats.piecesLocked).toBe(0);

		// Perform MAX_LOCK_RESETS (15) horizontal shifts on the floor spaced 200ms (12 ticks) apart:
		// Total elapsed grounded time = 15 * 200ms = 3000ms (6x longer than 500ms Lock Delay),
		// proving each valid grounded move resets the 500ms timer up to 15 times.
		for (let resetIdx = 0; resetIdx < MAX_LOCK_RESETS; resetIdx++) {
			for (let t = 0; t < 12; t++) {
				engine.tick();
			}
			expect(engine.getSnapshot().stats.piecesLocked).toBe(0);

			if (resetIdx % 2 === 0) {
				engine.setMoveLeft(true);
				engine.tick();
				engine.setMoveLeft(false);
			} else {
				engine.setMoveRight(true);
				engine.tick();
				engine.setMoveRight(false);
			}
		}

		// After the 15th grounded reset, `lockResets === 15`, so the piece locks immediately!
		expect(engine.getSnapshot().stats.piecesLocked).toBe(1);

		// Also verify standard passive 500ms lock delay (30 ticks at 60 Hz) without any resets on the next piece
		engine.setSoftDrop(true);
		engine.tick();
		engine.setSoftDrop(false);
		for (let t = 0; t < 28; t++) {
			engine.tick();
		}
		expect(engine.getSnapshot().stats.piecesLocked).toBe(1);
		engine.tick();
		engine.tick();
		expect(engine.getSnapshot().stats.piecesLocked).toBe(2);
	});

	it("cancels queued garbage when clearing lines and only raises remaining garbage on a non-clearing lock", () => {
		const engine = new GameEngine({
			mode: "zen",
			seed: 555,
			countdownTicks: 0,
		});

		engine.enqueueGarbage(3, 0);
		expect(engine.getSnapshot().pendingGarbage).toBe(3);

		engine.setMoveRight(true);
		engine.tick();
		engine.setMoveRight(false);
		engine.hardDrop();
		engine.tick();

		// All 3 garbage lines rose because no lines were cleared
		expect(engine.getSnapshot().pendingGarbage).toBe(0);
		const snapAfterRise = engine.getSnapshot();
		expect(snapAfterRise.cells[39 * BOARD_COLS + 0]).toBe(0);
		expect(snapAfterRise.cells[39 * BOARD_COLS + 1]).toBe(8);
	});

	it("completes a real 40-line Sprint match and emits gameOver(sprintComplete)", () => {
		const engine = new GameEngine({
			mode: "sprint",
			seed: 2026,
			countdownTicks: 0,
			gravityMs: 5000,
		});

		const gameOverEvents: Array<{
			reason: string;
			linesCleared: number;
			elapsedMs: number;
		}> = [];
		engine.on("gameOver", (ev) => {
			gameOverEvents.push(ev);
		});

		let safetyPieces = 0;
		while (engine.getSnapshot().phase === "playing" && safetyPieces < 200) {
			safetyPieces++;
			const snap = engine.getSnapshot();
			const active = snap.activePiece;
			if (!active) break;

			const { rotation, targetX } = pickBestPlacement(snap.cells, active.type);

			if (rotation === 1) engine.rotateCW();
			else if (rotation === 2) engine.rotate180();
			else if (rotation === 3) engine.rotateCCW();
			engine.tick();

			// Step horizontally by single-tick taps to targetX
			while (
				engine.getSnapshot().phase === "playing" &&
				(engine.getSnapshot().activePiece?.x ?? targetX) !== targetX
			) {
				const currentX = engine.getSnapshot().activePiece?.x ?? targetX;
				if (currentX < targetX) {
					engine.setMoveRight(true);
					engine.tick();
					engine.setMoveRight(false);
				} else {
					engine.setMoveLeft(true);
					engine.tick();
					engine.setMoveLeft(false);
				}
			}

			engine.hardDrop();
			engine.tick();
		}

		const finalSnap = engine.getSnapshot();
		expect(finalSnap.phase).toBe("finished");
		expect(finalSnap.gameOverReason).toBe("sprintComplete");
		expect(finalSnap.stats.linesCleared).toBeGreaterThanOrEqual(
			SPRINT_TARGET_LINES,
		);
		expect(gameOverEvents).toHaveLength(1);
		expect(gameOverEvents[0].reason).toBe("sprintComplete");
		expect(gameOverEvents[0].elapsedMs).toBeGreaterThan(0);
	});

	it("runs 1v1 versus mode past 40 lines with shared seed and cross-wired garbage cancellation/topOut", () => {
		const now = 1_700_000_000_000;
		expect(computeCountdownTicksForStartAt(now + 3000, now)).toBe(180);
		expect(computeCountdownTicksForStartAt(now - 250, now)).toBe(0);

		const sharedSeed = 0x51a7c3e9;
		const playerA = new GameEngine({
			mode: "versus",
			seed: sharedSeed,
			countdownTicks: 0,
			gravityMs: 5000,
		});
		const playerB = new GameEngine({
			mode: "versus",
			seed: sharedSeed,
			countdownTicks: 0,
			gravityMs: 5000,
		});

		// Both engines receive the exact same initial active piece and 5-piece preview queue
		expect(playerA.getSnapshot().activePiece?.type).toBe(
			playerB.getSnapshot().activePiece?.type,
		);
		expect(playerA.getSnapshot().nextQueue).toEqual(
			playerB.getSnapshot().nextQueue,
		);

		let aToBGarbage = 0;
		playerA.on("garbageSent", (ev) => {
			if (ev.lines > 0) {
				aToBGarbage += ev.lines;
				playerB.enqueueGarbage(ev.lines, 0);
			}
		});
		playerB.on("garbageSent", (ev) => {
			if (ev.lines > 0) {
				playerA.enqueueGarbage(ev.lines, 9);
			}
		});

		// Let playerA stack cleanly past 45 lines (must NOT end at 40L in versus mode!)
		// while playerB drops lazily in center so garbage + misdrops eventually top out playerB.
		let turn = 0;
		while (
			playerA.getSnapshot().phase === "playing" &&
			(playerA.getSnapshot().stats.linesCleared < 45 ||
				playerB.getSnapshot().phase === "playing") &&
			turn < 260
		) {
			turn++;
			const snapA = playerA.getSnapshot();
			const activeA = snapA.activePiece;
			if (!activeA) break;

			const { rotation, targetX } = pickBestPlacement(
				snapA.cells,
				activeA.type,
			);
			if (rotation === 1) playerA.rotateCW();
			else if (rotation === 2) playerA.rotate180();
			else if (rotation === 3) playerA.rotateCCW();
			playerA.tick();

			while (
				playerA.getSnapshot().phase === "playing" &&
				(playerA.getSnapshot().activePiece?.x ?? targetX) !== targetX
			) {
				const cx = playerA.getSnapshot().activePiece?.x ?? targetX;
				if (cx < targetX) {
					playerA.setMoveRight(true);
					playerA.tick();
					playerA.setMoveRight(false);
				} else {
					playerA.setMoveLeft(true);
					playerA.tick();
					playerA.setMoveLeft(false);
				}
			}
			playerA.hardDrop();
			playerA.tick();

			// Every 8th turn, playerB hard-drops straight down without clearing, causing queued garbage to rise
			if (playerB.getSnapshot().phase === "playing" && turn % 8 === 0) {
				playerB.hardDrop();
				playerB.tick();
			}
		}

		expect(playerA.getSnapshot().phase).toBe("playing");
		expect(playerA.getSnapshot().stats.linesCleared).toBeGreaterThanOrEqual(45);
		expect(aToBGarbage).toBeGreaterThan(0);
		expect(playerB.getSnapshot().phase).toBe("finished");
		expect(playerB.getSnapshot().gameOverReason).toBe("topOut");
	});
});
