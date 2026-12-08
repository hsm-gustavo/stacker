import { createFileRoute, Link } from "@tanstack/react-router";
import { useRef } from "react";
import {
	BOARD_COLS,
	ENGINE_TICK_HZ,
	NEXT_QUEUE_SIZE,
	type SoloMode,
	SPRINT_TARGET_LINES,
	VISIBLE_ROWS,
} from "#/engine/types";

interface PlaySearch {
	mode: SoloMode;
}

const NEXT_QUEUE_SLOTS = [1, 2, 3, 4, 5] as const;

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

	return (
		<div className="mx-auto max-w-5xl px-6 py-8">
			<div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border-subtle)] pb-5">
				<div>
					<h1 className="text-2xl font-bold text-[var(--fg-primary)]">
						{mode === "sprint" ? "Solo — Sprint 40L" : "Solo — Zen / Endless"}
					</h1>
					<p className="mt-1 max-w-[60ch] text-sm text-[var(--fg-secondary)]">
						{mode === "sprint"
							? "Objetivo: completar 40 linhas no menor tempo."
							: "Treino livre contínuo sem limite de linhas."}
					</p>
				</div>

				<div className="flex items-center gap-2.5">
					<Link
						to="/play"
						search={{ mode: "sprint" }}
						className={
							mode === "sprint"
								? "rounded-lg bg-[var(--accent)] px-3.5 py-2 text-sm font-semibold text-[var(--accent-ink)] no-underline"
								: "rounded-lg border border-[var(--border-strong)] bg-[var(--bg-panel)] px-3.5 py-2 text-sm font-medium text-[var(--fg-secondary)] hover:text-[var(--fg-primary)] no-underline"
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
								: "rounded-lg border border-[var(--border-strong)] bg-[var(--bg-panel)] px-3.5 py-2 text-sm font-medium text-[var(--fg-secondary)] hover:text-[var(--fg-primary)] no-underline"
						}
					>
						Zen
					</Link>
				</div>
			</div>

			<div className="mt-8 grid items-start justify-center gap-6 md:grid-cols-[11rem_minmax(16rem,20rem)_11rem]">
				<aside className="space-y-5">
					<section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-4">
						<h2 className="text-sm font-semibold text-[var(--fg-primary)]">
							Hold
						</h2>
						<div className="mt-3 flex h-20 items-center justify-center rounded-lg border border-dashed border-[var(--border-strong)] bg-[var(--bg-ground)] text-xs font-mono text-[var(--fg-muted)]">
							Vazio
						</div>
					</section>

					<section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-4">
						<h2 className="text-sm font-semibold text-[var(--fg-primary)]">
							Telemetria
						</h2>
						<dl className="mt-3 space-y-3 text-sm tabular-data">
							<div>
								<dt className="text-xs text-[var(--fg-secondary)]">Tempo</dt>
								<dd className="mt-0.5 font-mono text-lg font-semibold text-[var(--fg-primary)]">
									00:00.000
								</dd>
							</div>
							<div>
								<dt className="text-xs text-[var(--fg-secondary)]">Linhas</dt>
								<dd className="mt-0.5 font-mono text-base font-semibold text-[var(--fg-primary)]">
									{mode === "sprint" ? `0 / ${SPRINT_TARGET_LINES}` : "0"}
								</dd>
							</div>
							<div>
								<dt className="text-xs text-[var(--fg-secondary)]">
									Peças / s
								</dt>
								<dd className="mt-0.5 font-mono text-base text-[var(--fg-primary)]">
									0.00
								</dd>
							</div>
						</dl>
					</section>
				</aside>

				<section
					aria-label="Palco do tabuleiro PixiJS"
					ref={canvasHostRef}
					className="flex aspect-[1/2] w-full flex-col items-center justify-center rounded-xl border border-[var(--border-strong)] bg-[var(--bg-panel)] p-6 text-center"
				>
					<h2 className="text-base font-semibold text-[var(--fg-primary)]">
						Stage WebGL (PixiJS)
					</h2>
					<p className="mt-2 max-w-[30ch] text-sm text-[var(--fg-secondary)]">
						Container reservado para o canvas {BOARD_COLS}×{VISIBLE_ROWS} com
						simulação determinística a {ENGINE_TICK_HZ} Hz na Fase 2.
					</p>
				</section>

				<aside className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-4">
					<h2 className="text-sm font-semibold text-[var(--fg-primary)]">
						Próximas ({NEXT_QUEUE_SIZE})
					</h2>
					<ol className="mt-3 space-y-2.5">
						{NEXT_QUEUE_SLOTS.map((slot) => (
							<li
								key={slot}
								className="flex h-14 items-center justify-center rounded-lg border border-dashed border-[var(--border-strong)] bg-[var(--bg-ground)] text-xs font-mono text-[var(--fg-muted)] tabular-data"
							>
								Slot {slot}
							</li>
						))}
					</ol>
				</aside>
			</div>
		</div>
	);
}
