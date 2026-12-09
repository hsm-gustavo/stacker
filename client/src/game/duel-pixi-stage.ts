import { Application, Graphics, Text, TextStyle } from "pixi.js";
import type { EngineSnapshot } from "#/engine/types";
import {
	BoardView,
	STAGE_LOGICAL_HEIGHT,
	STAGE_LOGICAL_WIDTH,
} from "#/game/pixi-stage";

const HEADER_BAND_HEIGHT = 44;
const ARENA_CENTER_GAP = 36;

export const DUEL_STAGE_LOGICAL_WIDTH =
	STAGE_LOGICAL_WIDTH * 2 + ARENA_CENTER_GAP;
export const DUEL_STAGE_LOGICAL_HEIGHT =
	STAGE_LOGICAL_HEIGHT + HEADER_BAND_HEIGHT;

const LOCAL_NAME_STYLE = new TextStyle({
	fontFamily:
		'ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
	fontSize: 15,
	fontWeight: "700",
	fill: 0xf4f4f6,
});

const OPPONENT_NAME_STYLE = new TextStyle({
	fontFamily:
		'ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
	fontSize: 15,
	fontWeight: "700",
	fill: 0xd4d4dc,
});

const TELEMETRY_STYLE = new TextStyle({
	fontFamily:
		'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace',
	fontSize: 12,
	fontWeight: "600",
	fill: 0xa1a1ac,
});

const VS_DIVIDER_STYLE = new TextStyle({
	fontFamily:
		'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace',
	fontSize: 12,
	fontWeight: "700",
	letterSpacing: 1.4,
	fill: 0x8b8b97,
});

export interface DuelStagePlayerLabels {
	readonly localName: string;
	readonly opponentName: string;
}

/**
 * Dual-board PixiJS v8 WebGL stage for 1v1 matches in `/room/$roomId`.
 * Renders two full `BoardView` instances side by side inside a single `<canvas>`
 * (Local Player on the left, Opponent on the right) and enforces
 * `app.destroy(true, { children: true })` on unmount (SPEC.md Section 6).
 */
export class DuelPixiStage {
	private app: Application | null = null;
	private localBoardView: BoardView | null = null;
	private opponentBoardView: BoardView | null = null;

	private localNameText: Text | null = null;
	private localMetaText: Text | null = null;
	private opponentNameText: Text | null = null;
	private opponentMetaText: Text | null = null;

	private labels: DuelStagePlayerLabels = {
		localName: "Você",
		opponentName: "Oponente",
	};

	private disposed = false;
	private ready = false;

	async mount(
		hostElement: HTMLElement,
		initialLabels?: DuelStagePlayerLabels,
	): Promise<void> {
		if (this.disposed) {
			return;
		}
		if (initialLabels) {
			this.labels = initialLabels;
		}

		const app = new Application();
		this.app = app;

		await app.init({
			width: DUEL_STAGE_LOGICAL_WIDTH,
			height: DUEL_STAGE_LOGICAL_HEIGHT,
			backgroundAlpha: 0,
			antialias: true,
			autoDensity: true,
			resolution: Math.min(window.devicePixelRatio || 1, 2),
		});

		// Release WebGL context immediately if React unmounted during async init
		if (this.disposed) {
			app.destroy(true, { children: true });
			this.app = null;
			return;
		}

		app.canvas.style.width = "100%";
		app.canvas.style.height = "auto";
		app.canvas.style.maxWidth = `${DUEL_STAGE_LOGICAL_WIDTH}px`;
		app.canvas.style.display = "block";

		hostElement.replaceChildren(app.canvas);

		const leftX = 0;
		const rightX = STAGE_LOGICAL_WIDTH + ARENA_CENTER_GAP;
		const centerDividerX = STAGE_LOGICAL_WIDTH + ARENA_CENTER_GAP / 2;

		const chrome = new Graphics();
		// Subtle center divider line separating both arenas
		chrome
			.moveTo(centerDividerX, HEADER_BAND_HEIGHT + 16)
			.lineTo(centerDividerX, DUEL_STAGE_LOGICAL_HEIGHT - 20)
			.stroke({ width: 1, color: 0x232329 });

		// Header accent underline under local board vs neutral underline under opponent board
		chrome
			.moveTo(leftX + 16, HEADER_BAND_HEIGHT - 4)
			.lineTo(leftX + STAGE_LOGICAL_WIDTH - 16, HEADER_BAND_HEIGHT - 4)
			.stroke({ width: 1.5, color: 0xf59e0b, alpha: 0.55 });
		chrome
			.moveTo(rightX + 16, HEADER_BAND_HEIGHT - 4)
			.lineTo(rightX + STAGE_LOGICAL_WIDTH - 16, HEADER_BAND_HEIGHT - 4)
			.stroke({ width: 1.5, color: 0x363640, alpha: 0.75 });

		const vsText = new Text({ text: "VS", style: VS_DIVIDER_STYLE });
		vsText.anchor.set(0.5);
		vsText.position.set(centerDividerX, HEADER_BAND_HEIGHT / 2 - 2);

		const localNameText = new Text({
			text: this.labels.localName,
			style: LOCAL_NAME_STYLE,
		});
		localNameText.position.set(leftX + 18, 12);
		this.localNameText = localNameText;

		const localMetaText = new Text({
			text: "ATK 0 · 0L · 0.00 PPS",
			style: TELEMETRY_STYLE,
		});
		localMetaText.anchor.set(1, 0);
		localMetaText.position.set(leftX + STAGE_LOGICAL_WIDTH - 18, 14);
		this.localMetaText = localMetaText;

		const opponentNameText = new Text({
			text: this.labels.opponentName,
			style: OPPONENT_NAME_STYLE,
		});
		opponentNameText.position.set(rightX + 18, 12);
		this.opponentNameText = opponentNameText;

		const opponentMetaText = new Text({
			text: "ATK 0 · 0L · 0.00 PPS",
			style: TELEMETRY_STYLE,
		});
		opponentMetaText.anchor.set(1, 0);
		opponentMetaText.position.set(rightX + STAGE_LOGICAL_WIDTH - 18, 14);
		this.opponentMetaText = opponentMetaText;

		const localBoard = new BoardView();
		localBoard.container.position.set(leftX, HEADER_BAND_HEIGHT);
		this.localBoardView = localBoard;

		const opponentBoard = new BoardView();
		opponentBoard.container.position.set(rightX, HEADER_BAND_HEIGHT);
		this.opponentBoardView = opponentBoard;

		app.stage.addChild(
			chrome,
			vsText,
			localNameText,
			localMetaText,
			opponentNameText,
			opponentMetaText,
			localBoard.container,
			opponentBoard.container,
		);

		this.ready = true;
	}

	setPlayerLabels(labels: DuelStagePlayerLabels): void {
		this.labels = labels;
		if (this.localNameText) {
			this.localNameText.text = labels.localName;
		}
		if (this.opponentNameText) {
			this.opponentNameText.text = labels.opponentName;
		}
	}

	render(
		localSnapshot: EngineSnapshot,
		opponentSnapshot: EngineSnapshot,
	): void {
		if (
			!this.ready ||
			this.disposed ||
			!this.app ||
			!this.localBoardView ||
			!this.opponentBoardView
		) {
			return;
		}

		const nowMs = performance.now();
		this.localBoardView.render(localSnapshot, nowMs);
		this.opponentBoardView.render(opponentSnapshot, nowMs);

		if (this.localMetaText) {
			this.localMetaText.text = formatCanvasTelemetry(localSnapshot);
		}
		if (this.opponentMetaText) {
			this.opponentMetaText.text = formatCanvasTelemetry(opponentSnapshot);
		}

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
			this.localBoardView = null;
			this.opponentBoardView = null;
			this.localNameText = null;
			this.localMetaText = null;
			this.opponentNameText = null;
			this.opponentMetaText = null;
		}
	}
}

function formatCanvasTelemetry(snapshot: EngineSnapshot): string {
	const elapsedSec = snapshot.stats.elapsedMs / 1000;
	const pps =
		elapsedSec > 0
			? (snapshot.stats.piecesLocked / elapsedSec).toFixed(2)
			: "0.00";
	return `ATK ${snapshot.stats.attacksSent} · ${snapshot.stats.linesCleared}L · ${pps} PPS`;
}
