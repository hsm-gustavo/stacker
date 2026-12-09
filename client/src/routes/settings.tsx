import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import type { GameAction, HandlingConfig } from "#/engine/types";
import {
	ACTION_LABELS,
	ALL_GAME_ACTIONS,
	assignKeyBinding,
	createDefaultSettings,
	formatKeyCode,
	formatSdfValue,
	HANDLING_PRESETS,
	isHandlingPresetActive,
	loadSettings,
	type PlayerSettings,
	sanitizeAudio,
	sanitizeHandling,
	saveSettings,
} from "#/lib/settings";

export const Route = createFileRoute("/settings")({
	component: SettingsRoute,
});

function SettingsRoute() {
	const [settings, setSettings] = useState<PlayerSettings>(
		createDefaultSettings,
	);
	const [nicknameDraft, setNicknameDraft] = useState("Player");
	const [listeningAction, setListeningAction] = useState<GameAction | null>(
		null,
	);
	const [statusNotice, setStatusNotice] = useState<string | null>(null);

	useEffect(() => {
		const loaded = loadSettings();
		setSettings(loaded);
		setNicknameDraft(loaded.nickname);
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
				const { bindings, swappedWith } = assignKeyBinding(
					prev.bindings,
					listeningAction,
					event.code,
				);
				const updated: PlayerSettings = {
					...prev,
					bindings,
				};
				saveSettings(updated);

				if (swappedWith) {
					setStatusNotice(
						`${formatKeyCode(event.code)} já estava em "${ACTION_LABELS[swappedWith]}" — teclas trocadas automaticamente.`,
					);
				} else {
					setStatusNotice(
						`${ACTION_LABELS[listeningAction]} definido para ${formatKeyCode(event.code)}.`,
					);
				}
				return updated;
			});
			setListeningAction(null);
		}

		window.addEventListener("keydown", handleKeyDown);
		return () => window.removeEventListener("keydown", handleKeyDown);
	}, [listeningAction]);

	function persistNext(
		updater: (prev: PlayerSettings) => PlayerSettings,
		notice?: string,
	) {
		setSettings((prev) => {
			const next = updater(prev);
			saveSettings(next);
			return next;
		});
		if (notice !== undefined) {
			setStatusNotice(notice);
		}
	}

	function commitNickname(raw: string) {
		const normalized = raw.trim().slice(0, 20) || "Player";
		setNicknameDraft(normalized);
		persistNext((prev) => ({
			...prev,
			nickname: normalized,
		}));
	}

	function updateHandlingField(field: keyof HandlingConfig, rawValue: number) {
		if (Number.isNaN(rawValue)) {
			return;
		}
		persistNext((prev) => ({
			...prev,
			handling: sanitizeHandling({
				...prev.handling,
				[field]: rawValue,
			}),
		}));
	}

	function applyHandlingPreset(handling: HandlingConfig, label: string) {
		persistNext(
			(prev) => ({
				...prev,
				handling: sanitizeHandling(handling),
			}),
			`Preset "${label}" aplicado e salvo.`,
		);
	}

	function toggleAudioEnabled() {
		persistNext((prev) => ({
			...prev,
			audio: sanitizeAudio({
				...prev.audio,
				enabled: !prev.audio.enabled,
			}),
		}));
	}

	function updateAudioVolume(volume: number) {
		persistNext((prev) => ({
			...prev,
			audio: sanitizeAudio({
				...prev.audio,
				enabled: volume > 0 ? true : prev.audio.enabled,
				volume,
			}),
		}));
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
		setStatusNotice("Controles, handling e áudio restaurados para o padrão.");
	}

	const isSdfInfinite =
		settings.handling.sdf === 0 || settings.handling.sdf > 40;
	const sdfSliderValue = isSdfInfinite ? 41 : settings.handling.sdf;

	return (
		<div className="mx-auto max-w-4xl px-6 py-10">
			<div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--border-subtle)] pb-6">
				<div>
					<h1 className="text-3xl font-bold text-[var(--fg-primary)]">
						Controles e Handling
					</h1>
					<p className="mt-2 max-w-[64ch] text-sm text-[var(--fg-secondary)]">
						Todas as alterações são gravadas automaticamente no navegador e
						aplicadas ao motor de 60 Hz no modo Solo e em duelos 1v1.
					</p>
				</div>

				<div className="flex flex-wrap items-center gap-2.5">
					<Link
						to="/play"
						search={{ mode: "zen" }}
						className="inline-flex items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3.5 py-2 text-sm font-medium text-[var(--fg-primary)] hover:border-[var(--accent)] no-underline transition-colors"
					>
						Testar no Zen
					</Link>
					<button
						type="button"
						onClick={handleResetDefaults}
						className="cursor-pointer rounded-lg border border-[var(--border-strong)] bg-[var(--bg-panel)] px-4 py-2 text-sm font-medium text-[var(--fg-secondary)] hover:border-[var(--accent)] hover:text-[var(--fg-primary)] transition-colors"
					>
						Restaurar padrões
					</button>
				</div>
			</div>

			{statusNotice ? (
				<output
					aria-live="polite"
					className="mt-6 flex items-center justify-between gap-4 rounded-xl border border-[var(--accent-border)] bg-[var(--accent-subtle)] px-4 py-2.5 text-xs font-medium text-[var(--fg-primary)]"
				>
					<span>{statusNotice}</span>
					<button
						type="button"
						onClick={() => setStatusNotice(null)}
						className="cursor-pointer text-xs text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]"
					>
						Fechar
					</button>
				</output>
			) : null}

			<section className="mt-8">
				<h2 className="text-xl font-semibold text-[var(--fg-primary)]">
					Perfil e Áudio
				</h2>
				<p className="mt-1.5 max-w-[64ch] text-sm text-[var(--fg-secondary)]">
					Identificação padrão ao entrar em salas 1v1 e volume do sintetizador
					sonoro.
				</p>

				<div className="mt-4 divide-y divide-[var(--border-subtle)] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-panel)]">
					<div className="flex flex-col justify-between gap-4 p-5 sm:flex-row sm:items-center">
						<div>
							<label
								htmlFor="default-nickname-input"
								className="block text-sm font-medium text-[var(--fg-primary)]"
							>
								Nickname padrão
							</label>
							<p className="mt-0.5 text-xs text-[var(--fg-secondary)]">
								Exibido no lobby e acima do seu tabuleiro em partidas 1v1 (máx.
								20 caracteres).
							</p>
						</div>
						<input
							id="default-nickname-input"
							type="text"
							maxLength={20}
							value={nicknameDraft}
							onChange={(e) => setNicknameDraft(e.target.value)}
							onBlur={() => commitNickname(nicknameDraft)}
							onKeyDown={(e) => {
								if (e.key === "Enter") {
									e.currentTarget.blur();
								}
							}}
							className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-inset)] px-3.5 py-2 font-mono text-sm text-[var(--fg-primary)] sm:w-56"
						/>
					</div>

					<div className="p-5">
						<div className="flex flex-wrap items-center justify-between gap-4">
							<div>
								<label
									htmlFor="audio-volume-slider"
									className="text-sm font-medium text-[var(--fg-primary)]"
								>
									Efeitos Sonoros (Web Audio)
								</label>
								<p className="mt-0.5 text-xs text-[var(--fg-secondary)]">
									Feedback sintetizado de baixa latência para movimento, spins,
									combos e alertas de garbage.
								</p>
							</div>

							<div className="flex items-center gap-3 tabular-data">
								<span className="font-mono text-sm font-semibold text-[var(--accent)]">
									{settings.audio.enabled
										? `${settings.audio.volume}%`
										: "Mudo"}
								</span>
								<button
									type="button"
									role="switch"
									aria-checked={settings.audio.enabled}
									onClick={toggleAudioEnabled}
									className={
										settings.audio.enabled
											? "cursor-pointer rounded-lg bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-strong)] transition-colors"
											: "cursor-pointer rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-1.5 text-xs font-medium text-[var(--fg-secondary)] hover:text-[var(--fg-primary)] transition-colors"
									}
								>
									{settings.audio.enabled ? "Ativado" : "Silenciado"}
								</button>
							</div>
						</div>

						<input
							id="audio-volume-slider"
							type="range"
							min={0}
							max={100}
							step={1}
							disabled={!settings.audio.enabled}
							value={settings.audio.volume}
							onChange={(e) => updateAudioVolume(Number(e.target.value))}
							className="tactical-slider mt-3"
						/>
					</div>
				</div>
			</section>

			<section className="mt-10">
				<div className="flex flex-wrap items-end justify-between gap-4">
					<div>
						<h2 className="text-xl font-semibold text-[var(--fg-primary)]">
							Parâmetros de Movimento (DAS / ARR / SDF)
						</h2>
						<p className="mt-1.5 max-w-[64ch] text-sm text-[var(--fg-secondary)]">
							Use os presets rápidos ou ajuste em incrementos de 1 ms conforme
							sua memória muscular.
						</p>
					</div>

					<fieldset
						aria-label="Presets de handling"
						className="m-0 flex flex-wrap items-center gap-2 border-0 p-0"
					>
						{HANDLING_PRESETS.map((preset) => {
							const active = isHandlingPresetActive(settings.handling, preset);
							return (
								<button
									key={preset.id}
									type="button"
									onClick={() =>
										applyHandlingPreset(preset.handling, preset.label)
									}
									title={preset.summary}
									className={
										active
											? "cursor-pointer rounded-lg bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-[var(--accent-ink)] transition-colors"
											: "cursor-pointer rounded-lg border border-[var(--border-strong)] bg-[var(--bg-panel)] px-3 py-1.5 text-xs font-medium text-[var(--fg-secondary)] hover:border-[var(--accent)] hover:text-[var(--fg-primary)] transition-colors"
									}
								>
									{preset.label}
								</button>
							);
						})}
					</fieldset>
				</div>

				<div className="mt-4 divide-y divide-[var(--border-subtle)] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-panel)]">
					<div className="p-5">
						<div className="flex flex-wrap items-center justify-between gap-4">
							<div>
								<label
									htmlFor="das-slider"
									className="text-sm font-medium text-[var(--fg-primary)]"
								>
									DAS (Delayed Auto Shift)
								</label>
								<p className="mt-0.5 text-xs text-[var(--fg-secondary)]">
									Atraso inicial ao segurar esquerda ou direita antes da
									repetição automática (16 a 300 ms · padrão: 133 ms).
								</p>
							</div>

							<div className="flex items-center gap-2 tabular-data">
								<input
									aria-label="Valor numérico de DAS em milissegundos"
									type="number"
									min={16}
									max={300}
									value={settings.handling.dasMs}
									onChange={(e) =>
										updateHandlingField("dasMs", Number(e.target.value))
									}
									className="tactical-number w-20 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-inset)] px-2.5 py-1 text-right font-mono text-sm font-semibold text-[var(--accent)]"
								/>
								<span className="font-mono text-xs text-[var(--fg-secondary)]">
									ms
								</span>
							</div>
						</div>

						<input
							id="das-slider"
							type="range"
							min={16}
							max={300}
							step={1}
							value={settings.handling.dasMs}
							onChange={(e) =>
								updateHandlingField("dasMs", Number(e.target.value))
							}
							className="tactical-slider mt-3"
						/>
					</div>

					<div className="p-5">
						<div className="flex flex-wrap items-center justify-between gap-4">
							<div>
								<label
									htmlFor="arr-slider"
									className="text-sm font-medium text-[var(--fg-primary)]"
								>
									ARR (Auto Repeat Rate)
								</label>
								<p className="mt-0.5 text-xs text-[var(--fg-secondary)]">
									Intervalo entre passos após o DAS. Em 0 ms a peça desloca
									instantaneamente até a parede (0 a 80 ms · padrão: 10 ms).
								</p>
							</div>

							<div className="flex items-center gap-2 tabular-data">
								<input
									aria-label="Valor numérico de ARR em milissegundos"
									type="number"
									min={0}
									max={80}
									value={settings.handling.arrMs}
									onChange={(e) =>
										updateHandlingField("arrMs", Number(e.target.value))
									}
									className="tactical-number w-20 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-inset)] px-2.5 py-1 text-right font-mono text-sm font-semibold text-[var(--accent)]"
								/>
								<span className="font-mono text-xs text-[var(--fg-secondary)]">
									ms
								</span>
							</div>
						</div>

						<input
							id="arr-slider"
							type="range"
							min={0}
							max={80}
							step={1}
							value={settings.handling.arrMs}
							onChange={(e) =>
								updateHandlingField("arrMs", Number(e.target.value))
							}
							className="tactical-slider mt-3"
						/>
					</div>

					<div className="p-5">
						<div className="flex flex-wrap items-center justify-between gap-4">
							<div>
								<label
									htmlFor="sdf-slider"
									className="text-sm font-medium text-[var(--fg-primary)]"
								>
									SDF (Soft Drop Factor)
								</label>
								<p className="mt-0.5 text-xs text-[var(--fg-secondary)]">
									Multiplicador da velocidade de queda suave. No modo ∞ a peça
									desce direto ao chão sem travar.
								</p>
							</div>

							<div className="flex items-center gap-2.5 tabular-data">
								<span className="font-mono text-sm font-semibold text-[var(--accent)]">
									{formatSdfValue(settings.handling.sdf)}
								</span>
								<button
									type="button"
									onClick={() =>
										updateHandlingField("sdf", isSdfInfinite ? 20 : 41)
									}
									className={
										isSdfInfinite
											? "cursor-pointer rounded-lg bg-[var(--accent)] px-2.5 py-1 font-mono text-xs font-semibold text-[var(--accent-ink)] transition-colors"
											: "cursor-pointer rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-1 font-mono text-xs font-medium text-[var(--fg-secondary)] hover:border-[var(--accent)] hover:text-[var(--fg-primary)] transition-colors"
									}
								>
									∞ Sonic
								</button>
							</div>
						</div>

						<input
							id="sdf-slider"
							type="range"
							min={5}
							max={41}
							step={1}
							value={sdfSliderValue}
							onChange={(e) =>
								updateHandlingField("sdf", Number(e.target.value))
							}
							className="tactical-slider mt-3"
						/>
					</div>
				</div>
			</section>

			<section className="mt-10">
				<div className="flex flex-wrap items-end justify-between gap-2">
					<div>
						<h2 className="text-xl font-semibold text-[var(--fg-primary)]">
							Mapeamento de Teclas
						</h2>
						<p className="mt-1.5 max-w-[64ch] text-sm text-[var(--fg-secondary)]">
							Clique em um atalho para gravar uma nova tecla. Conflitos são
							trocados automaticamente; pressione Escape para cancelar.
						</p>
					</div>
				</div>

				<div className="mt-4 divide-y divide-[var(--border-subtle)] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-panel)]">
					{ALL_GAME_ACTIONS.map((action) => {
						const isListening = listeningAction === action;
						return (
							<div
								key={action}
								className="flex items-center justify-between gap-4 px-5 py-3.5"
							>
								<div>
									<span className="text-sm font-medium text-[var(--fg-primary)]">
										{ACTION_LABELS[action]}
									</span>
								</div>
								<button
									type="button"
									onClick={() =>
										setListeningAction(isListening ? null : action)
									}
									className={
										isListening
											? "min-w-36 cursor-pointer rounded-lg bg-[var(--accent)] px-3.5 py-1.5 text-xs font-semibold text-[var(--accent-ink)] transition-colors"
											: "keycap min-w-36 cursor-pointer hover:border-[var(--accent)] transition-colors"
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
