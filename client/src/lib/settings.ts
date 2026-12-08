import type { GameAction, HandlingConfig, KeyBindings } from "#/engine/types";

export interface PlayerSettings {
	nickname: string;
	handling: HandlingConfig;
	bindings: KeyBindings;
}

const STORAGE_KEY = "stacker:settings:v1";

export const DEFAULT_HANDLING: HandlingConfig = {
	dasMs: 133,
	arrMs: 10,
	sdf: 20,
};

export const DEFAULT_KEY_BINDINGS: KeyBindings = {
	moveLeft: "ArrowLeft",
	moveRight: "ArrowRight",
	softDrop: "ArrowDown",
	hardDrop: "Space",
	rotateCW: "ArrowUp",
	rotateCCW: "KeyZ",
	rotate180: "KeyA",
	hold: "KeyC",
	restart: "KeyR",
};

export const ACTION_LABELS: Record<GameAction, string> = {
	moveLeft: "Mover para a esquerda",
	moveRight: "Mover para a direita",
	softDrop: "Queda suave (Soft Drop)",
	hardDrop: "Queda instantânea (Hard Drop)",
	rotateCW: "Girar no sentido horário",
	rotateCCW: "Girar no sentido anti-horário",
	rotate180: "Girar 180°",
	hold: "Guardar peça (Hold)",
	restart: "Reiniciar partida solo",
};

export function createDefaultSettings(): PlayerSettings {
	return {
		nickname: "Player",
		handling: { ...DEFAULT_HANDLING },
		bindings: { ...DEFAULT_KEY_BINDINGS },
	};
}

export function loadSettings(): PlayerSettings {
	const defaults = createDefaultSettings();
	if (typeof window === "undefined") {
		return defaults;
	}

	try {
		const raw = window.localStorage.getItem(STORAGE_KEY);
		if (!raw) {
			return defaults;
		}
		const parsed = JSON.parse(raw) as Partial<PlayerSettings>;

		return {
			nickname:
				typeof parsed.nickname === "string" && parsed.nickname.trim().length > 0
					? parsed.nickname.trim().slice(0, 20)
					: defaults.nickname,
			handling: {
				dasMs: clampNumber(
					parsed.handling?.dasMs,
					16,
					350,
					defaults.handling.dasMs,
				),
				arrMs: clampNumber(
					parsed.handling?.arrMs,
					0,
					100,
					defaults.handling.arrMs,
				),
				sdf: clampNumber(parsed.handling?.sdf, 0, 41, defaults.handling.sdf),
			},
			bindings: {
				...defaults.bindings,
				...(parsed.bindings ?? {}),
			},
		};
	} catch {
		return defaults;
	}
}

export function saveSettings(settings: PlayerSettings): void {
	if (typeof window === "undefined") {
		return;
	}
	window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
}

export function formatSdfValue(sdf: number): string {
	if (sdf === 0 || sdf > 40) {
		return "∞ (Instantâneo)";
	}
	return `${sdf}x`;
}

export function formatKeyCode(code: string): string {
	if (code === "Space") return "Space";
	if (code.startsWith("Key")) return code.slice(3);
	if (code.startsWith("Digit")) return code.slice(5);
	if (code === "ArrowLeft") return "←";
	if (code === "ArrowRight") return "→";
	if (code === "ArrowUp") return "↑";
	if (code === "ArrowDown") return "↓";
	return code;
}

export function generateRoomId(): string {
	const alphabet = "abcdefghjkmnpqrstuvwxyz23456789";
	const bytes = new Uint8Array(6);
	crypto.getRandomValues(bytes);
	let id = "";
	for (const byte of bytes) {
		id += alphabet[byte % alphabet.length];
	}
	return id;
}

function clampNumber(
	value: unknown,
	min: number,
	max: number,
	fallback: number,
): number {
	if (typeof value !== "number" || Number.isNaN(value)) {
		return fallback;
	}
	return Math.min(max, Math.max(min, Math.round(value)));
}
