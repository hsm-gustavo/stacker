import { describe, expect, it } from "vitest";
import {
	ALL_GAME_ACTIONS,
	assignKeyBinding,
	createDefaultSettings,
	DEFAULT_AUDIO,
	DEFAULT_KEY_BINDINGS,
	formatKeyCode,
	formatSdfValue,
	HANDLING_PRESETS,
	isHandlingPresetActive,
	loadSettings,
	saveSettings,
} from "./settings";

class MemoryStorage implements Storage {
	private readonly map = new Map<string, string>();

	get length(): number {
		return this.map.size;
	}

	clear(): void {
		this.map.clear();
	}

	getItem(key: string): string | null {
		return this.map.get(key) ?? null;
	}

	key(index: number): string | null {
		return Array.from(this.map.keys())[index] ?? null;
	}

	removeItem(key: string): void {
		this.map.delete(key);
	}

	setItem(key: string, value: string): void {
		this.map.set(key, value);
	}
}

describe("settings persistence and key conflict swap", () => {
	it("migrates legacy v1 localStorage payloads without audio settings cleanly", () => {
		const storage = new MemoryStorage();
		storage.setItem(
			"stacker:settings:v1",
			JSON.stringify({
				nickname: "  Gustavo  ",
				handling: { dasMs: 95, arrMs: 0, sdf: 41 },
				bindings: { hardDrop: "KeyW" },
			}),
		);

		const loaded = loadSettings(storage);
		expect(loaded.nickname).toBe("Gustavo");
		expect(loaded.handling).toEqual({ dasMs: 95, arrMs: 0, sdf: 41 });
		expect(loaded.bindings.hardDrop).toBe("KeyW");
		expect(loaded.bindings.moveLeft).toBe(DEFAULT_KEY_BINDINGS.moveLeft);
		expect(loaded.audio).toEqual(DEFAULT_AUDIO);
	});

	it("clamps out-of-range handling and audio values and round-trips through storage", () => {
		const storage = new MemoryStorage();
		const settings = createDefaultSettings();
		settings.nickname = "12345678901234567890_extra";
		settings.handling = { dasMs: 999, arrMs: -12, sdf: 90 };
		settings.audio = { enabled: false, volume: 180 };

		saveSettings(settings, storage);
		const loaded = loadSettings(storage);

		expect(loaded.nickname).toBe("12345678901234567890");
		expect(loaded.handling).toEqual({ dasMs: 300, arrMs: 0, sdf: 41 });
		expect(loaded.audio).toEqual({ enabled: false, volume: 100 });
	});

	it("swaps key bindings atomically when assigning an already-bound key", () => {
		const initial = { ...DEFAULT_KEY_BINDINGS };
		// Space is currently hardDrop; assign Space to hold -> hold becomes Space, hardDrop becomes KeyC.
		const result = assignKeyBinding(initial, "hold", "Space");

		expect(result.swappedWith).toBe("hardDrop");
		expect(result.bindings.hold).toBe("Space");
		expect(result.bindings.hardDrop).toBe("KeyC");

		const uniqueCodes = new Set(
			ALL_GAME_ACTIONS.map((action) => result.bindings[action]),
		);
		expect(uniqueCodes.size).toBe(ALL_GAME_ACTIONS.length);
	});

	it("formats keycap labels, SDF infinity, and preset matching accurately", () => {
		expect(formatKeyCode("ArrowLeft")).toBe("←");
		expect(formatKeyCode("ShiftLeft")).toBe("L-Shift");
		expect(formatKeyCode("KeyZ")).toBe("Z");
		expect(formatKeyCode("Numpad4")).toBe("Num 4");
		expect(formatSdfValue(20)).toBe("20x");
		expect(formatSdfValue(41)).toBe("∞ (Instantâneo)");

		const zeroArrPreset = HANDLING_PRESETS[2];
		expect(
			isHandlingPresetActive({ dasMs: 83, arrMs: 0, sdf: 0 }, zeroArrPreset),
		).toBe(true);
	});
});
