import type { GameEngine } from "#/engine/game-engine";
import type { GameAction, KeyBindings } from "#/engine/types";

export interface KeyboardInputControllerOptions {
	readonly engine: GameEngine;
	readonly bindings: KeyBindings;
	readonly onRestart: () => void;
}

const SCROLL_BLOCKED_CODES = new Set([
	"Space",
	"ArrowUp",
	"ArrowDown",
	"ArrowLeft",
	"ArrowRight",
]);

function isEditableTarget(target: EventTarget | null): boolean {
	if (!(target instanceof HTMLElement)) {
		return false;
	}
	const tag = target.tagName;
	return (
		tag === "INPUT" ||
		tag === "TEXTAREA" ||
		tag === "SELECT" ||
		target.isContentEditable
	);
}

/**
 * Low-latency keyboard listener driving `GameEngine`.
 * - Ignores OS `event.repeat` so DAS/ARR are 100% deterministic at 60 Hz.
 * - Releases held keys automatically on window blur or tab visibility loss.
 */
export class KeyboardInputController {
	private readonly engine: GameEngine;
	private readonly onRestart: () => void;
	private codeToAction = new Map<string, GameAction>();
	private attached = false;

	constructor(options: KeyboardInputControllerOptions) {
		this.engine = options.engine;
		this.onRestart = options.onRestart;
		this.setBindings(options.bindings);
	}

	setBindings(bindings: KeyBindings): void {
		this.codeToAction = new Map<string, GameAction>();
		const entries = Object.entries(bindings) as Array<[GameAction, string]>;
		for (const [action, code] of entries) {
			this.codeToAction.set(code, action);
		}
	}

	attach(): void {
		if (this.attached) {
			return;
		}
		this.attached = true;
		window.addEventListener("keydown", this.handleKeyDown);
		window.addEventListener("keyup", this.handleKeyUp);
		window.addEventListener("blur", this.handleWindowBlur);
		document.addEventListener("visibilitychange", this.handleVisibilityChange);
	}

	detach(): void {
		if (!this.attached) {
			return;
		}
		this.attached = false;
		window.removeEventListener("keydown", this.handleKeyDown);
		window.removeEventListener("keyup", this.handleKeyUp);
		window.removeEventListener("blur", this.handleWindowBlur);
		document.removeEventListener(
			"visibilitychange",
			this.handleVisibilityChange,
		);
		this.engine.releaseAllInputs();
	}

	private readonly handleKeyDown = (event: KeyboardEvent): void => {
		if (
			event.metaKey ||
			event.ctrlKey ||
			event.altKey ||
			isEditableTarget(event.target)
		) {
			return;
		}

		const action = this.codeToAction.get(event.code);
		if (!action && !SCROLL_BLOCKED_CODES.has(event.code)) {
			return;
		}

		event.preventDefault();

		if (!action || event.repeat) {
			return;
		}

		switch (action) {
			case "moveLeft":
				this.engine.setMoveLeft(true);
				break;
			case "moveRight":
				this.engine.setMoveRight(true);
				break;
			case "softDrop":
				this.engine.setSoftDrop(true);
				break;
			case "hardDrop":
				this.engine.hardDrop();
				break;
			case "rotateCW":
				this.engine.rotateCW();
				break;
			case "rotateCCW":
				this.engine.rotateCCW();
				break;
			case "rotate180":
				this.engine.rotate180();
				break;
			case "hold":
				this.engine.hold();
				break;
			case "restart":
				this.onRestart();
				break;
		}
	};

	private readonly handleKeyUp = (event: KeyboardEvent): void => {
		const action = this.codeToAction.get(event.code);
		if (!action) {
			return;
		}

		switch (action) {
			case "moveLeft":
				this.engine.setMoveLeft(false);
				break;
			case "moveRight":
				this.engine.setMoveRight(false);
				break;
			case "softDrop":
				this.engine.setSoftDrop(false);
				break;
			default:
				break;
		}
	};

	private readonly handleWindowBlur = (): void => {
		this.engine.releaseAllInputs();
	};

	private readonly handleVisibilityChange = (): void => {
		if (document.hidden) {
			this.engine.releaseAllInputs();
		}
	};
}
