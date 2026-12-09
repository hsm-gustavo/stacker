import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { formatDurationMs } from "#/lib/records";
import { loadSettings, saveSettings } from "#/lib/settings";
import {
	createRoomApi,
	fetchRoomInfoApi,
	type MatchEndPayload,
	type MatchStartPayload,
	normalizeRoomId,
	type PlayerSummary,
	type RoomStatePayload,
	type ServerMessage,
} from "#/net/protocol";
import { RoomWsClient, type WsConnectionStatus } from "#/net/ws-client";

export const Route = createFileRoute("/room/$roomId")({
	component: RoomRoute,
});

type AdmissionState =
	| "checking"
	| "invalid_id"
	| "not_found"
	| "creating"
	| "room_full"
	| "joined"
	| "network_error";

function RoomRoute() {
	const { roomId } = Route.useParams();
	return <RoomLobby key={roomId} roomId={roomId} />;
}

function RoomLobby({ roomId }: { roomId: string }) {
	const navigate = useNavigate();
	const normalizedId = normalizeRoomId(roomId);

	const [admission, setAdmission] = useState<AdmissionState>(() =>
		normalizedId ? "checking" : "invalid_id",
	);
	const [sessionToken, setSessionToken] = useState(0);
	const [wsStatus, setWsStatus] = useState<WsConnectionStatus>("disconnected");
	const [errorBanner, setErrorBanner] = useState<string | null>(null);
	const [copied, setCopied] = useState(false);

	const [nicknameDraft, setNicknameDraft] = useState(
		() => loadSettings().nickname,
	);
	const nicknameRef = useRef(nicknameDraft);
	nicknameRef.current = nicknameDraft;

	const [roomState, setRoomState] = useState<RoomStatePayload | null>(null);
	const [activeMatch, setActiveMatch] = useState<MatchStartPayload | null>(
		null,
	);
	const [lastResult, setLastResult] = useState<MatchEndPayload | null>(null);
	const [creatingAnother, setCreatingAnother] = useState(false);

	const wsRef = useRef<RoomWsClient | null>(null);

	// Step 1: Probe GET /api/rooms/:roomId to detect non-existent rooms without side effects.
	useEffect(() => {
		if (!normalizedId) {
			setAdmission("invalid_id");
			return;
		}
		if (admission !== "checking") {
			return;
		}

		const controller = new AbortController();
		fetchRoomInfoApi(normalizedId, controller.signal)
			.then((info) => {
				if (controller.signal.aborted) {
					return;
				}
				if (!info.exists) {
					setAdmission("not_found");
					return;
				}
				setAdmission("joined");
				setSessionToken((prev) => prev + 1);
			})
			.catch(() => {
				if (controller.signal.aborted) {
					return;
				}
				setAdmission("network_error");
			});

		return () => {
			controller.abort();
		};
	}, [normalizedId, admission]);

	// Step 2: Connect WebSocket once room admission is confirmed (`sessionToken > 0`).
	useEffect(() => {
		if (!normalizedId || sessionToken === 0) {
			return;
		}

		let terminalError = false;
		const client = new RoomWsClient({
			onStatusChange: (status) => {
				setWsStatus(status);
			},
			onMessage: (message: ServerMessage) => {
				switch (message.type) {
					case "room_state":
						setErrorBanner(null);
						setRoomState(message.payload);
						break;

					case "match_start":
						setErrorBanner(null);
						setActiveMatch(message.payload);
						break;

					case "match_end":
						setActiveMatch(null);
						setLastResult(message.payload);
						break;

					case "opponent_state":
					case "receive_garbage":
						// Stage 3 wires real-time Dual PixiJS BoardView & garbage exchange here.
						break;

					case "error":
						if (message.payload.code === "room_not_found") {
							terminalError = true;
							setRoomState(null);
							setActiveMatch(null);
							setAdmission("not_found");
							return;
						}
						if (message.payload.code === "room_full") {
							terminalError = true;
							setRoomState(null);
							setActiveMatch(null);
							setAdmission("room_full");
							return;
						}
						setErrorBanner(message.payload.message);
						break;
				}
			},
		});

		wsRef.current = client;
		client.connect({
			type: "join_room",
			payload: {
				roomId: normalizedId,
				nickname: nicknameRef.current.trim() || "Player",
			},
		});

		return () => {
			wsRef.current = null;
			client.dispose();
			if (!terminalError) {
				setWsStatus("disconnected");
			}
		};
	}, [normalizedId, sessionToken]);

	const selfPlayer: PlayerSummary | null =
		roomState?.players.find((p) => p.id === roomState.selfId) ?? null;
	const opponentPlayer: PlayerSummary | null =
		roomState?.players.find((p) => p.id !== roomState.selfId) ?? null;

	const isSelfReady = selfPlayer?.ready ?? false;
	const isMatchLive =
		roomState?.phase === "countdown" || roomState?.phase === "playing";
	const readyCount =
		roomState?.players.reduce((acc, p) => acc + (p.ready ? 1 : 0), 0) ?? 0;

	async function handleCreateCurrentRoom() {
		if (!normalizedId || admission === "creating") {
			return;
		}
		setAdmission("creating");
		setErrorBanner(null);
		try {
			await createRoomApi(normalizedId);
			setAdmission("joined");
			setSessionToken((prev) => prev + 1);
		} catch (err) {
			setErrorBanner(
				err instanceof Error ? err.message : "Não foi possível criar a sala.",
			);
			setAdmission("network_error");
		}
	}

	async function handleCreateAnotherRoom() {
		if (creatingAnother) {
			return;
		}
		setCreatingAnother(true);
		try {
			const created = await createRoomApi();
			await navigate({
				to: "/room/$roomId",
				params: { roomId: created.roomId },
			});
		} catch (err) {
			setErrorBanner(
				err instanceof Error
					? err.message
					: "Não foi possível criar uma nova sala.",
			);
		} finally {
			setCreatingAnother(false);
		}
	}

	function handleReconnect() {
		setErrorBanner(null);
		setRoomState(null);
		setAdmission("checking");
	}

	function commitNickname(raw: string) {
		const trimmed = raw.trim().slice(0, 20) || "Player";
		setNicknameDraft(trimmed);
		const current = loadSettings();
		saveSettings({ ...current, nickname: trimmed });

		if (!isSelfReady && !isMatchLive) {
			wsRef.current?.send({
				type: "set_nickname",
				payload: { nickname: trimmed },
			});
		}
	}

	function handleToggleReady() {
		if (!selfPlayer || isMatchLive) {
			return;
		}
		if (!isSelfReady) {
			commitNickname(nicknameDraft);
		}
		wsRef.current?.send({
			type: "player_ready",
			payload: { ready: !isSelfReady },
		});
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

	// 1. Invalid Room ID State
	if (admission === "invalid_id") {
		return (
			<div className="mx-auto max-w-2xl px-6 py-14">
				<div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-6">
					<h1 className="text-2xl font-bold text-[var(--fg-primary)]">
						Código de sala inválido
					</h1>
					<p className="mt-2 max-w-[54ch] text-sm text-[var(--fg-secondary)]">
						O identificador{" "}
						<span className="font-mono text-[var(--fg-primary)]">{roomId}</span>{" "}
						não é válido. Use entre 2 e 32 caracteres contendo apenas letras,
						números, hífen ou sublinhado.
					</p>
					<div className="mt-6 flex flex-wrap items-center gap-3">
						<button
							type="button"
							onClick={handleCreateAnotherRoom}
							disabled={creatingAnother}
							className="cursor-pointer rounded-lg bg-[var(--accent)] px-4 py-2.5 text-sm font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-strong)] transition-colors"
						>
							{creatingAnother ? "Criando..." : "Criar nova sala 1v1"}
						</button>
						<Link
							to="/"
							className="inline-flex items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-4 py-2.5 text-sm font-medium text-[var(--fg-primary)] hover:border-[var(--accent)] no-underline transition-colors"
						>
							Voltar ao menu
						</Link>
					</div>
				</div>
			</div>
		);
	}

	// 2. Non-existent Room State (SPEC.md Section 4: offer to create or return to menu)
	if (admission === "not_found" || admission === "creating") {
		return (
			<div className="mx-auto max-w-2xl px-6 py-14">
				<div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-6">
					<h1 className="text-2xl font-bold text-[var(--fg-primary)]">
						A sala{" "}
						<span className="font-mono text-[var(--accent)]">
							{normalizedId}
						</span>{" "}
						ainda não existe
					</h1>
					<p className="mt-2 max-w-[56ch] text-sm leading-relaxed text-[var(--fg-secondary)]">
						Esta sala não foi encontrada ou expirou após ficar vazia. Você pode
						abri-la agora com este mesmo código para compartilhar o link ou
						voltar ao menu principal.
					</p>
					<div className="mt-6 flex flex-wrap items-center gap-3">
						<button
							type="button"
							onClick={handleCreateCurrentRoom}
							disabled={admission === "creating"}
							className="cursor-pointer rounded-lg bg-[var(--accent)] px-4 py-2.5 text-sm font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-strong)] disabled:cursor-wait disabled:opacity-60 transition-colors"
						>
							{admission === "creating"
								? "Criando sala..."
								: `Criar sala ${normalizedId}`}
						</button>
						<Link
							to="/"
							className="inline-flex items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-4 py-2.5 text-sm font-medium text-[var(--fg-primary)] hover:border-[var(--accent)] no-underline transition-colors"
						>
							Voltar ao menu
						</Link>
					</div>
				</div>
			</div>
		);
	}

	// 3. Room Full State
	if (admission === "room_full") {
		return (
			<div className="mx-auto max-w-2xl px-6 py-14">
				<div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-6">
					<h1 className="text-2xl font-bold text-[var(--fg-primary)]">
						Sala{" "}
						<span className="font-mono text-[var(--accent)]">
							{normalizedId}
						</span>{" "}
						lotada
					</h1>
					<p className="mt-2 max-w-[54ch] text-sm text-[var(--fg-secondary)]">
						Os 2 slots desta arena 1v1 já estão ocupados por jogadores ativos.
						Crie uma nova sala privada ou volte ao menu principal.
					</p>
					<div className="mt-6 flex flex-wrap items-center gap-3">
						<button
							type="button"
							onClick={handleCreateAnotherRoom}
							disabled={creatingAnother}
							className="cursor-pointer rounded-lg bg-[var(--accent)] px-4 py-2.5 text-sm font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-strong)] transition-colors"
						>
							{creatingAnother ? "Criando..." : "Criar nova sala 1v1"}
						</button>
						<Link
							to="/"
							className="inline-flex items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-4 py-2.5 text-sm font-medium text-[var(--fg-primary)] hover:border-[var(--accent)] no-underline transition-colors"
						>
							Voltar ao menu
						</Link>
					</div>
				</div>
			</div>
		);
	}

	// 4. Backend Unreachable / Network Error State
	if (admission === "network_error") {
		return (
			<div className="mx-auto max-w-2xl px-6 py-14">
				<div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-6">
					<h1 className="text-2xl font-bold text-[var(--fg-primary)]">
						Servidor indisponível
					</h1>
					<p className="mt-2 max-w-[54ch] text-sm text-[var(--fg-secondary)]">
						{errorBanner ??
							"Não foi possível contatar o servidor de salas. Verifique se o backend Go está em execução."}
					</p>
					<div className="mt-6 flex flex-wrap items-center gap-3">
						<button
							type="button"
							onClick={handleReconnect}
							className="cursor-pointer rounded-lg bg-[var(--accent)] px-4 py-2.5 text-sm font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-strong)] transition-colors"
						>
							Tentar novamente
						</button>
						<Link
							to="/"
							className="inline-flex items-center justify-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-4 py-2.5 text-sm font-medium text-[var(--fg-primary)] hover:border-[var(--accent)] no-underline transition-colors"
						>
							Voltar ao menu
						</Link>
					</div>
				</div>
			</div>
		);
	}

	// 5. Initial Probe Loading State
	if (admission === "checking") {
		return (
			<div className="mx-auto max-w-4xl px-6 py-14">
				<p className="text-sm text-[var(--fg-secondary)]">
					Verificando disponibilidade da sala{" "}
					<span className="font-mono text-[var(--fg-primary)]">
						{normalizedId}
					</span>
					...
				</p>
			</div>
		);
	}

	const selfSlot = selfPlayer?.slot ?? 1;
	const oppSlot = opponentPlayer?.slot ?? (selfSlot === 1 ? 2 : 1);
	const didWinLastMatch =
		lastResult !== null &&
		roomState !== null &&
		lastResult.winnerId === roomState.selfId;

	return (
		<div className="mx-auto max-w-4xl px-6 py-10">
			<div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--border-subtle)] pb-6">
				<div>
					<div className="flex flex-wrap items-center gap-3">
						<h1 className="text-3xl font-bold text-[var(--fg-primary)]">
							Sala 1v1{" "}
							<span className="font-mono text-[var(--accent)]">
								{normalizedId}
							</span>
						</h1>
						<ConnectionStatusPill status={wsStatus} />
					</div>
					<p className="mt-2 max-w-[58ch] text-sm text-[var(--fg-secondary)]">
						Compartilhe o link desta sala com seu adversário. Quando os 2
						jogadores marcarem prontidão, a partida inicia com a mesma seed
						7-bag.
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
						disabled={creatingAnother}
						className="cursor-pointer rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-ground)] px-3.5 py-2 text-sm text-[var(--fg-secondary)] hover:text-[var(--fg-primary)] transition-colors"
					>
						{creatingAnother ? "Criando..." : "Nova sala"}
					</button>
					<Link
						to="/"
						className="inline-flex items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-ground)] px-3.5 py-2 text-sm text-[var(--fg-secondary)] hover:text-[var(--fg-primary)] no-underline transition-colors"
					>
						Menu
					</Link>
				</div>
			</div>

			{errorBanner ? (
				<div className="mt-6 flex items-center justify-between gap-4 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-panel)] px-4 py-3 text-sm text-[var(--status-danger)]">
					<span>{errorBanner}</span>
					{wsStatus === "disconnected" || wsStatus === "error" ? (
						<button
							type="button"
							onClick={handleReconnect}
							className="cursor-pointer rounded-md border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 py-1 text-xs font-medium text-[var(--fg-primary)]"
						>
							Reconectar
						</button>
					) : null}
				</div>
			) : null}

			{wsStatus === "disconnected" && !errorBanner ? (
				<div className="mt-6 flex items-center justify-between gap-4 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-panel)] px-4 py-3 text-sm text-[var(--fg-secondary)]">
					<span>Conexão WebSocket encerrada com a sala.</span>
					<button
						type="button"
						onClick={handleReconnect}
						className="cursor-pointer rounded-md bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-[var(--accent-ink)]"
					>
						Reconectar
					</button>
				</div>
			) : null}

			{isMatchLive && activeMatch ? (
				<section className="mt-8 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-panel)] p-6">
					<div className="flex flex-wrap items-center justify-between gap-4">
						<div>
							<h2 className="text-xl font-bold text-[var(--fg-primary)]">
								Partida #{activeMatch.matchId} em andamento
							</h2>
							<p className="mt-1 text-sm text-[var(--fg-secondary)] tabular-data">
								Seed determinística sincronizada:{" "}
								<span className="font-mono text-[var(--accent)]">
									0x{activeMatch.seed.toString(16).padStart(8, "0")}
								</span>{" "}
								— Fase:{" "}
								<span className="font-medium text-[var(--fg-primary)]">
									{roomState?.phase === "countdown"
										? "Contagem regressiva"
										: "Jogando"}
								</span>
							</p>
						</div>
						<span className="rounded-full bg-[#38bdf822] px-3 py-1 text-xs font-semibold text-[var(--accent)]">
							Palco PixiJS 1v1 na Etapa 3
						</span>
					</div>
				</section>
			) : null}

			{roomState?.phase === "finished" && lastResult ? (
				<section className="mt-8 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-6">
					<div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--border-subtle)] pb-4">
						<div>
							<h2 className="text-xl font-bold text-[var(--fg-primary)]">
								{didWinLastMatch ? "Vitória na Partida" : "Fim da Partida"} #
								{lastResult.matchId}
							</h2>
							<p className="mt-1 text-sm text-[var(--fg-secondary)]">
								{lastResult.reason === "opponent_disconnect"
									? "Encerrada por desconexão do oponente."
									: "Encerrada por Top Out."}
							</p>
						</div>

						{opponentPlayer ? (
							<button
								type="button"
								onClick={handleToggleReady}
								className={
									isSelfReady
										? "cursor-pointer rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-4 py-2 text-sm font-medium text-[var(--fg-primary)] transition-colors"
										: "cursor-pointer rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-strong)] transition-colors"
								}
							>
								{isSelfReady
									? `Aguardando revanche (${readyCount}/2)`
									: `Pedir Revanche (${readyCount}/2)`}
							</button>
						) : null}
					</div>

					<div className="mt-4 overflow-x-auto">
						<table className="w-full text-left text-sm tabular-data">
							<thead>
								<tr className="border-b border-[var(--border-subtle)] text-xs text-[var(--fg-secondary)]">
									<th className="py-2 pr-4 font-medium">Jogador</th>
									<th className="py-2 px-3 font-medium">Ataques</th>
									<th className="py-2 px-3 font-medium">Linhas</th>
									<th className="py-2 px-3 font-medium">PPS</th>
									<th className="py-2 pl-3 font-medium">Tempo</th>
								</tr>
							</thead>
							<tbody className="divide-y divide-[var(--border-subtle)]">
								{lastResult.players.map((entry) => {
									const isWinner = entry.playerId === lastResult.winnerId;
									const pps =
										entry.stats.elapsedMs > 0
											? entry.stats.piecesLocked /
												(entry.stats.elapsedMs / 1000)
											: 0;
									return (
										<tr key={entry.playerId}>
											<td className="py-2.5 pr-4 font-medium text-[var(--fg-primary)]">
												{entry.nickname}{" "}
												{isWinner ? (
													<span className="ml-1.5 text-xs font-semibold text-[var(--status-ok)]">
														Vencedor
													</span>
												) : null}
											</td>
											<td className="py-2.5 px-3 font-mono text-[var(--fg-primary)]">
												{entry.stats.attacksSent}
											</td>
											<td className="py-2.5 px-3 font-mono text-[var(--fg-secondary)]">
												{entry.stats.linesCleared}
											</td>
											<td className="py-2.5 px-3 font-mono text-[var(--fg-secondary)]">
												{pps.toFixed(2)}
											</td>
											<td className="py-2.5 pl-3 font-mono text-[var(--fg-secondary)]">
												{formatDurationMs(entry.stats.elapsedMs)}
											</td>
										</tr>
									);
								})}
							</tbody>
						</table>
					</div>
				</section>
			) : null}

			<section className="mt-8">
				<div className="flex flex-wrap items-center justify-between gap-2">
					<h2 className="text-lg font-semibold text-[var(--fg-primary)]">
						Jogadores no Lobby
					</h2>
					<span className="text-xs font-medium text-[var(--fg-secondary)] tabular-data">
						Prontos: {readyCount} / 2
					</span>
				</div>

				<div className="mt-4 grid gap-5 sm:grid-cols-2">
					<div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-5">
						<div className="flex items-center justify-between gap-3">
							<div className="flex items-center gap-2.5">
								<h3 className="text-base font-semibold text-[var(--fg-primary)]">
									Você (Slot {selfSlot})
								</h3>
								{selfPlayer && selfPlayer.wins > 0 ? (
									<span className="font-mono text-xs text-[var(--accent)] tabular-data">
										{selfPlayer.wins}V
									</span>
								) : null}
							</div>
							<ReadyBadge
								ready={isSelfReady}
								connected={wsStatus === "connected"}
							/>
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
								value={nicknameDraft}
								onChange={(e) => setNicknameDraft(e.target.value)}
								onBlur={() => commitNickname(nicknameDraft)}
								onKeyDown={(e) => {
									if (e.key === "Enter") {
										e.currentTarget.blur();
									}
								}}
								disabled={
									isSelfReady || isMatchLive || wsStatus !== "connected"
								}
								className="mt-1.5 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-ground)] px-3 py-2 text-sm text-[var(--fg-primary)] disabled:opacity-60"
							/>
						</div>

						<button
							type="button"
							onClick={handleToggleReady}
							disabled={wsStatus !== "connected" || !selfPlayer || isMatchLive}
							className={
								isSelfReady
									? "mt-5 w-full cursor-pointer rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-4 py-2.5 text-sm font-medium text-[var(--fg-primary)] disabled:cursor-not-allowed disabled:opacity-50 transition-colors"
									: "mt-5 w-full cursor-pointer rounded-lg bg-[var(--accent)] px-4 py-2.5 text-sm font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-strong)] disabled:cursor-not-allowed disabled:opacity-50 transition-colors"
							}
						>
							{roomState?.phase === "finished"
								? isSelfReady
									? "Cancelar Revanche"
									: "Pronto para Revanche"
								: isSelfReady
									? "Cancelar Ready"
									: "Marcar Ready"}
						</button>
					</div>

					<div
						className={
							opponentPlayer
								? "flex flex-col justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-5"
								: "flex flex-col justify-between rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-panel)] p-5"
						}
					>
						<div>
							<div className="flex items-center justify-between gap-3">
								<div className="flex items-center gap-2.5">
									<h3 className="text-base font-semibold text-[var(--fg-primary)]">
										{opponentPlayer
											? `${opponentPlayer.nickname} (Slot ${opponentPlayer.slot})`
											: `Aguardando Oponente (Slot ${oppSlot})`}
									</h3>
									{opponentPlayer && opponentPlayer.wins > 0 ? (
										<span className="font-mono text-xs text-[var(--accent)] tabular-data">
											{opponentPlayer.wins}V
										</span>
									) : null}
								</div>
								<ReadyBadge
									ready={opponentPlayer?.ready ?? false}
									connected={Boolean(opponentPlayer)}
								/>
							</div>

							{opponentPlayer ? (
								<p className="mt-4 max-w-[40ch] text-sm text-[var(--fg-secondary)]">
									{opponentPlayer.ready
										? "Adversário pronto. Marque Ready para iniciar a contagem regressiva de 3 segundos."
										: "Adversário conectado na sala. Aguardando confirmação de prontidão."}
								</p>
							) : (
								<p className="mt-4 max-w-[40ch] text-sm text-[var(--fg-secondary)]">
									Envie o link desta sala para o segundo jogador. Assim que ele
									abrir a URL, o slot será preenchido automaticamente.
								</p>
							)}
						</div>

						<div className="mt-6 flex items-center justify-between border-t border-[var(--border-subtle)] pt-4 text-xs text-[var(--fg-secondary)] tabular-data">
							<span>Código: {normalizedId}</span>
							<span>Partidas na sessão: {roomState?.matchCount ?? 0}</span>
						</div>
					</div>
				</div>
			</section>
		</div>
	);
}

function ConnectionStatusPill({ status }: { status: WsConnectionStatus }) {
	if (status === "connected") {
		return (
			<span className="rounded-full bg-[#34d39924] px-2.5 py-0.5 text-xs font-medium text-[var(--status-ok)]">
				Online
			</span>
		);
	}
	if (status === "connecting") {
		return (
			<span className="rounded-full bg-[var(--bg-elevated)] px-2.5 py-0.5 text-xs font-medium text-[var(--fg-secondary)]">
				Conectando...
			</span>
		);
	}
	return (
		<span className="rounded-full bg-[#f8717124] px-2.5 py-0.5 text-xs font-medium text-[var(--status-danger)]">
			Offline
		</span>
	);
}

function ReadyBadge({
	ready,
	connected,
}: {
	ready: boolean;
	connected: boolean;
}) {
	if (!connected) {
		return (
			<span className="rounded-full bg-[var(--bg-elevated)] px-2.5 py-0.5 text-xs text-[var(--fg-muted)]">
				Vazio
			</span>
		);
	}
	if (ready) {
		return (
			<span className="rounded-full bg-[#34d39924] px-2.5 py-0.5 text-xs font-medium text-[var(--status-ok)]">
				Ready
			</span>
		);
	}
	return (
		<span className="rounded-full bg-[var(--bg-elevated)] px-2.5 py-0.5 text-xs font-medium text-[var(--fg-secondary)]">
			Aguardando
		</span>
	);
}
