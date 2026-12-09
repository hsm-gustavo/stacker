import type { GameAction, HandlingConfig, KeyBindings } from "#/engine/types";

export interface AudioSettings {
	enabled: boolean;
	/** Master volume percentage (`0..100`). */
	volume: number;
}

export interface PlayerSettings {
	nickname: string;
	handling: HandlingConfig;
	bindings: KeyBindings;
	audio: AudioSettings;
}

export interface HandlingPreset {
	readonly id: "guideline" | "fast" | "zero_arr";
	readonly label: string;
	readonly summary: string;
	readonly handling: HandlingConfig;
}

export interface KeyBindingAssignmentResult {
	readonly bindings: KeyBindings;
	readonly swappedWith: GameAction | null;
}

const STORAGE_KEY = "stacker:settings:v1";

export const DEFAULT_HANDLING: HandlingConfig = {
	dasMs: 133,
	arrMs: 10,
	sdf: 20,
};

export const DEFAULT_AUDIO: AudioSettings = {
	enabled: true,
	volume: 75,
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

export const HANDLING_PRESETS: readonly HandlingPreset[] = [
	{
		id: "guideline",
		label: "Padrão",
		summary: "133 ms · 10 ms · 20x",
		handling: { dasMs: 133, arrMs: 10, sdf: 20 },
	},
	{
		id: "fast",
		label: "Rápido",
		summary: "100 ms · 5 ms · 30x",
		handling: { dasMs: 100, arrMs: 5, sdf: 30 },
	},
	{
		id: "zero_arr",
		label: "Competitivo 0-ARR",
		summary: "83 ms · 0 ms · ∞",
		handling: { dasMs: 83, arrMs: 0, sdf: 41 },
	},
];

export const ALL_GAME_ACTIONS: readonly GameAction[] = [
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

const SPECIAL_KEY_LABELS: Readonly<Record<string, string>> = {
	Space: "Space",
	ArrowLeft: "←",
	ArrowRight: "→",
	ArrowUp: "↑",
	ArrowDown: "↓",
	ShiftLeft: "L-Shift",
	ShiftRight: "R-Shift",
	ControlLeft: "L-Ctrl",
	ControlRight: "R-Ctrl",
	AltLeft: "L-Alt",
	AltRight: "R-Alt",
	Enter: "Enter",
	Tab: "Tab",
	Backspace: "Backspace",
	Comma: ",",
	Period: ".",
	Slash: "/",
	Semicolon: ";",
	Quote: "'",
	BracketLeft: "[",
	BracketRight: "]",
	Backslash: "\\",
	Minus: "-",
	Equal: "=",
	Backquote: "`",
};

export function createDefaultSettings(): PlayerSettings {
	return {
		nickname: "Player",
		handling: { ...DEFAULT_HANDLING },
		bindings: { ...DEFAULT_KEY_BINDINGS },
		audio: { ...DEFAULT_AUDIO },
	};
}

export function sanitizeHandling(
	raw?: Partial<HandlingConfig> | null,
): HandlingConfig {
	return {
		dasMs: clampNumber(raw?.dasMs, 16, 300, DEFAULT_HANDLING.dasMs),
		arrMs: clampNumber(raw?.arrMs, 0, 80, DEFAULT_HANDLING.arrMs),
		sdf: clampNumber(raw?.sdf, 0, 41, DEFAULT_HANDLING.sdf),
	};
}

export function sanitizeAudio(
	raw?: Partial<AudioSettings> | null,
): AudioSettings {
	return {
		enabled:
			typeof raw?.enabled === "boolean" ? raw.enabled : DEFAULT_AUDIO.enabled,
		volume: clampNumber(raw?.volume, 0, 100, DEFAULT_AUDIO.volume),
	};
}

export function sanitizeBindings(
	raw?: Partial<Record<GameAction, unknown>> | null,
): KeyBindings {
	const result: KeyBindings = { ...DEFAULT_KEY_BINDINGS };
	if (!raw) {
		return result;
	}
	for (const action of ALL_GAME_ACTIONS) {
		const candidate = raw[action];
		if (typeof candidate === "string" && candidate.trim().length > 0) {
			result[action] = candidate.trim();
		}
	}
	return result;
}

/**
 * Assigns `newCode` to `targetAction`. If another action already uses `newCode`,
 * atomically swaps the two bindings so no two actions ever collide on the same key.
 */
export function assignKeyBinding(
	current: KeyBindings,
	targetAction: GameAction,
	newCode: string,
): KeyBindingAssignmentResult {
	const previousCode = current[targetAction];
	if (previousCode === newCode) {
		return {
			bindings: { ...current },
			swappedWith: null,
		};
	}

	let conflictingAction: GameAction | null = null;
	for (const action of ALL_GAME_ACTIONS) {
		if (action !== targetAction && current[action] === newCode) {
			conflictingAction = action;
			break;
		}
	}

	const nextBindings: KeyBindings = {
		...current,
		[targetAction]: newCode,
	};

	if (conflictingAction) {
		nextBindings[conflictingAction] = previousCode;
	}

	return {
		bindings: nextBindings,
		swappedWith: conflictingAction,
	};
}

export function loadSettings(storage?: Storage): PlayerSettings {
	const defaults = createDefaultSettings();
	const targetStorage =
		storage ?? (typeof window !== "undefined" ? window.localStorage : null);
	if (!targetStorage) {
		return defaults;
	}

	try {
		const raw = targetStorage.getItem(STORAGE_KEY);
		if (!raw) {
			return defaults;
		}
		const parsed = JSON.parse(raw) as Partial<PlayerSettings>;

		return {
			nickname:
				typeof parsed.nickname === "string" && parsed.nickname.trim().length > 0
					? parsed.nickname.trim().slice(0, 20)
					: defaults.nickname,
			handling: sanitizeHandling(parsed.handling),
			bindings: sanitizeBindings(parsed.bindings),
			audio: sanitizeAudio(parsed.audio),
		};
	} catch {
		return defaults;
	}
}

export function saveSettings(
	settings: PlayerSettings,
	storage?: Storage,
): void {
	const targetStorage =
		storage ?? (typeof window !== "undefined" ? window.localStorage : null);
	if (!targetStorage) {
		return;
	}
	targetStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
}

export function formatSdfValue(sdf: number): string {
	if (sdf === 0 || sdf > 40) {
		return "∞ (Instantâneo)";
	}
	return `${sdf}x`;
}

export function formatKeyCode(code: string): string {
	const mapped = SPECIAL_KEY_LABELS[code];
	if (mapped) {
		return mapped;
	}
	if (code.startsWith("Key")) {
		return code.slice(3);
	}
	if (code.startsWith("Digit")) {
		return code.slice(5);
	}
	if (code.startsWith("Numpad")) {
		return `Num ${code.slice(6)}`;
	}
	return code;
}

export function isHandlingPresetActive(
	handling: HandlingConfig,
	preset: HandlingPreset,
): boolean {
	const normalizedSdf = handling.sdf === 0 ? 41 : handling.sdf;
	const presetSdf = preset.handling.sdf === 0 ? 41 : preset.handling.sdf;
	return (
		handling.dasMs === preset.handling.dasMs &&
		handling.arrMs === preset.handling.arrMs &&
		normalizedSdf === presetSdf
	);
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
