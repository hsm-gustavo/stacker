import { Application, Container, Graphics, Text, TextStyle } from "pixi.js";
import {
	CELL_COLORS_HEX,
	CELL_EMPTY,
	type CellValue,
	getPieceCells,
	getPieceOffsets,
	PIECE_TO_CELL,
} from "#/engine/pieces";
import {
	BOARD_COLS,
	BUFFER_ROWS,
	type EngineSnapshot,
	NEXT_QUEUE_SIZE,
	type PieceType,
	VISIBLE_ROWS,
} from "#/engine/types";

const CELL_SIZE = 28;
const PEEK_BUFFER_ROWS = 2; // Show 2 spawn rows above the 20 visible rows
const PLAYFIELD_WIDTH = BOARD_COLS * CELL_SIZE; // 280
const PLAYFIELD_HEIGHT = VISIBLE_ROWS * CELL_SIZE; // 560
const PEEK_HEIGHT = PEEK_BUFFER_ROWS * CELL_SIZE; // 56

const SIDE_PANEL_WIDTH = 112;
const GARBAGE_BAR_WIDTH = 10;
const PANEL_GAP = 14;
const STAGE_PADDING_X = 16;
const STAGE_PADDING_TOP = 16;
const STAGE_PADDING_BOTTOM = 20;

export const STAGE_LOGICAL_WIDTH =
	STAGE_PADDING_X * 2 +
	SIDE_PANEL_WIDTH +
	PANEL_GAP +
	GARBAGE_BAR_WIDTH +
	6 +
	PLAYFIELD_WIDTH +
	PANEL_GAP +
	SIDE_PANEL_WIDTH;

export const STAGE_LOGICAL_HEIGHT =
	STAGE_PADDING_TOP + PEEK_HEIGHT + PLAYFIELD_HEIGHT + STAGE_PADDING_BOTTOM;

const LABEL_TEXT_STYLE = new TextStyle({
	fontFamily:
		'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace',
	fontSize: 11,
	fontWeight: "700",
	letterSpacing: 1.2,
	fill: 0xa1a1ac,
});

const ACTION_TITLE_STYLE = new TextStyle({
	fontFamily:
		'ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
	fontSize: 13,
	fontWeight: "800",
	letterSpacing: 0.6,
	fill: 0xf59e0b,
});

const ACTION_SUB_STYLE = new TextStyle({
	fontFamily:
		'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace',
	fontSize: 11,
	fontWeight: "600",
	fill: 0xf4f4f6,
});

const COUNTDOWN_STYLE = new TextStyle({
	fontFamily:
		'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace',
	fontSize: 54,
	fontWeight: "800",
	fill: 0xf4f4f6,
});

interface FlashEffect {
	actionId: number;
	rows: readonly number[];
	startedAtMs: number;
}

/**
 * Reusable PixiJS BoardView component.
 * Draws HOLD queue, incoming Garbage meter, 10x20 visible matrix (+ 2 spawn rows),
 * Ghost Piece, Active Piece, 5-piece NEXT queue, line-clear flashes, and countdown overlay
 * 100% inside WebGL (`<canvas>`), designed so Phase 3 can instantiate two BoardViews side by side.
 */
export class BoardView {
	readonly container = new Container();

	private readonly staticLayer = new Graphics();
	private readonly dynamicBoardLayer = new Graphics();
	private readonly dynamicQueueLayer = new Graphics();
	private readonly fxLayer = new Graphics();

	private readonly holdLabel: Text;
	private readonly nextLabel: Text;
	private readonly actionTitleText: Text;
	private readonly actionSubText: Text;
	private readonly countdownText: Text;

	private readonly holdX: number;
	private readonly holdBoxY: number;
	private readonly garbageBarX: number;
	private readonly boardX: number;
	private readonly boardTopVisibleY: number;
	private readonly nextX: number;
	private readonly nextBoxY: number;

	private lastActionId = 0;
	private actionBannerUntilMs = 0;
	private activeFlash: FlashEffect | null = null;

	constructor() {
		this.holdX = STAGE_PADDING_X;
		this.holdBoxY = STAGE_PADDING_TOP + PEEK_HEIGHT + 22;
		this.garbageBarX = this.holdX + SIDE_PANEL_WIDTH + PANEL_GAP;
		this.boardX = this.garbageBarX + GARBAGE_BAR_WIDTH + 6;
		this.boardTopVisibleY = STAGE_PADDING_TOP + PEEK_HEIGHT;
		this.nextX = this.boardX + PLAYFIELD_WIDTH + PANEL_GAP;
		this.nextBoxY = STAGE_PADDING_TOP + PEEK_HEIGHT + 22;

		this.drawStaticChrome();

		this.holdLabel = new Text({ text: "HOLD", style: LABEL_TEXT_STYLE });
		this.holdLabel.position.set(
			this.holdX + 4,
			STAGE_PADDING_TOP + PEEK_HEIGHT,
		);

		this.nextLabel = new Text({ text: "NEXT", style: LABEL_TEXT_STYLE });
		this.nextLabel.position.set(
			this.nextX + 4,
			STAGE_PADDING_TOP + PEEK_HEIGHT,
		);

		this.actionTitleText = new Text({ text: "", style: ACTION_TITLE_STYLE });
		this.actionTitleText.position.set(this.holdX + 2, this.holdBoxY + 106);
		this.actionTitleText.visible = false;

		this.actionSubText = new Text({ text: "", style: ACTION_SUB_STYLE });
		this.actionSubText.position.set(this.holdX + 2, this.holdBoxY + 126);
		this.actionSubText.visible = false;

		this.countdownText = new Text({ text: "", style: COUNTDOWN_STYLE });
		this.countdownText.anchor.set(0.5);
		this.countdownText.position.set(
			this.boardX + PLAYFIELD_WIDTH / 2,
			this.boardTopVisibleY + PLAYFIELD_HEIGHT * 0.42,
		);
		this.countdownText.visible = false;

		this.container.addChild(
			this.staticLayer,
			this.dynamicBoardLayer,
			this.dynamicQueueLayer,
			this.fxLayer,
			this.holdLabel,
			this.nextLabel,
			this.actionTitleText,
			this.actionSubText,
			this.countdownText,
		);
	}

	render(snapshot: EngineSnapshot, nowMs: number): void {
		this.dynamicBoardLayer.clear();
		this.dynamicQueueLayer.clear();
		this.fxLayer.clear();

		// 1. Locked board cells (rows 18..39: 2 peek rows + 20 visible rows)
		const startRow = BUFFER_ROWS - PEEK_BUFFER_ROWS;
		for (let row = startRow; row < BUFFER_ROWS + VISIBLE_ROWS; row++) {
			const pixelY = this.rowToPixelY(row);
			const isBufferRow = row < BUFFER_ROWS;
			for (let col = 0; col < BOARD_COLS; col++) {
				const cell = snapshot.cells[row * BOARD_COLS + col] as CellValue;
				if (cell === CELL_EMPTY) {
					continue;
				}
				const color = CELL_COLORS_HEX[cell];
				this.drawMino(
					this.dynamicBoardLayer,
					this.boardX + col * CELL_SIZE,
					pixelY,
					CELL_SIZE,
					color,
					isBufferRow ? 0.65 : 1,
				);
			}
		}

		// 2. Ghost Piece + Active Piece
		if (snapshot.activePiece) {
			const active = snapshot.activePiece;
			const pieceColor = CELL_COLORS_HEX[PIECE_TO_CELL[active.type]];

			// Ghost Piece outline & translucent fill
			if (active.ghostY !== active.y) {
				const ghostCells = getPieceCells(
					active.type,
					active.x,
					active.ghostY,
					active.rotation,
				);
				for (const coord of ghostCells) {
					if (coord.y < startRow) continue;
					this.drawGhostMino(
						this.dynamicBoardLayer,
						this.boardX + coord.x * CELL_SIZE,
						this.rowToPixelY(coord.y),
						CELL_SIZE,
						pieceColor,
					);
				}
			}

			// Active Piece ( subtly darkens as 500ms lock delay approaches 1.0 )
			const activeAlpha = 1 - active.lockProgress * 0.32;
			const activeCells = getPieceCells(
				active.type,
				active.x,
				active.y,
				active.rotation,
			);
			for (const coord of activeCells) {
				if (coord.y < startRow) continue;
				this.drawMino(
					this.dynamicBoardLayer,
					this.boardX + coord.x * CELL_SIZE,
					this.rowToPixelY(coord.y),
					CELL_SIZE,
					pieceColor,
					activeAlpha,
				);
			}
		}

		// 3. Pending Garbage lateral gauge
		if (snapshot.pendingGarbage > 0) {
			const cappedLines = Math.min(VISIBLE_ROWS, snapshot.pendingGarbage);
			const barHeight = cappedLines * CELL_SIZE;
			const barTop = this.boardTopVisibleY + PLAYFIELD_HEIGHT - barHeight;
			this.dynamicBoardLayer
				.roundRect(
					this.garbageBarX + 1,
					barTop + 1,
					GARBAGE_BAR_WIDTH - 2,
					barHeight - 2,
					3,
				)
				.fill({ color: 0xf87171, alpha: 0.92 });
		}

		// 4. HOLD piece preview inside canvas
		if (snapshot.holdPiece) {
			const holdColor = snapshot.holdLocked
				? 0x52525b
				: CELL_COLORS_HEX[PIECE_TO_CELL[snapshot.holdPiece]];
			this.drawPreviewPiece(
				this.dynamicQueueLayer,
				snapshot.holdPiece,
				this.holdX,
				this.holdBoxY,
				SIDE_PANEL_WIDTH,
				84,
				20,
				holdColor,
				snapshot.holdLocked ? 0.55 : 1,
			);
		}

		// 5. NEXT Queue (5 pieces) inside canvas
		const slotHeight = 76;
		for (
			let i = 0;
			i < Math.min(NEXT_QUEUE_SIZE, snapshot.nextQueue.length);
			i++
		) {
			const nextType = snapshot.nextQueue[i];
			const color = CELL_COLORS_HEX[PIECE_TO_CELL[nextType]];
			const miniCell = i === 0 ? 20 : 17;
			this.drawPreviewPiece(
				this.dynamicQueueLayer,
				nextType,
				this.nextX,
				this.nextBoxY + 6 + i * slotHeight,
				SIDE_PANEL_WIDTH,
				slotHeight,
				miniCell,
				color,
				i === 0 ? 1 : 0.88,
			);
		}

		// 6. Trigger line-clear flash & action callout when a new action arrives
		if (snapshot.lastAction && snapshot.lastAction.id !== this.lastActionId) {
			this.lastActionId = snapshot.lastAction.id;
			this.actionBannerUntilMs = nowMs + 1400;
			if (snapshot.lastAction.clearedRows.length > 0) {
				this.activeFlash = {
					actionId: snapshot.lastAction.id,
					rows: snapshot.lastAction.clearedRows,
					startedAtMs: nowMs,
				};
			}

			this.actionTitleText.text = snapshot.lastAction.label;
			const subParts: string[] = [];
			if (snapshot.lastAction.backToBack) subParts.push("B2B");
			if (snapshot.lastAction.combo >= 1) {
				subParts.push(`${snapshot.lastAction.combo} COMBO`);
			}
			this.actionSubText.text = subParts.join(" · ");
		} else if (!snapshot.lastAction && this.lastActionId !== 0) {
			// Match reset
			this.lastActionId = 0;
			this.actionBannerUntilMs = 0;
			this.activeFlash = null;
		}

		// Render short 160ms row flash on cleared lines
		if (this.activeFlash) {
			const elapsed = nowMs - this.activeFlash.startedAtMs;
			if (elapsed < 160) {
				const flashAlpha = (1 - elapsed / 160) * 0.42;
				for (const clearedRow of this.activeFlash.rows) {
					if (clearedRow < BUFFER_ROWS) continue;
					this.fxLayer
						.rect(
							this.boardX,
							this.rowToPixelY(clearedRow),
							PLAYFIELD_WIDTH,
							CELL_SIZE,
						)
						.fill({ color: 0xf4f4f6, alpha: flashAlpha });
				}
			} else {
				this.activeFlash = null;
			}
		}

		// Render fading action callout text
		if (
			nowMs < this.actionBannerUntilMs &&
			this.actionTitleText.text.length > 0
		) {
			const remaining = this.actionBannerUntilMs - nowMs;
			const alpha = Math.min(1, remaining / 320);
			this.actionTitleText.visible = true;
			this.actionTitleText.alpha = alpha;
			this.actionSubText.visible = this.actionSubText.text.length > 0;
			this.actionSubText.alpha = alpha;
		} else {
			this.actionTitleText.visible = false;
			this.actionSubText.visible = false;
		}

		// 7. Countdown overlay inside playfield
		if (snapshot.phase === "countdown") {
			this.fxLayer
				.rect(
					this.boardX,
					this.boardTopVisibleY,
					PLAYFIELD_WIDTH,
					PLAYFIELD_HEIGHT,
				)
				.fill({ color: 0x060608, alpha: 0.62 });
			this.countdownText.text = String(snapshot.countdownSeconds);
			this.countdownText.visible = true;
		} else {
			this.countdownText.visible = false;
		}
	}

	private drawStaticChrome(): void {
		const g = this.staticLayer;
		g.clear();

		// Playfield background (20 visible rows — pure neutral obsidian so piece colors pop cleanly)
		g.roundRect(
			this.boardX,
			this.boardTopVisibleY,
			PLAYFIELD_WIDTH,
			PLAYFIELD_HEIGHT,
			4,
		).fill({
			color: 0x060608,
		});

		// Subtle 10x20 internal grid lines
		for (let col = 1; col < BOARD_COLS; col++) {
			const x = this.boardX + col * CELL_SIZE;
			g.moveTo(x, this.boardTopVisibleY)
				.lineTo(x, this.boardTopVisibleY + PLAYFIELD_HEIGHT)
				.stroke({ width: 1, color: 0x15151a });
		}
		for (let row = 1; row < VISIBLE_ROWS; row++) {
			const y = this.boardTopVisibleY + row * CELL_SIZE;
			g.moveTo(this.boardX, y)
				.lineTo(this.boardX + PLAYFIELD_WIDTH, y)
				.stroke({ width: 1, color: 0x15151a });
		}

		// Crisp outer frame around visible 10x20 matrix
		g.roundRect(
			this.boardX,
			this.boardTopVisibleY,
			PLAYFIELD_WIDTH,
			PLAYFIELD_HEIGHT,
			4,
		).stroke({
			width: 2,
			color: 0x2f2f38,
		});

		// Lateral garbage meter trough
		g.roundRect(
			this.garbageBarX,
			this.boardTopVisibleY,
			GARBAGE_BAR_WIDTH,
			PLAYFIELD_HEIGHT,
			4,
		)
			.fill({ color: 0x060608 })
			.stroke({ width: 1, color: 0x232329 });

		// HOLD container box
		g.roundRect(this.holdX, this.holdBoxY, SIDE_PANEL_WIDTH, 84, 6)
			.fill({ color: 0x0c0c10 })
			.stroke({ width: 1, color: 0x232329 });

		// NEXT container box (holds 5 pieces)
		const nextBoxHeight = NEXT_QUEUE_SIZE * 76 + 12;
		g.roundRect(this.nextX, this.nextBoxY, SIDE_PANEL_WIDTH, nextBoxHeight, 6)
			.fill({ color: 0x0c0c10 })
			.stroke({ width: 1, color: 0x232329 });
	}

	private rowToPixelY(boardRow: number): number {
		return this.boardTopVisibleY + (boardRow - BUFFER_ROWS) * CELL_SIZE;
	}

	private drawMino(
		g: Graphics,
		x: number,
		y: number,
		size: number,
		color: number,
		alpha = 1,
	): void {
		const inset = 1;
		const inner = size - inset * 2;
		g.roundRect(x + inset, y + inset, inner, inner, 3).fill({
			color,
			alpha,
		});
		// Top-left crisp specular highlight for block legibility at high speed
		g.rect(x + inset + 2, y + inset + 2, inner - 4, 3).fill({
			color: 0xffffff,
			alpha: 0.22 * alpha,
		});
	}

	private drawGhostMino(
		g: Graphics,
		x: number,
		y: number,
		size: number,
		color: number,
	): void {
		const inset = 2;
		const inner = size - inset * 2;
		g.roundRect(x + inset, y + inset, inner, inner, 3)
			.fill({ color, alpha: 0.14 })
			.stroke({ width: 1.5, color, alpha: 0.62 });
	}

	private drawPreviewPiece(
		g: Graphics,
		piece: PieceType,
		boxX: number,
		boxY: number,
		boxWidth: number,
		boxHeight: number,
		cellSize: number,
		color: number,
		alpha: number,
	): void {
		const offsets = getPieceOffsets(piece, 0);
		let minX = Number.POSITIVE_INFINITY;
		let maxX = Number.NEGATIVE_INFINITY;
		let minY = Number.POSITIVE_INFINITY;
		let maxY = Number.NEGATIVE_INFINITY;

		for (const [dx, dy] of offsets) {
			if (dx < minX) minX = dx;
			if (dx > maxX) maxX = dx;
			if (dy < minY) minY = dy;
			if (dy > maxY) maxY = dy;
		}

		const piecePixelW = (maxX - minX + 1) * cellSize;
		const piecePixelH = (maxY - minY + 1) * cellSize;
		const originX = boxX + (boxWidth - piecePixelW) / 2;
		const originY = boxY + (boxHeight - piecePixelH) / 2;

		for (const [dx, dy] of offsets) {
			this.drawMino(
				g,
				originX + (dx - minX) * cellSize,
				originY + (dy - minY) * cellSize,
				cellSize,
				color,
				alpha,
			);
		}
	}
}

/**
 * Dedicated PixiJS v8 lifecycle controller for `/play` (and reusable in `/room/$roomId`).
 * Handles StrictMode-safe async `app.init(...)` and enforces `app.destroy(true, { children: true })`
 * on unmount to prevent WebGL context leaks (SPEC.md Section 6).
 */
export class StackerPixiStage {
	private app: Application | null = null;
	private boardView: BoardView | null = null;
	private disposed = false;
	private ready = false;

	async mount(hostElement: HTMLElement): Promise<void> {
		if (this.disposed) {
			return;
		}

		const app = new Application();
		this.app = app;

		await app.init({
			width: STAGE_LOGICAL_WIDTH,
			height: STAGE_LOGICAL_HEIGHT,
			backgroundAlpha: 0,
			antialias: true,
			autoDensity: true,
			resolution: Math.min(window.devicePixelRatio || 1, 2),
		});

		// If React unmounted while async WebGL initialization was in flight, immediately release WebGL context!
		if (this.disposed) {
			app.destroy(true, { children: true });
			this.app = null;
			return;
		}

		app.canvas.style.width = "100%";
		app.canvas.style.height = "auto";
		app.canvas.style.maxWidth = `${STAGE_LOGICAL_WIDTH}px`;
		app.canvas.style.display = "block";

		hostElement.replaceChildren(app.canvas);

		const view = new BoardView();
		this.boardView = view;
		app.stage.addChild(view.container);
		this.ready = true;
	}

	render(snapshot: EngineSnapshot): void {
		if (!this.ready || this.disposed || !this.boardView || !this.app) {
			return;
		}
		this.boardView.render(snapshot, performance.now());
		this.app.render();
	}

	destroy(): void {
		if (this.disposed) {
			return;
		}
		this.disposed = true;

		if (this.ready && this.app) {
			this.ready = false;
			this.app.destroy(true, { children: true });
			this.app = null;
			this.boardView = null;
		}
	}
}
