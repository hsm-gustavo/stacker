import { TanStackDevtools } from "@tanstack/react-devtools";
import { createRootRoute, Link, Outlet } from "@tanstack/react-router";
import { TanStackRouterDevtoolsPanel } from "@tanstack/react-router-devtools";
import { useEffect, useState } from "react";

import "../styles.css";

type ServerHealth = "checking" | "online" | "offline";

export const Route = createRootRoute({
	component: RootComponent,
});

function RootComponent() {
	const [health, setHealth] = useState<ServerHealth>("checking");

	useEffect(() => {
		const controller = new AbortController();

		fetch("/api/health", { signal: controller.signal })
			.then((res) => {
				setHealth(res.ok ? "online" : "offline");
			})
			.catch(() => {
				if (!controller.signal.aborted) {
					setHealth("offline");
				}
			});

		return () => controller.abort();
	}, []);

	return (
		<div className="min-h-screen flex flex-col bg-[var(--bg-ground)] text-[var(--fg-primary)]">
			<header className="border-b border-[var(--border-subtle)] bg-[var(--bg-panel)]">
				<div className="mx-auto flex max-w-6xl items-center justify-between gap-6 px-6 py-3">
					<div className="flex items-center gap-7">
						<Link
							to="/"
							className="flex items-center gap-2.5 text-base font-bold tracking-tight text-[var(--fg-primary)] no-underline"
						>
							<svg
								aria-hidden="true"
								viewBox="0 0 20 20"
								className="h-5 w-5 text-[var(--accent)]"
								fill="currentColor"
							>
								<rect x="2" y="12" width="5" height="5" rx="1" />
								<rect x="7.5" y="12" width="5" height="5" rx="1" />
								<rect x="13" y="12" width="5" height="5" rx="1" />
								<rect x="7.5" y="6.5" width="5" height="5" rx="1" />
							</svg>
							<span>Stacker</span>
						</Link>

						<nav
							aria-label="Navegação principal"
							className="flex items-center gap-1.5 text-sm"
						>
							<Link
								to="/"
								activeOptions={{ exact: true }}
								className="rounded-md px-3 py-1.5 text-[var(--fg-secondary)] hover:text-[var(--fg-primary)] [&.active]:bg-[var(--bg-elevated)] [&.active]:text-[var(--fg-primary)] [&.active]:font-medium no-underline transition-colors"
							>
								Início
							</Link>
							<Link
								to="/play"
								search={{ mode: "sprint" }}
								className="rounded-md px-3 py-1.5 text-[var(--fg-secondary)] hover:text-[var(--fg-primary)] [&.active]:bg-[var(--bg-elevated)] [&.active]:text-[var(--fg-primary)] [&.active]:font-medium no-underline transition-colors"
							>
								Solo
							</Link>
							<Link
								to="/settings"
								className="rounded-md px-3 py-1.5 text-[var(--fg-secondary)] hover:text-[var(--fg-primary)] [&.active]:bg-[var(--bg-elevated)] [&.active]:text-[var(--fg-primary)] [&.active]:font-medium no-underline transition-colors"
							>
								Controles
							</Link>
						</nav>
					</div>

					<div
						className="flex items-center gap-2 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-3 py-1 text-xs text-[var(--fg-secondary)] tabular-data"
						aria-live="polite"
					>
						<span
							aria-hidden="true"
							className={
								health === "online"
									? "h-2 w-2 rounded-full bg-[var(--status-ok)]"
									: health === "offline"
										? "h-2 w-2 rounded-full bg-[var(--status-warn)]"
										: "h-2 w-2 rounded-full bg-[var(--fg-muted)]"
							}
						/>
						<span>
							{health === "online"
								? "Servidor 1v1 online"
								: health === "offline"
									? "Modo local (API offline)"
									: "Verificando servidor..."}
						</span>
					</div>
				</div>
			</header>

			<main className="flex-1">
				<Outlet />
			</main>

			{import.meta.env.DEV ? (
				<TanStackDevtools
					config={{
						position: "bottom-right",
					}}
					plugins={[
						{
							name: "TanStack Router",
							render: <TanStackRouterDevtoolsPanel />,
						},
					]}
				/>
			) : null}
		</div>
	);
}
