import { createFileRoute, Link } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { GameEngine } from "#/engine/game-engine";
import {
	type GameOverReason,
	type MatchPhase,
	type SoloMode,
	SPRINT_TARGET_LINES,
} from "#/engine/types";
import { FixedTimestepLoop } from "#/game/game-loop";
import { KeyboardInputController } from "#/game/input-controller";
import {
	STAGE_LOGICAL_HEIGHT,
	STAGE_LOGICAL_WIDTH,
	StackerPixiStage,
} from "#/game/pixi-stage";
import {
	formatDurationMs,
	loadSprintPersonalBest,
	recordSprintResult,
	type SprintPersonalBest,
} from "#/lib/records";
import {
	createDefaultSettings,
	formatKeyCode,
	loadSettings,
	type PlayerSettings,
} from "#/lib/settings";

interface PlaySearch {
	mode: SoloMode;
}

interface HudTelemetry {
	phase: MatchPhase;
	gameOverReason: GameOverReason | null;
	elapsedMs: number;
	linesCleared: number;
	piecesLocked: number;
	pps: number;
}

const INITIAL_HUD: HudTelemetry = {
	phase: "countdown",
	gameOverReason: null,
	elapsedMs: 0,
	linesCleared: 0,
	piecesLocked: 0,
	pps: 0,
};

function createRandomSeed(): number {
	const buf = new Uint32Array(1);
	crypto.getRandomValues(buf);
	return buf[0] >>> 0;
}

export const Route = createFileRoute("/play")({
	validateSearch: (search: Record<string, unknown>): PlaySearch => {
		return {
			mode: search.mode === "zen" ? "zen" : "sprint",
		};
	},
	component: PlayRoute,
});

function PlayRoute() {
	const { mode } = Route.useSearch();
	const canvasHostRef = useRef<HTMLDivElement | null>(null);
	const engineRef = useRef<GameEngine | null>(null);
	const stageRef = useRef<StackerPixiStage | null>(null);

	const [settings, setSettings] = useState<PlayerSettings>(
		createDefaultSettings,
	);
	const [hud, setHud] = useState<HudTelemetry>(INITIAL_HUD);
	const [personalBest, setPersonalBest] = useState<SprintPersonalBest | null>(
		null,
	);
	const [isNewRecord, setIsNewRecord] = useState(false);

	const handleRestart = useCallback(() => {
		const engine = engineRef.current;
		if (!engine) {
			return;
		}
		const freshSettings = loadSettings();
		setSettings(freshSettings);
		engine.setHandling(freshSettings.handling);
		engine.reset(createRandomSeed(), mode);
		setIsNewRecord(false);
		setHud(INITIAL_HUD);
		stageRef.current?.render(engine.getSnapshot());
	}, [mode]);

	useEffect(() => {
		const hostEl = canvasHostRef.current;
		if (!hostEl) {
			return;
		}

		const loadedSettings = loadSettings();
		setSettings(loadedSettings);
		setPersonalBest(loadSprintPersonalBest());
		setIsNewRecord(false);
		setHud(INITIAL_HUD);

		const engine = new GameEngine({
			mode,
			seed: createRandomSeed(),
			handling: loadedSettings.handling,
		});
		engineRef.current = engine;

		const unsubscribeGameOver = engine.on("gameOver", (event) => {
			if (mode === "sprint" && event.reason === "sprintComplete") {
				const recorded = recordSprintResult(
					event.elapsedMs,
					event.piecesLocked,
				);
				setPersonalBest(recorded.pb);
				setIsNewRecord(recorded.isNewRecord);
			}
			const pps =
				event.elapsedMs > 0 ? event.piecesLocked / (event.elapsedMs / 1000) : 0;
			setHud({
				phase: "finished",
				gameOverReason: event.reason,
				elapsedMs: event.elapsedMs,
				linesCleared: event.linesCleared,
				piecesLocked: event.piecesLocked,
				pps,
			});
		});

		const pixiStage = new StackerPixiStage();
		stageRef.current = pixiStage;

		const restartMatch = () => {
			const latestSettings = loadSettings();
			setSettings(latestSettings);
			engine.setHandling(latestSettings.handling);
			inputController.setBindings(latestSettings.bindings);
			engine.reset(createRandomSeed(), mode);
			setIsNewRecord(false);
			setHud(INITIAL_HUD);
		};

		const inputController = new KeyboardInputController({
			engine,
			bindings: loadedSettings.bindings,
			onRestart: restartMatch,
		});
		inputController.attach();

		let lastHudUpdateMs = 0;

		const loop = new FixedTimestepLoop({
			onTick: () => {
				engine.tick();
			},
			onRender: () => {
				const snapshot = engine.getSnapshot();
				pixiStage.render(snapshot);

				const now = performance.now();
				// Throttle React DOM telemetry updates to ~30 Hz (or immediate on phase transitions)
				if (now - lastHudUpdateMs >= 33 || snapshot.phase === "finished") {
					lastHudUpdateMs = now;
					const elapsedSec = snapshot.stats.elapsedMs / 1000;
					const pps =
						elapsedSec > 0 ? snapshot.stats.piecesLocked / elapsedSec : 0;

					setHud((prev) => {
						if (
							prev.phase === snapshot.phase &&
							prev.linesCleared === snapshot.stats.linesCleared &&
							prev.piecesLocked === snapshot.stats.piecesLocked &&
							Math.abs(prev.elapsedMs - snapshot.stats.elapsedMs) < 16
						) {
							return prev;
						}
						return {
							phase: snapshot.phase,
							gameOverReason: snapshot.gameOverReason,
							elapsedMs: snapshot.stats.elapsedMs,
							linesCleared: snapshot.stats.linesCleared,
							piecesLocked: snapshot.stats.piecesLocked,
							pps,
						};
					});
				}
			},
		});

		void pixiStage.mount(hostEl).then(() => {
			pixiStage.render(engine.getSnapshot());
		});
		loop.start();

		return () => {
			loop.stop();
			inputController.detach();
			unsubscribeGameOver();
			pixiStage.destroy();
			engineRef.current = null;
			stageRef.current = null;
		};
	}, [mode]);

	return (
		<div className="mx-auto max-w-5xl px-6 py-6">
			<div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border-subtle)] pb-4">
				<div>
					<h1 className="text-2xl font-bold text-[var(--fg-primary)]">
						{mode === "sprint" ? "Solo — Sprint 40L" : "Solo — Zen / Endless"}
					</h1>
					<p className="mt-1 max-w-[60ch] text-sm text-[var(--fg-secondary)]">
						{mode === "sprint"
							? "Limpe 40 linhas no menor tempo possível."
							: "Sessão contínua para calibrar handling, spins e empilhamento."}
					</p>
				</div>

				<div className="flex flex-wrap items-center gap-2.5">
					<Link
						to="/play"
						search={{ mode: "sprint" }}
						className={
							mode === "sprint"
								? "rounded-lg bg-[var(--accent)] px-3.5 py-2 text-sm font-semibold text-[var(--accent-ink)] no-underline"
								: "rounded-lg border border-[var(--border-strong)] bg-[var(--bg-panel)] px-3.5 py-2 text-sm font-medium text-[var(--fg-secondary)] hover:text-[var(--fg-primary)] no-underline transition-colors"
						}
					>
						Sprint 40L
					</Link>
					<Link
						to="/play"
						search={{ mode: "zen" }}
						className={
							mode === "zen"
								? "rounded-lg bg-[var(--accent)] px-3.5 py-2 text-sm font-semibold text-[var(--accent-ink)] no-underline"
								: "rounded-lg border border-[var(--border-strong)] bg-[var(--bg-panel)] px-3.5 py-2 text-sm font-medium text-[var(--fg-secondary)] hover:text-[var(--fg-primary)] no-underline transition-colors"
						}
					>
						Zen
					</Link>
					<button
						type="button"
						onClick={handleRestart}
						className="cursor-pointer rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3.5 py-2 text-sm font-medium text-[var(--fg-primary)] hover:border-[var(--accent)] transition-colors"
					>
						Reiniciar ({formatKeyCode(settings.bindings.restart)})
					</button>
				</div>
			</div>

			<div className="mt-6 grid items-start justify-center gap-8 lg:grid-cols-[1fr_17.5rem]">
				<section
					aria-label="Palco WebGL do jogo"
					className="relative flex justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-3"
				>
					<div
						ref={canvasHostRef}
						style={{
							width: "100%",
							maxWidth: `${STAGE_LOGICAL_WIDTH}px`,
							aspectRatio: `${STAGE_LOGICAL_WIDTH} / ${STAGE_LOGICAL_HEIGHT}`,
						}}
						className="flex items-center justify-center"
					/>

					{hud.phase === "finished" ? (
						<div className="absolute inset-0 flex items-center justify-center rounded-xl bg-[#09090be6] p-6">
							<div className="w-full max-w-sm rounded-xl border border-[var(--border-strong)] bg-[var(--bg-panel)] p-6 text-center">
								<h2 className="text-2xl font-bold text-[var(--fg-primary)]">
									{hud.gameOverReason === "sprintComplete"
										? "40 Linhas Concluídas"
										: "Top Out"}
								</h2>

								{isNewRecord ? (
									<p className="mt-2 text-sm font-semibold text-[var(--status-ok)]">
										Novo recorde pessoal registrado!
									</p>
								) : null}

								<dl className="mt-5 grid grid-cols-2 gap-4 border-y border-[var(--border-subtle)] py-4 text-left tabular-data">
									<div>
										<dt className="text-xs text-[var(--fg-secondary)]">
											Tempo final
										</dt>
										<dd className="mt-1 font-mono text-lg font-semibold text-[var(--fg-primary)]">
											{formatDurationMs(hud.elapsedMs)}
										</dd>
									</div>
									<div>
										<dt className="text-xs text-[var(--fg-secondary)]">
											Velocidade (PPS)
										</dt>
										<dd className="mt-1 font-mono text-lg font-semibold text-[var(--fg-primary)]">
											{hud.pps.toFixed(2)}
										</dd>
									</div>
									<div>
										<dt className="text-xs text-[var(--fg-secondary)]">
											Linhas limpas
										</dt>
										<dd className="mt-1 font-mono text-base text-[var(--fg-primary)]">
											{hud.linesCleared}
										</dd>
									</div>
									<div>
										<dt className="text-xs text-[var(--fg-secondary)]">
											Peças travadas
										</dt>
										<dd className="mt-1 font-mono text-base text-[var(--fg-primary)]">
											{hud.piecesLocked}
										</dd>
									</div>
								</dl>

								<button
									type="button"
									onClick={handleRestart}
									className="mt-5 w-full cursor-pointer rounded-lg bg-[var(--accent)] px-4 py-2.5 text-sm font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-strong)] transition-colors"
								>
									Jogar novamente ({formatKeyCode(settings.bindings.restart)})
								</button>
							</div>
						</div>
					) : null}
				</section>

				<aside className="space-y-6">
					<section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-5">
						<h2 className="text-base font-semibold text-[var(--fg-primary)]">
							Telemetria
						</h2>

						<dl className="mt-4 space-y-4 tabular-data">
							<div>
								<dt className="text-xs text-[var(--fg-secondary)]">Tempo</dt>
								<dd className="mt-0.5 font-mono text-2xl font-bold text-[var(--fg-primary)]">
									{formatDurationMs(hud.elapsedMs)}
								</dd>
							</div>

							<div className="grid grid-cols-2 gap-4 border-t border-[var(--border-subtle)] pt-3.5">
								<div>
									<dt className="text-xs text-[var(--fg-secondary)]">Linhas</dt>
									<dd className="mt-0.5 font-mono text-lg font-semibold text-[var(--fg-primary)]">
										{mode === "sprint"
											? `${hud.linesCleared} / ${SPRINT_TARGET_LINES}`
											: String(hud.linesCleared)}
									</dd>
								</div>
								<div>
									<dt className="text-xs text-[var(--fg-secondary)]">PPS</dt>
									<dd className="mt-0.5 font-mono text-lg font-semibold text-[var(--fg-primary)]">
										{hud.pps.toFixed(2)}
									</dd>
								</div>
							</div>

							{mode === "sprint" ? (
								<div className="border-t border-[var(--border-subtle)] pt-3.5">
									<dt className="text-xs text-[var(--fg-secondary)]">
										Melhor Tempo (PB)
									</dt>
									<dd className="mt-0.5 font-mono text-base font-semibold text-[var(--accent)]">
										{personalBest
											? formatDurationMs(personalBest.elapsedMs)
											: "—"}
									</dd>
								</div>
							) : null}
						</dl>
					</section>

					<section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-5">
						<div className="flex items-center justify-between gap-2">
							<h2 className="text-base font-semibold text-[var(--fg-primary)]">
								Atalhos Ativos
							</h2>
							<Link
								to="/settings"
								className="text-xs font-medium text-[var(--accent)] hover:underline"
							>
								Editar
							</Link>
						</div>

						<dl className="mt-3.5 space-y-2.5 text-xs text-[var(--fg-secondary)]">
							<div className="flex items-center justify-between gap-2">
								<dt>Mover</dt>
								<dd className="flex items-center gap-1">
									<kbd className="keycap">
										{formatKeyCode(settings.bindings.moveLeft)}
									</kbd>
									<kbd className="keycap">
										{formatKeyCode(settings.bindings.moveRight)}
									</kbd>
								</dd>
							</div>
							<div className="flex items-center justify-between gap-2">
								<dt>Girar</dt>
								<dd className="flex items-center gap-1">
									<kbd className="keycap">
										{formatKeyCode(settings.bindings.rotateCW)}
									</kbd>
									<kbd className="keycap">
										{formatKeyCode(settings.bindings.rotateCCW)}
									</kbd>
									<kbd className="keycap">
										{formatKeyCode(settings.bindings.rotate180)}
									</kbd>
								</dd>
							</div>
							<div className="flex items-center justify-between gap-2">
								<dt>Soft / Hard</dt>
								<dd className="flex items-center gap-1">
									<kbd className="keycap">
										{formatKeyCode(settings.bindings.softDrop)}
									</kbd>
									<kbd className="keycap">
										{formatKeyCode(settings.bindings.hardDrop)}
									</kbd>
								</dd>
							</div>
							<div className="flex items-center justify-between gap-2">
								<dt>Hold / Reset</dt>
								<dd className="flex items-center gap-1">
									<kbd className="keycap">
										{formatKeyCode(settings.bindings.hold)}
									</kbd>
									<kbd className="keycap">
										{formatKeyCode(settings.bindings.restart)}
									</kbd>
								</dd>
							</div>
						</dl>
					</section>
				</aside>
			</div>
		</div>
	);
}
