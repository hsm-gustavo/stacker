import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { generateRoomId, loadSettings, saveSettings } from "#/lib/settings";

export const Route = createFileRoute("/room/$roomId")({
	component: RoomRoute,
});

function RoomRoute() {
	const { roomId } = Route.useParams();
	return <RoomLobby key={roomId} roomId={roomId} />;
}

function RoomLobby({ roomId }: { roomId: string }) {
	const navigate = useNavigate();
	const [nickname, setNickname] = useState("Player");
	const [isReady, setIsReady] = useState(false);
	const [copied, setCopied] = useState(false);

	useEffect(() => {
		const stored = loadSettings();
		setNickname(stored.nickname);
	}, []);

	function handleNicknameBlur() {
		const trimmed = nickname.trim() || "Player";
		setNickname(trimmed);
		const current = loadSettings();
		saveSettings({ ...current, nickname: trimmed });
	}

	async function handleCopyInvite() {
		if (typeof window === "undefined") {
			return;
		}
		try {
			await navigator.clipboard.writeText(window.location.href);
			setCopied(true);
			window.setTimeout(() => setCopied(false), 2000);
		} catch {
			setCopied(false);
		}
	}

	function handleCreateAnotherRoom() {
		navigate({
			to: "/room/$roomId",
			params: { roomId: generateRoomId() },
		});
	}

	return (
		<div className="mx-auto max-w-4xl px-6 py-10">
			<div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--border-subtle)] pb-6">
				<div>
					<h1 className="text-3xl font-bold text-[var(--fg-primary)]">
						Sala 1v1{" "}
						<span className="font-mono text-[var(--accent)]">{roomId}</span>
					</h1>
					<p className="mt-2 max-w-[58ch] text-sm text-[var(--fg-secondary)]">
						Compartilhe o link desta sala com seu adversário. Quando ambos
						marcarem prontidão, o servidor enviará a mesma seed determinística.
					</p>
				</div>

				<div className="flex flex-wrap items-center gap-2.5">
					<button
						type="button"
						onClick={handleCopyInvite}
						className="cursor-pointer rounded-lg border border-[var(--border-strong)] bg-[var(--bg-panel)] px-4 py-2 text-sm font-medium text-[var(--fg-primary)] hover:border-[var(--accent)] transition-colors"
					>
						{copied ? "Link copiado" : "Copiar link de convite"}
					</button>
					<button
						type="button"
						onClick={handleCreateAnotherRoom}
						className="cursor-pointer rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-ground)] px-3.5 py-2 text-sm text-[var(--fg-secondary)] hover:text-[var(--fg-primary)] transition-colors"
					>
						Nova sala
					</button>
				</div>
			</div>

			<section className="mt-8">
				<h2 className="text-lg font-semibold text-[var(--fg-primary)]">
					Jogadores no Lobby
				</h2>

				<div className="mt-4 grid gap-5 sm:grid-cols-2">
					<div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-5">
						<div className="flex items-center justify-between gap-3">
							<h3 className="text-base font-semibold text-[var(--fg-primary)]">
								Você (Slot 1)
							</h3>
							<span
								className={
									isReady
										? "rounded-full bg-[#34d39924] px-2.5 py-0.5 text-xs font-medium text-[var(--status-ok)]"
										: "rounded-full bg-[var(--bg-elevated)] px-2.5 py-0.5 text-xs font-medium text-[var(--fg-secondary)]"
								}
							>
								{isReady ? "Ready" : "Aguardando"}
							</span>
						</div>

						<div className="mt-4">
							<label
								htmlFor="player-nickname"
								className="block text-xs font-medium text-[var(--fg-secondary)]"
							>
								Nickname na partida
							</label>
							<input
								id="player-nickname"
								type="text"
								maxLength={20}
								value={nickname}
								onChange={(e) => setNickname(e.target.value)}
								onBlur={handleNicknameBlur}
								disabled={isReady}
								className="mt-1.5 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-ground)] px-3 py-2 text-sm text-[var(--fg-primary)] disabled:opacity-60"
							/>
						</div>

						<button
							type="button"
							onClick={() => setIsReady((prev) => !prev)}
							className={
								isReady
									? "mt-5 w-full cursor-pointer rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-4 py-2.5 text-sm font-medium text-[var(--fg-primary)] transition-colors"
									: "mt-5 w-full cursor-pointer rounded-lg bg-[var(--accent)] px-4 py-2.5 text-sm font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-strong)] transition-colors"
							}
						>
							{isReady ? "Cancelar Ready" : "Marcar Ready"}
						</button>
					</div>

					<div className="flex flex-col justify-between rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-panel)] p-5">
						<div>
							<div className="flex items-center justify-between gap-3">
								<h3 className="text-base font-semibold text-[var(--fg-primary)]">
									Oponente (Slot 2)
								</h3>
								<span className="rounded-full bg-[var(--bg-elevated)] px-2.5 py-0.5 text-xs text-[var(--fg-muted)]">
									Desconectado
								</span>
							</div>
							<p className="mt-4 max-w-[38ch] text-sm text-[var(--fg-secondary)]">
								Aguardando conexão WebSocket. A sincronização de salas em Go
								(`/ws`) será ativada na Fase 3.
							</p>
						</div>

						<div className="mt-6 pt-4 border-t border-[var(--border-subtle)] flex items-center justify-between text-xs text-[var(--fg-secondary)]">
							<span>Rota: /room/{roomId}</span>
							<Link
								to="/"
								className="font-medium text-[var(--accent)] hover:underline"
							>
								Voltar ao menu
							</Link>
						</div>
					</div>
				</div>
			</section>
		</div>
	);
}
