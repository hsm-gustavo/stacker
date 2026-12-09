import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { type FormEvent, useEffect, useState } from "react";
import {
	formatDurationMs,
	loadSprintPersonalBest,
	type SprintPersonalBest,
} from "#/lib/records";
import {
	createDefaultSettings,
	formatSdfValue,
	generateRoomId,
	loadSettings,
	type PlayerSettings,
} from "#/lib/settings";
import { createRoomApi, normalizeRoomId } from "#/net/protocol";

export const Route = createFileRoute("/")({
	component: HomeRoute,
});

function HomeRoute() {
	const navigate = useNavigate();
	const [roomInput, setRoomInput] = useState("");
	const [creatingRoom, setCreatingRoom] = useState(false);
	const [roomError, setRoomError] = useState<string | null>(null);
	const [settings, setSettings] = useState<PlayerSettings>(
		createDefaultSettings,
	);
	const [personalBest, setPersonalBest] = useState<SprintPersonalBest | null>(
		null,
	);

	useEffect(() => {
		setSettings(loadSettings());
		setPersonalBest(loadSprintPersonalBest());
	}, []);

	async function handleCreateRoom() {
		if (creatingRoom) {
			return;
		}
		setCreatingRoom(true);
		setRoomError(null);
		try {
			const created = await createRoomApi();
			await navigate({
				to: "/room/$roomId",
				params: { roomId: created.roomId },
			});
		} catch {
			const fallbackId = generateRoomId();
			await navigate({
				to: "/room/$roomId",
				params: { roomId: fallbackId },
			});
		} finally {
			setCreatingRoom(false);
		}
	}

	function handleJoinRoom(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const normalized = normalizeRoomId(roomInput);
		if (!normalized) {
			setRoomError(
				"Informe um código válido (2 a 32 caracteres: letras, números, - ou _).",
			);
			return;
		}
		setRoomError(null);
		navigate({ to: "/room/$roomId", params: { roomId: normalized } });
	}

	return (
		<div className="mx-auto max-w-5xl px-6 py-12">
			<section className="border-b border-[var(--border-subtle)] pb-10">
				<h1 className="text-4xl font-bold tracking-tight text-[var(--fg-primary)] sm:text-5xl">
					Empilhamento competitivo a 60 Hz
				</h1>
				<p className="mt-4 max-w-[64ch] text-base leading-relaxed text-[var(--fg-secondary)]">
					Treine velocidade no Sprint 40L, ajuste DAS, ARR e SDF ao milissegundo
					ou abra uma sala privada para duelos 1v1 em tempo real com envio e
					cancelamento de garbage.
				</p>
			</section>

			<div className="mt-10 grid gap-10 lg:grid-cols-12">
				<section className="lg:col-span-7">
					<h2 className="text-xl font-semibold text-[var(--fg-primary)]">
						Modos Solo
					</h2>
					<p className="mt-2 max-w-[60ch] text-sm text-[var(--fg-secondary)]">
						Simulação local com timestep fixo de 16.66 ms e resposta imediata de
						teclado.
					</p>

					<div className="mt-5 divide-y divide-[var(--border-subtle)] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-panel)]">
						<div className="flex flex-col justify-between gap-4 p-5 sm:flex-row sm:items-center">
							<div>
								<div className="flex flex-wrap items-center gap-2.5">
									<h3 className="text-base font-semibold text-[var(--fg-primary)]">
										Sprint 40L
									</h3>
									{personalBest ? (
										<span className="rounded-full bg-[var(--accent-subtle)] px-2.5 py-0.5 font-mono text-xs font-semibold text-[var(--accent)] tabular-data">
											PB {formatDurationMs(personalBest.elapsedMs)}
										</span>
									) : null}
								</div>
								<p className="mt-1 max-w-[46ch] text-sm text-[var(--fg-secondary)]">
									Limpe 40 linhas no menor tempo possível com cronômetro preciso
									em milissegundos.
								</p>
							</div>
							<Link
								to="/play"
								search={{ mode: "sprint" }}
								className="inline-flex shrink-0 items-center justify-center rounded-lg bg-[var(--accent)] px-4 py-2.5 text-sm font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-strong)] no-underline transition-colors"
							>
								Iniciar Sprint
							</Link>
						</div>

						<div className="flex flex-col justify-between gap-4 p-5 sm:flex-row sm:items-center">
							<div>
								<h3 className="text-base font-semibold text-[var(--fg-primary)]">
									Zen / Endless
								</h3>
								<p className="mt-1 max-w-[46ch] text-sm text-[var(--fg-secondary)]">
									Sessão contínua sem meta de linhas para calibrar wall kicks,
									spins, DAS e ARR sem pressão.
								</p>
							</div>
							<Link
								to="/play"
								search={{ mode: "zen" }}
								className="inline-flex shrink-0 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-4 py-2.5 text-sm font-medium text-[var(--fg-primary)] hover:border-[var(--accent)] no-underline transition-colors"
							>
								Entrar no Zen
							</Link>
						</div>
					</div>
				</section>

				<section className="lg:col-span-5">
					<h2 className="text-xl font-semibold text-[var(--fg-primary)]">
						Arena 1v1 Privada
					</h2>
					<p className="mt-2 max-w-[50ch] text-sm text-[var(--fg-secondary)]">
						Crie uma sala instantânea e compartilhe o link para jogar com a
						mesma seed 7-bag.
					</p>

					<div className="mt-5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-5">
						<button
							type="button"
							onClick={handleCreateRoom}
							disabled={creatingRoom}
							className="w-full cursor-pointer rounded-lg bg-[var(--accent)] px-4 py-2.5 text-sm font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-strong)] disabled:cursor-wait disabled:opacity-60 transition-colors"
						>
							{creatingRoom ? "Criando sala..." : "Criar nova sala 1v1"}
						</button>

						<form
							onSubmit={handleJoinRoom}
							className="mt-5 border-t border-[var(--border-subtle)] pt-5"
						>
							<label
								htmlFor="room-code-input"
								className="block text-sm font-medium text-[var(--fg-primary)]"
							>
								Entrar com código existente
							</label>
							<div className="mt-2 flex gap-2.5">
								<input
									id="room-code-input"
									type="text"
									value={roomInput}
									onChange={(e) => {
										setRoomInput(e.target.value);
										if (roomError) {
											setRoomError(null);
										}
									}}
									placeholder="ex: k7p4m2"
									maxLength={32}
									className="min-w-0 flex-1 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-inset)] px-3.5 py-2 font-mono text-sm text-[var(--fg-primary)] placeholder:text-[var(--fg-muted)]"
								/>
								<button
									type="submit"
									disabled={roomInput.trim().length === 0}
									className="cursor-pointer rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-4 py-2 text-sm font-medium text-[var(--fg-primary)] hover:border-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-50 transition-colors"
								>
									Entrar
								</button>
							</div>
							{roomError ? (
								<p className="mt-2 text-xs text-[var(--status-danger)]">
									{roomError}
								</p>
							) : null}
						</form>
					</div>
				</section>
			</div>

			<section className="mt-12 flex flex-col justify-between gap-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-5 sm:flex-row sm:items-center">
				<div>
					<h2 className="text-base font-semibold text-[var(--fg-primary)]">
						Perfil e Calibração Ativa
					</h2>
					<dl className="mt-1.5 flex flex-wrap items-center gap-x-6 gap-y-1 text-sm text-[var(--fg-secondary)] tabular-data">
						<div className="flex items-center gap-1.5">
							<dt className="font-medium text-[var(--fg-primary)]">Jogador:</dt>
							<dd className="font-mono">{settings.nickname}</dd>
						</div>
						<div className="flex items-center gap-1.5">
							<dt className="font-medium text-[var(--fg-primary)]">DAS:</dt>
							<dd className="font-mono">{settings.handling.dasMs} ms</dd>
						</div>
						<div className="flex items-center gap-1.5">
							<dt className="font-medium text-[var(--fg-primary)]">ARR:</dt>
							<dd className="font-mono">{settings.handling.arrMs} ms</dd>
						</div>
						<div className="flex items-center gap-1.5">
							<dt className="font-medium text-[var(--fg-primary)]">SDF:</dt>
							<dd className="font-mono">
								{formatSdfValue(settings.handling.sdf)}
							</dd>
						</div>
						<div className="flex items-center gap-1.5">
							<dt className="font-medium text-[var(--fg-primary)]">Áudio:</dt>
							<dd className="font-mono">
								{settings.audio.enabled
									? `${settings.audio.volume}%`
									: "Silenciado"}
							</dd>
						</div>
					</dl>
				</div>

				<Link
					to="/settings"
					className="inline-flex shrink-0 items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-4 py-2 text-sm font-medium text-[var(--fg-primary)] hover:border-[var(--accent)] no-underline transition-colors"
				>
					Configurar controles
				</Link>
			</section>
		</div>
	);
}
