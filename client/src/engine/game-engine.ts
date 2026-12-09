import { calculateAttack } from "./attack";
import { Board } from "./board";
import { getPieceCells, PIECE_DEFINITIONS } from "./pieces";
import { BagGenerator, Mulberry32 } from "./rng";
import {
	detectTSpin,
	type RotationDirection,
	tryRotatePiece,
} from "./rotation";
import {
	type ActionBanner,
	DEFAULT_COUNTDOWN_TICKS,
	DEFAULT_GRAVITY_MS,
	ENGINE_TICK_MS,
	type EngineEventMap,
	type EngineSnapshot,
	type GameMode,
	type GameOverReason,
	type HandlingConfig,
	LOCK_DELAY_MS,
	MAX_LOCK_RESETS,
	type MatchPhase,
	NEXT_QUEUE_SIZE,
	type PieceType,
	type RotationState,
	SPRINT_TARGET_LINES,
} from "./types";

type HorizontalDir = -1 | 1;

export interface PendingGarbageBatch {
	lines: number;
	readonly holeColumn: number;
}

export interface GameEngineOptions {
	readonly mode: GameMode;
	readonly seed: number;
	readonly handling?: HandlingConfig;
	/** Countdown duration in 60 Hz ticks (defaults to `180` = 3s; pass `0` in unit tests for instant start). */
	readonly countdownTicks?: number;
	/** Baseline gravity step interval in ms (defaults to `1000ms` per row). */
	readonly gravityMs?: number;
}

type EngineListener<K extends keyof EngineEventMap> = (
	payload: EngineEventMap[K],
) => void;

interface ActivePieceState {
	type: PieceType;
	x: number;
	y: number;
	rotation: RotationState;
	/** Lowest board row (`0..39`) reached by ANY mino of this piece so far. */
	lowestMinoY: number;
	lockTimerMs: number;
	lockResets: number;
	lastMoveWasRotation: boolean;
	lastKickIndex: number;
}

const DEFAULT_ENGINE_HANDLING: HandlingConfig = {
	dasMs: 133,
	arrMs: 10,
	sdf: 20,
};

function getMaxMinoY(
	piece: PieceType,
	x: number,
	y: number,
	rotation: RotationState,
): number {
	const cells = getPieceCells(piece, x, y, rotation);
	return Math.max(cells[0].y, cells[1].y, cells[2].y, cells[3].y);
}

/**
 * Computes the number of 60 Hz countdown ticks remaining until a target Unix timestamp (`startAtMs`).
 */
export function computeCountdownTicksForStartAt(
	startAtMs: number,
	nowMs: number,
	maxTicks = DEFAULT_COUNTDOWN_TICKS * 2,
): number {
	const remainingMs = Math.max(0, startAtMs - nowMs);
	const rawTicks = Math.round(remainingMs / ENGINE_TICK_MS);
	return Math.max(0, Math.min(maxTicks, rawTicks));
}

/**
 * Pure 60 Hz deterministic block-stacker simulation engine.
 * Zero dependencies on React, DOM, WebSocket, or PixiJS.
 */
export class GameEngine {
	private mode: GameMode;
	private seed: number;
	private handling: HandlingConfig;
	private readonly initialCountdownTicks: number;
	private readonly gravityMs: number;

	private board: Board;
	private bag: BagGenerator;
	private garbageRng: Mulberry32;

	private phase: MatchPhase = "countdown";
	private remainingCountdownTicks = 0;
	private gameOverReason: GameOverReason | null = null;

	private active: ActivePieceState | null = null;
	private holdPiece: PieceType | null = null;
	private holdLocked = false;
	private preHoldRequested = false;

	// Input & DAS/ARR state
	private leftHeld = false;
	private rightHeld = false;
	private softDropHeld = false;
	private activeHorizontalDir: HorizontalDir | null = null;
	private dasElapsedMs = 0;
	private arrElapsedMs = 0;
	private pendingTapShift: HorizontalDir | null = null;
	private commandQueue: Array<
		| { kind: "rotate"; direction: RotationDirection }
		| { kind: "hardDrop" }
		| { kind: "hold" }
	> = [];

	// Physics & match stats
	private gravityAccumulatorMs = 0;
	private ticks = 0;
	private linesCleared = 0;
	private piecesLocked = 0;
	private attacksSent = 0;
	private combo = -1;
	private backToBack = false;
	private actionSequenceId = 0;
	private lastAction: ActionBanner | null = null;
	private garbageQueue: PendingGarbageBatch[] = [];

	private readonly listeners: {
		[K in keyof EngineEventMap]: Set<EngineListener<K>>;
	} = {
		lineClear: new Set(),
		garbageSent: new Set(),
		pieceLocked: new Set(),
		gameOver: new Set(),
	};

	constructor(options: GameEngineOptions) {
		this.mode = options.mode;
		this.seed = options.seed >>> 0;
		this.handling = { ...(options.handling ?? DEFAULT_ENGINE_HANDLING) };
		this.initialCountdownTicks =
			options.countdownTicks ?? DEFAULT_COUNTDOWN_TICKS;
		this.gravityMs = Math.max(16, options.gravityMs ?? DEFAULT_GRAVITY_MS);

		this.board = new Board();
		this.bag = new BagGenerator(this.seed);
		this.garbageRng = new Mulberry32((this.seed ^ 0x9e3779b9) >>> 0);

		this.reset(this.seed, this.mode, this.initialCountdownTicks);
	}

	/** Subscribes to engine events (`lineClear`, `garbageSent`, `pieceLocked`, `gameOver`). Returns an unsubscribe fn. */
	on<K extends keyof EngineEventMap>(
		event: K,
		listener: EngineListener<K>,
	): () => void {
		this.listeners[event].add(listener);
		return () => {
			this.listeners[event].delete(listener);
		};
	}

	/** Updates DAS/ARR/SDF dynamically without resetting an active match. */
	setHandling(handling: HandlingConfig): void {
		this.handling = { ...handling };
	}

	/** Resets the board and match state with a given seed, mode, and optional countdown ticks override. */
	reset(
		newSeed?: number,
		newMode?: GameMode,
		countdownTicksOverride?: number,
	): void {
		if (typeof newSeed === "number") {
			this.seed = newSeed >>> 0;
		}
		if (newMode) {
			this.mode = newMode;
		}

		this.board = new Board();
		this.bag = new BagGenerator(this.seed);
		this.garbageRng = new Mulberry32((this.seed ^ 0x9e3779b9) >>> 0);

		this.gameOverReason = null;
		this.active = null;
		this.holdPiece = null;
		this.holdLocked = false;
		this.preHoldRequested = false;

		this.dasElapsedMs = 0;
		this.arrElapsedMs = 0;
		this.pendingTapShift = null;
		this.commandQueue = [];
		this.releaseAllInputs();

		this.gravityAccumulatorMs = 0;
		this.ticks = 0;
		this.linesCleared = 0;
		this.piecesLocked = 0;
		this.attacksSent = 0;
		this.combo = -1;
		this.backToBack = false;
		this.lastAction = null;
		this.garbageQueue = [];

		const resolvedCountdownTicks =
			typeof countdownTicksOverride === "number"
				? Math.max(0, Math.trunc(countdownTicksOverride))
				: this.initialCountdownTicks;

		if (resolvedCountdownTicks > 0) {
			this.phase = "countdown";
			this.remainingCountdownTicks = resolvedCountdownTicks;
		} else {
			this.phase = "playing";
			this.remainingCountdownTicks = 0;
			this.spawnNextPiece();
		}
	}

	/** Releases all held directional/drop keys (e.g., on window blur). */
	releaseAllInputs(): void {
		this.leftHeld = false;
		this.rightHeld = false;
		this.softDropHeld = false;
		this.activeHorizontalDir = null;
		this.dasElapsedMs = 0;
		this.arrElapsedMs = 0;
		this.pendingTapShift = null;
	}

	setMoveLeft(pressed: boolean): void {
		if (pressed === this.leftHeld) {
			return;
		}
		this.leftHeld = pressed;
		if (pressed) {
			this.activateHorizontalDirection(-1);
		} else if (this.activeHorizontalDir === -1) {
			if (this.rightHeld) {
				this.activateHorizontalDirection(1);
			} else {
				this.activeHorizontalDir = null;
				this.dasElapsedMs = 0;
				this.arrElapsedMs = 0;
			}
		}
	}

	setMoveRight(pressed: boolean): void {
		if (pressed === this.rightHeld) {
			return;
		}
		this.rightHeld = pressed;
		if (pressed) {
			this.activateHorizontalDirection(1);
		} else if (this.activeHorizontalDir === 1) {
			if (this.leftHeld) {
				this.activateHorizontalDirection(-1);
			} else {
				this.activeHorizontalDir = null;
				this.dasElapsedMs = 0;
				this.arrElapsedMs = 0;
			}
		}
	}

	setSoftDrop(pressed: boolean): void {
		this.softDropHeld = pressed;
	}

	rotateCW(): void {
		if (this.phase === "playing") {
			this.commandQueue.push({ kind: "rotate", direction: "cw" });
		}
	}

	rotateCCW(): void {
		if (this.phase === "playing") {
			this.commandQueue.push({ kind: "rotate", direction: "ccw" });
		}
	}

	rotate180(): void {
		if (this.phase === "playing") {
			this.commandQueue.push({ kind: "rotate", direction: "180" });
		}
	}

	hardDrop(): void {
		if (this.phase === "playing") {
			this.commandQueue.push({ kind: "hardDrop" });
		}
	}

	hold(): void {
		if (this.phase === "countdown") {
			this.preHoldRequested = true;
			return;
		}
		if (this.phase === "playing") {
			this.commandQueue.push({ kind: "hold" });
		}
	}

	/** Enqueues incoming 1v1 garbage lines (ready for Phase 3 multiplayer & unit testing). */
	enqueueGarbage(lines: number, holeColumn?: number): void {
		if (lines <= 0 || this.phase === "finished") {
			return;
		}
		const resolvedHole =
			typeof holeColumn === "number"
				? Math.max(0, Math.min(9, Math.trunc(holeColumn)))
				: this.garbageRng.nextInt(this.board.cols);
		this.garbageQueue.push({ lines, holeColumn: resolvedHole });
	}

	/** Advances the simulation by exactly one fixed 60 Hz tick (`16.6667ms`). */
	tick(): void {
		if (this.phase === "finished") {
			return;
		}

		if (this.phase === "countdown") {
			// Allow pre-charging DAS during countdown for competitive responsiveness
			if (this.activeHorizontalDir !== null) {
				this.dasElapsedMs = Math.min(
					this.handling.dasMs,
					this.dasElapsedMs + ENGINE_TICK_MS,
				);
			}
			this.remainingCountdownTicks--;
			if (this.remainingCountdownTicks <= 0) {
				this.phase = "playing";
				this.spawnNextPiece();
				if (this.preHoldRequested && (this.phase as MatchPhase) === "playing") {
					this.preHoldRequested = false;
					this.executeHold();
				}
			}
			return;
		}

		// Active play tick
		this.ticks++;

		// 1. Process discrete queued commands (rotations, hold, hard drop)
		this.processDiscreteCommands();
		if (this.phase !== "playing" || !this.active) {
			return;
		}

		// 2. Process horizontal tap + DAS / ARR auto-shift
		this.processHorizontalMovement();
		if (this.phase !== "playing" || !this.active) {
			return;
		}

		// 3. Process gravity & Soft Drop Factor (SDF)
		this.processGravityAndSoftDrop();
		if (this.phase !== "playing" || !this.active) {
			return;
		}

		// 4. Process Lock Delay when grounded (500ms, max 15 move/rotation resets)
		this.processLockDelay();
	}

	/** Produces a read-only snapshot of the current simulation frame for PixiJS and HUD telemetry. */
	getSnapshot(): EngineSnapshot {
		const elapsedMs = this.ticks * ENGINE_TICK_MS;
		let activeSnapshot: EngineSnapshot["activePiece"] = null;

		if (this.active) {
			const ghostY = this.board.computeGhostY(
				this.active.type,
				this.active.x,
				this.active.y,
				this.active.rotation,
			);
			const isGrounded = !this.board.canPlace(
				this.active.type,
				this.active.x,
				this.active.y + 1,
				this.active.rotation,
			);
			activeSnapshot = {
				type: this.active.type,
				x: this.active.x,
				y: this.active.y,
				ghostY,
				rotation: this.active.rotation,
				lockProgress: isGrounded
					? Math.min(1, this.active.lockTimerMs / LOCK_DELAY_MS)
					: 0,
				lockResetsUsed: this.active.lockResets,
			};
		}

		const countdownSeconds =
			this.phase === "countdown"
				? Math.max(
						1,
						Math.ceil((this.remainingCountdownTicks * ENGINE_TICK_MS) / 1000),
					)
				: 0;

		return {
			mode: this.mode,
			phase: this.phase,
			countdownSeconds,
			gameOverReason: this.gameOverReason,
			cells: this.board.toUint8Array(),
			activePiece: activeSnapshot,
			holdPiece: this.holdPiece,
			holdLocked: this.holdLocked,
			nextQueue: this.bag.peek(NEXT_QUEUE_SIZE),
			pendingGarbage: this.getTotalPendingGarbage(),
			stats: {
				ticks: this.ticks,
				elapsedMs,
				linesCleared: this.linesCleared,
				piecesLocked: this.piecesLocked,
				attacksSent: this.attacksSent,
				combo: Math.max(0, this.combo),
				backToBack: this.backToBack,
			},
			lastAction: this.lastAction,
		};
	}

	private activateHorizontalDirection(dir: HorizontalDir): void {
		this.activeHorizontalDir = dir;
		this.dasElapsedMs = 0;
		this.arrElapsedMs = 0;
		if (this.phase === "playing") {
			this.pendingTapShift = dir;
		}
	}

	private processDiscreteCommands(): void {
		if (this.commandQueue.length === 0) {
			return;
		}
		const queue = this.commandQueue;
		this.commandQueue = [];

		for (const cmd of queue) {
			if (this.phase !== "playing" || !this.active) {
				break;
			}
			if (cmd.kind === "hold") {
				this.executeHold();
			} else if (cmd.kind === "rotate") {
				this.executeRotation(cmd.direction);
			} else if (cmd.kind === "hardDrop") {
				this.executeHardDrop();
			}
		}
	}

	private processHorizontalMovement(): void {
		if (!this.active) {
			return;
		}

		let tappedThisTick = false;
		if (this.pendingTapShift !== null) {
			const dir = this.pendingTapShift;
			this.pendingTapShift = null;
			this.tryHorizontalStep(dir);
			tappedThisTick = true;
		}

		if (this.activeHorizontalDir === null) {
			return;
		}

		// Accumulate DAS after the initial tap tick (or continue if pre-charged)
		if (!tappedThisTick) {
			this.dasElapsedMs += ENGINE_TICK_MS;
		}

		if (this.dasElapsedMs < this.handling.dasMs) {
			return;
		}

		// DAS is charged: apply ARR
		if (this.handling.arrMs <= 0) {
			// ARR = 0ms -> instant slide all the way to the wall/stack
			while (this.tryHorizontalStep(this.activeHorizontalDir)) {
				// Keep shifting until blocked
			}
			return;
		}

		const dasOverflowMs = tappedThisTick
			? 0
			: Math.min(ENGINE_TICK_MS, this.dasElapsedMs - this.handling.dasMs);
		this.arrElapsedMs += dasOverflowMs;

		while (this.arrElapsedMs >= this.handling.arrMs) {
			this.arrElapsedMs -= this.handling.arrMs;
			if (!this.tryHorizontalStep(this.activeHorizontalDir)) {
				this.arrElapsedMs = 0;
				break;
			}
		}
	}

	private tryHorizontalStep(dir: HorizontalDir): boolean {
		if (!this.active) {
			return false;
		}

		const wasGrounded = this.isGrounded(this.active);
		const targetX = this.active.x + dir;

		if (
			!this.board.canPlace(
				this.active.type,
				targetX,
				this.active.y,
				this.active.rotation,
			)
		) {
			return false;
		}

		this.active.x = targetX;
		this.active.lastMoveWasRotation = false;
		this.active.lastKickIndex = -1;
		this.registerMoveOrRotateReset(wasGrounded);
		return true;
	}

	private executeRotation(direction: RotationDirection): void {
		if (!this.active) {
			return;
		}

		const wasGrounded = this.isGrounded(this.active);
		const attempt = tryRotatePiece(
			this.active.type,
			this.active.x,
			this.active.y,
			this.active.rotation,
			direction,
			(p, tx, ty, tr) => this.board.canPlace(p, tx, ty, tr),
		);

		if (!attempt.success) {
			return;
		}

		this.active.x = attempt.x;
		this.active.y = attempt.y;
		this.active.rotation = attempt.rotation;
		this.active.lastMoveWasRotation = true;
		this.active.lastKickIndex = attempt.kickIndex;

		const currentMaxMinoY = getMaxMinoY(
			this.active.type,
			this.active.x,
			this.active.y,
			this.active.rotation,
		);

		if (currentMaxMinoY > this.active.lowestMinoY) {
			this.active.lowestMinoY = currentMaxMinoY;
			this.active.lockTimerMs = 0;
			this.active.lockResets = 0;
		} else {
			this.registerMoveOrRotateReset(wasGrounded);
		}
	}

	private registerMoveOrRotateReset(wasGroundedBeforeMove: boolean): void {
		if (!this.active) {
			return;
		}
		const nowGrounded = this.isGrounded(this.active);
		if (
			(wasGroundedBeforeMove || nowGrounded) &&
			this.active.lockResets < MAX_LOCK_RESETS
		) {
			if (this.active.lockTimerMs > 0 || wasGroundedBeforeMove) {
				this.active.lockTimerMs = 0;
				this.active.lockResets++;
			}
		}
	}

	private processGravityAndSoftDrop(): void {
		if (!this.active) {
			return;
		}

		const infiniteSoftDrop =
			this.softDropHeld && (this.handling.sdf === 0 || this.handling.sdf > 40);

		if (infiniteSoftDrop) {
			const ghostY = this.board.computeGhostY(
				this.active.type,
				this.active.x,
				this.active.y,
				this.active.rotation,
			);
			if (ghostY > this.active.y) {
				this.active.y = ghostY;
				this.active.lastMoveWasRotation = false;
				this.active.lastKickIndex = -1;
				this.onPieceDescended();
			}
			this.gravityAccumulatorMs = 0;
			return;
		}

		const effectiveStepMs = this.softDropHeld
			? this.gravityMs / Math.max(1, this.handling.sdf)
			: this.gravityMs;

		this.gravityAccumulatorMs += ENGINE_TICK_MS;

		while (this.gravityAccumulatorMs >= effectiveStepMs) {
			this.gravityAccumulatorMs -= effectiveStepMs;
			if (
				this.board.canPlace(
					this.active.type,
					this.active.x,
					this.active.y + 1,
					this.active.rotation,
				)
			) {
				this.active.y += 1;
				this.active.lastMoveWasRotation = false;
				this.active.lastKickIndex = -1;
				this.onPieceDescended();
			} else {
				this.gravityAccumulatorMs = 0;
				break;
			}
		}
	}

	private onPieceDescended(): void {
		if (!this.active) {
			return;
		}
		const currentMaxMinoY = getMaxMinoY(
			this.active.type,
			this.active.x,
			this.active.y,
			this.active.rotation,
		);
		if (currentMaxMinoY > this.active.lowestMinoY) {
			this.active.lowestMinoY = currentMaxMinoY;
			this.active.lockTimerMs = 0;
			this.active.lockResets = 0;
		}
	}

	private processLockDelay(): void {
		if (!this.active) {
			return;
		}

		if (!this.isGrounded(this.active)) {
			// Airborne: keep lockResets counter intact so stalling by kicking up/down still hits the 15-reset cap
			return;
		}

		if (this.active.lockResets >= MAX_LOCK_RESETS) {
			this.lockActivePiece();
			return;
		}

		this.active.lockTimerMs += ENGINE_TICK_MS;
		if (this.active.lockTimerMs >= LOCK_DELAY_MS) {
			this.lockActivePiece();
		}
	}

	private executeHardDrop(): void {
		if (!this.active) {
			return;
		}
		const ghostY = this.board.computeGhostY(
			this.active.type,
			this.active.x,
			this.active.y,
			this.active.rotation,
		);
		if (ghostY > this.active.y) {
			this.active.y = ghostY;
			this.active.lastMoveWasRotation = false;
			this.active.lastKickIndex = -1;
		}
		this.lockActivePiece();
	}

	private executeHold(): void {
		if (!this.active || this.holdLocked) {
			return;
		}

		const currentType = this.active.type;
		const previousHold = this.holdPiece;
		this.holdPiece = currentType;
		this.holdLocked = true;

		if (previousHold === null) {
			this.spawnNextPiece(true);
		} else {
			this.spawnSpecificPiece(previousHold, true);
		}
	}

	private lockActivePiece(): void {
		if (!this.active) {
			return;
		}

		const piece = this.active;
		this.active = null;

		// Evaluate T-Spin BEFORE writing the T piece into the board cells
		const spin = detectTSpin(
			piece.type,
			piece.x,
			piece.y,
			piece.rotation,
			piece.lastMoveWasRotation,
			piece.lastKickIndex,
			(bx, by) => this.board.isCellBlocked(bx, by),
		);

		const { lockedOut } = this.board.lockPiece(
			piece.type,
			piece.x,
			piece.y,
			piece.rotation,
		);
		this.piecesLocked++;
		this.holdLocked = false;

		this.emit("pieceLocked", { piece: piece.type });

		if (lockedOut) {
			this.finishMatch("topOut");
			return;
		}

		const clearResult = this.board.clearFullLines();

		if (clearResult.count > 0) {
			this.combo += 1;
			this.linesCleared += clearResult.count;

			const attackResult = calculateAttack({
				linesCleared: clearResult.count,
				spin,
				previousBackToBack: this.backToBack,
				combo: this.combo,
			});
			this.backToBack = attackResult.nextBackToBack;

			// Cancel pending incoming garbage first, send overflow to opponent (SPEC.md Section 3)
			const { canceledLines, outgoingLines } = this.resolveOutgoingAttack(
				attackResult.attackLines,
			);
			this.attacksSent += outgoingLines;

			this.actionSequenceId++;
			this.lastAction = {
				id: this.actionSequenceId,
				label: attackResult.label,
				backToBack: attackResult.backToBackBonusApplied,
				combo: this.combo,
				attackLines: attackResult.attackLines,
				clearedRows: clearResult.clearedRows,
			};

			this.emit("lineClear", {
				linesCleared: clearResult.count,
				spin,
				backToBack: attackResult.backToBackBonusApplied,
				combo: this.combo,
				attackLines: attackResult.attackLines,
				clearedRows: clearResult.clearedRows,
				label: attackResult.label,
			});

			if (outgoingLines > 0 || canceledLines > 0) {
				this.emit("garbageSent", {
					lines: outgoingLines,
					canceledLines,
				});
			}

			if (this.mode === "sprint" && this.linesCleared >= SPRINT_TARGET_LINES) {
				this.finishMatch("sprintComplete");
				return;
			}
		} else {
			this.combo = -1;

			if (spin !== "none") {
				this.actionSequenceId++;
				this.lastAction = {
					id: this.actionSequenceId,
					label: spin === "tspin" ? "T-SPIN" : "T-SPIN MINI",
					backToBack: false,
					combo: 0,
					attackLines: 0,
					clearedRows: [],
				};
			}

			// Pending garbage only rises when locking a piece WITHOUT clearing any line (SPEC.md Section 3)
			if (this.garbageQueue.length > 0) {
				const toppedOutByGarbage = this.applyPendingGarbage();
				if (toppedOutByGarbage) {
					this.finishMatch("topOut");
					return;
				}
			}
		}

		this.spawnNextPiece();
	}

	private resolveOutgoingAttack(attackLines: number): {
		canceledLines: number;
		outgoingLines: number;
	} {
		if (attackLines <= 0) {
			return { canceledLines: 0, outgoingLines: 0 };
		}

		let remaining = attackLines;
		let canceled = 0;

		while (remaining > 0 && this.garbageQueue.length > 0) {
			const head = this.garbageQueue[0];
			if (head.lines <= remaining) {
				canceled += head.lines;
				remaining -= head.lines;
				this.garbageQueue.shift();
			} else {
				head.lines -= remaining;
				canceled += remaining;
				remaining = 0;
			}
		}

		return {
			canceledLines: canceled,
			outgoingLines: remaining,
		};
	}

	private applyPendingGarbage(): boolean {
		const batches = this.garbageQueue;
		this.garbageQueue = [];

		for (const batch of batches) {
			const { toppedOut } = this.board.insertGarbageLines(
				batch.lines,
				batch.holeColumn,
			);
			if (toppedOut) {
				return true;
			}
		}
		return false;
	}

	private getTotalPendingGarbage(): number {
		let total = 0;
		for (const batch of this.garbageQueue) {
			total += batch.lines;
		}
		return total;
	}

	private spawnNextPiece(keepHoldLock = false): void {
		const nextType = this.bag.next();
		this.spawnSpecificPiece(nextType, keepHoldLock);
	}

	private spawnSpecificPiece(type: PieceType, keepHoldLock = false): void {
		const def = PIECE_DEFINITIONS[type];
		if (!keepHoldLock) {
			this.holdLocked = false;
		}

		if (!this.board.canPlace(type, def.spawnX, def.spawnY, 0)) {
			this.finishMatch("topOut");
			return;
		}

		this.active = {
			type,
			x: def.spawnX,
			y: def.spawnY,
			rotation: 0,
			lowestMinoY: getMaxMinoY(type, def.spawnX, def.spawnY, 0),
			lockTimerMs: 0,
			lockResets: 0,
			lastMoveWasRotation: false,
			lastKickIndex: -1,
		};
		this.gravityAccumulatorMs = 0;

		// Preserve charged DAS across piece spawns (competitive IRS/IHS/DAS preservation)
		if (
			this.activeHorizontalDir !== null &&
			this.dasElapsedMs >= this.handling.dasMs &&
			this.handling.arrMs <= 0
		) {
			while (this.tryHorizontalStep(this.activeHorizontalDir)) {
				// Instant wall charge on spawn when ARR = 0ms
			}
		}
	}

	private isGrounded(piece: ActivePieceState): boolean {
		return !this.board.canPlace(
			piece.type,
			piece.x,
			piece.y + 1,
			piece.rotation,
		);
	}

	private finishMatch(reason: GameOverReason): void {
		this.phase = "finished";
		this.gameOverReason = reason;
		this.active = null;

		const elapsedMs = this.ticks * ENGINE_TICK_MS;
		this.emit("gameOver", {
			reason,
			elapsedMs,
			linesCleared: this.linesCleared,
			piecesLocked: this.piecesLocked,
		});
	}

	private emit<K extends keyof EngineEventMap>(
		event: K,
		payload: EngineEventMap[K],
	): void {
		for (const listener of this.listeners[event]) {
			listener(payload);
		}
	}
}
