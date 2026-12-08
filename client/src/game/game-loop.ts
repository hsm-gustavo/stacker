import { ENGINE_TICK_MS } from "#/engine/types";

export interface FixedTimestepLoopOptions {
	/** Invoked once per fixed 60 Hz step (`16.6667ms`). */
	readonly onTick: () => void;
	/** Invoked once per browser animation frame after simulation ticks catch up. */
	readonly onRender: (alpha: number) => void;
	/** Upper bound on accumulated frame delta to prevent spiral-of-death after background tab suspension. */
	readonly maxDeltaMs?: number;
}

/**
 * Decouples the 60 Hz deterministic game simulation from `requestAnimationFrame` display refresh rates
 * (`60 Hz`, `120 Hz`, `144 Hz`, `240 Hz`), per SPEC.md Section 3.
 */
export class FixedTimestepLoop {
	private readonly onTick: () => void;
	private readonly onRender: (alpha: number) => void;
	private readonly maxDeltaMs: number;

	private rafId: number | null = null;
	private running = false;
	private lastTimestampMs: number | null = null;
	private accumulatorMs = 0;

	constructor(options: FixedTimestepLoopOptions) {
		this.onTick = options.onTick;
		this.onRender = options.onRender;
		this.maxDeltaMs = options.maxDeltaMs ?? 100;
	}

	start(): void {
		if (this.running) {
			return;
		}
		this.running = true;
		this.lastTimestampMs = null;
		this.accumulatorMs = 0;
		this.rafId = window.requestAnimationFrame(this.handleFrame);
	}

	stop(): void {
		this.running = false;
		if (this.rafId !== null) {
			window.cancelAnimationFrame(this.rafId);
			this.rafId = null;
		}
		this.lastTimestampMs = null;
		this.accumulatorMs = 0;
	}

	private readonly handleFrame = (timestampMs: number): void => {
		if (!this.running) {
			return;
		}

		if (this.lastTimestampMs === null) {
			this.lastTimestampMs = timestampMs;
		}

		const rawDelta = Math.max(0, timestampMs - this.lastTimestampMs);
		this.lastTimestampMs = timestampMs;

		const clampedDelta = Math.min(rawDelta, this.maxDeltaMs);
		this.accumulatorMs += clampedDelta;

		while (this.accumulatorMs >= ENGINE_TICK_MS) {
			this.onTick();
			this.accumulatorMs -= ENGINE_TICK_MS;
		}

		const alpha = this.accumulatorMs / ENGINE_TICK_MS;
		this.onRender(alpha);

		if (this.running) {
			this.rafId = window.requestAnimationFrame(this.handleFrame);
		}
	};
}
