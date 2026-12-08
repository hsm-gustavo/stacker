import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import type { GameAction } from "#/engine/types";
import {
	ACTION_LABELS,
	createDefaultSettings,
	formatKeyCode,
	formatSdfValue,
	loadSettings,
	type PlayerSettings,
	saveSettings,
} from "#/lib/settings";

export const Route = createFileRoute("/settings")({
	component: SettingsRoute,
});

const ORDERED_ACTIONS: GameAction[] = [
	"moveLeft",
	"moveRight",
	"softDrop",
	"hardDrop",
	"rotateCW",
	"rotateCCW",
	"rotate180",
	"hold",
	"restart",
];

function SettingsRoute() {
	const [settings, setSettings] = useState<PlayerSettings>(
		createDefaultSettings,
	);
	const [listeningAction, setListeningAction] = useState<GameAction | null>(
		null,
	);

	useEffect(() => {
		setSettings(loadSettings());
	}, []);

	useEffect(() => {
		if (!listeningAction) {
			return;
		}

		function handleKeyDown(event: KeyboardEvent) {
			event.preventDefault();
			if (event.code === "Escape") {
				setListeningAction(null);
				return;
			}

			setSettings((prev) => {
				if (!listeningAction) {
					return prev;
				}
				const updated: PlayerSettings = {
					...prev,
					bindings: {
						...prev.bindings,
						[listeningAction]: event.code,
					},
				};
				saveSettings(updated);
				return updated;
			});
			setListeningAction(null);
		}

		window.addEventListener("keydown", handleKeyDown);
		return () => window.removeEventListener("keydown", handleKeyDown);
	}, [listeningAction]);

	function updateHandling(
		field: keyof PlayerSettings["handling"],
		value: number,
	) {
		setSettings((prev) => {
			const updated: PlayerSettings = {
				...prev,
				handling: {
					...prev.handling,
					[field]: value,
				},
			};
			saveSettings(updated);
			return updated;
		});
	}

	function handleResetDefaults() {
		const defaults = createDefaultSettings();
		const preservedNickname: PlayerSettings = {
			...defaults,
			nickname: settings.nickname,
		};
		setSettings(preservedNickname);
		saveSettings(preservedNickname);
		setListeningAction(null);
	}

	return (
		<div className="mx-auto max-w-4xl px-6 py-10">
			<div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--border-subtle)] pb-6">
				<div>
					<h1 className="text-3xl font-bold text-[var(--fg-primary)]">
						Controles e Handling
					</h1>
					<p className="mt-2 max-w-[62ch] text-sm text-[var(--fg-secondary)]">
						Ajustes salvos automaticamente no navegador (`localStorage`) e
						aplicados ao motor de 60 Hz.
					</p>
				</div>

				<button
					type="button"
					onClick={handleResetDefaults}
					className="cursor-pointer rounded-lg border border-[var(--border-strong)] bg-[var(--bg-panel)] px-4 py-2 text-sm font-medium text-[var(--fg-primary)] hover:border-[var(--accent)] transition-colors"
				>
					Restaurar padrões
				</button>
			</div>

			<section className="mt-8">
				<h2 className="text-xl font-semibold text-[var(--fg-primary)]">
					Parâmetros de Movimento (DAS / ARR / SDF)
				</h2>
				<p className="mt-1.5 max-w-[64ch] text-sm text-[var(--fg-secondary)]">
					Calibre a resposta horizontal e a velocidade de queda suave conforme
					sua memória muscular.
				</p>

				<div className="mt-5 space-y-5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-6">
					<div>
						<div className="flex items-center justify-between gap-4">
							<label
								htmlFor="das-slider"
								className="text-sm font-medium text-[var(--fg-primary)]"
							>
								DAS (Delayed Auto Shift)
							</label>
							<span className="font-mono text-sm font-semibold text-[var(--accent)] tabular-data">
								{settings.handling.dasMs} ms
							</span>
						</div>
						<p className="mt-1 text-xs text-[var(--fg-secondary)]">
							Atraso inicial ao manter esquerda ou direita pressionada (padrão:
							133 ms).
						</p>
						<input
							id="das-slider"
							type="range"
							min={16}
							max={300}
							step={1}
							value={settings.handling.dasMs}
							onChange={(e) => updateHandling("dasMs", Number(e.target.value))}
							className="mt-3 w-full accent-[var(--accent)]"
						/>
					</div>

					<div className="border-t border-[var(--border-subtle)] pt-5">
						<div className="flex items-center justify-between gap-4">
							<label
								htmlFor="arr-slider"
								className="text-sm font-medium text-[var(--fg-primary)]"
							>
								ARR (Auto Repeat Rate)
							</label>
							<span className="font-mono text-sm font-semibold text-[var(--accent)] tabular-data">
								{settings.handling.arrMs === 0
									? "0 ms (Instantâneo)"
									: `${settings.handling.arrMs} ms`}
							</span>
						</div>
						<p className="mt-1 text-xs text-[var(--fg-secondary)]">
							Intervalo entre deslocamentos após o DAS. Em 0 ms a peça cola
							instantaneamente na parede.
						</p>
						<input
							id="arr-slider"
							type="range"
							min={0}
							max={80}
							step={1}
							value={settings.handling.arrMs}
							onChange={(e) => updateHandling("arrMs", Number(e.target.value))}
							className="mt-3 w-full accent-[var(--accent)]"
						/>
					</div>

					<div className="border-t border-[var(--border-subtle)] pt-5">
						<div className="flex items-center justify-between gap-4">
							<label
								htmlFor="sdf-slider"
								className="text-sm font-medium text-[var(--fg-primary)]"
							>
								SDF (Soft Drop Factor)
							</label>
							<span className="font-mono text-sm font-semibold text-[var(--accent)] tabular-data">
								{formatSdfValue(settings.handling.sdf)}
							</span>
						</div>
						<p className="mt-1 text-xs text-[var(--fg-secondary)]">
							Multiplicador de velocidade da queda suave. Acima de 40x equivale
							a descida instantânea até o chão.
						</p>
						<input
							id="sdf-slider"
							type="range"
							min={5}
							max={41}
							step={1}
							value={settings.handling.sdf === 0 ? 41 : settings.handling.sdf}
							onChange={(e) => updateHandling("sdf", Number(e.target.value))}
							className="mt-3 w-full accent-[var(--accent)]"
						/>
					</div>
				</div>
			</section>

			<section className="mt-10">
				<h2 className="text-xl font-semibold text-[var(--fg-primary)]">
					Mapeamento de Teclas
				</h2>
				<p className="mt-1.5 max-w-[64ch] text-sm text-[var(--fg-secondary)]">
					Clique em qualquer tecla para regravar o atalho. Pressione Escape para
					cancelar a leitura.
				</p>

				<div className="mt-5 divide-y divide-[var(--border-subtle)] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-panel)]">
					{ORDERED_ACTIONS.map((action) => {
						const isListening = listeningAction === action;
						return (
							<div
								key={action}
								className="flex items-center justify-between gap-4 px-5 py-3.5"
							>
								<span className="text-sm text-[var(--fg-primary)]">
									{ACTION_LABELS[action]}
								</span>
								<button
									type="button"
									onClick={() =>
										setListeningAction(isListening ? null : action)
									}
									className={
										isListening
											? "min-w-36 cursor-pointer rounded-lg bg-[var(--accent)] px-3.5 py-1.5 text-xs font-semibold text-[var(--accent-ink)]"
											: "min-w-36 cursor-pointer rounded-lg border border-[var(--border-strong)] bg-[var(--bg-ground)] px-3.5 py-1.5 font-mono text-xs font-medium text-[var(--fg-primary)] hover:border-[var(--accent)] transition-colors"
									}
								>
									{isListening
										? "Pressione tecla..."
										: formatKeyCode(settings.bindings[action])}
								</button>
							</div>
						);
					})}
				</div>
			</section>
		</div>
	);
}
