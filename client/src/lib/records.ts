export interface SprintPersonalBest {
	readonly elapsedMs: number;
	readonly pps: number;
	readonly recordedAt: string;
}

const SPRINT_PB_KEY = "stacker:records:sprint40l:v1";

export function loadSprintPersonalBest(): SprintPersonalBest | null {
	if (typeof window === "undefined") {
		return null;
	}

	try {
		const raw = window.localStorage.getItem(SPRINT_PB_KEY);
		if (!raw) {
			return null;
		}
		const parsed = JSON.parse(raw) as Partial<SprintPersonalBest>;
		if (
			typeof parsed.elapsedMs !== "number" ||
			!Number.isFinite(parsed.elapsedMs) ||
			parsed.elapsedMs <= 0
		) {
			return null;
		}
		return {
			elapsedMs: parsed.elapsedMs,
			pps:
				typeof parsed.pps === "number" && Number.isFinite(parsed.pps)
					? parsed.pps
					: 0,
			recordedAt:
				typeof parsed.recordedAt === "string"
					? parsed.recordedAt
					: new Date().toISOString(),
		};
	} catch {
		return null;
	}
}

/**
 * Saves a completed 40-line Sprint run if it beats the stored Personal Best.
 * Returns `{ pb, isNewRecord }`.
 */
export function recordSprintResult(
	elapsedMs: number,
	piecesLocked: number,
): { readonly pb: SprintPersonalBest; readonly isNewRecord: boolean } {
	const current = loadSprintPersonalBest();
	const pps = elapsedMs > 0 ? piecesLocked / (elapsedMs / 1000) : 0;

	if (current && elapsedMs >= current.elapsedMs) {
		return { pb: current, isNewRecord: false };
	}

	const nextPb: SprintPersonalBest = {
		elapsedMs,
		pps,
		recordedAt: new Date().toISOString(),
	};

	if (typeof window !== "undefined") {
		window.localStorage.setItem(SPRINT_PB_KEY, JSON.stringify(nextPb));
	}

	return { pb: nextPb, isNewRecord: true };
}

export function formatDurationMs(elapsedMs: number): string {
	const clamped = Math.max(0, Math.round(elapsedMs));
	const minutes = Math.floor(clamped / 60000);
	const seconds = Math.floor((clamped % 60000) / 1000);
	const millis = clamped % 1000;

	return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}.${String(millis).padStart(3, "0")}`;
}
