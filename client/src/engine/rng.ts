import type { PieceType } from "./types";

export const ALL_PIECES: readonly PieceType[] = [
	"I",
	"O",
	"T",
	"S",
	"Z",
	"J",
	"L",
] as const;

/**
 * Deterministic 32-bit PRNG (Mulberry32).
 * Pure TypeScript with serializable state so identical seeds produce identical
 * sequences across clients in 1v1 matches and solo replays.
 */
export class Mulberry32 {
	private state: number;

	constructor(seed: number) {
		this.state = seed >>> 0;
	}

	/** Current internal uint32 state (useful for snapshots/cloning). */
	getState(): number {
		return this.state >>> 0;
	}

	/** Creates an independent clone at the exact current PRNG step. */
	clone(): Mulberry32 {
		return new Mulberry32(this.state);
	}

	/** Returns the next deterministic unsigned 32-bit integer. */
	nextUint32(): number {
		this.state = (this.state + 0x6d2b79f5) >>> 0;
		let t = this.state;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return (t ^ (t >>> 14)) >>> 0;
	}

	/** Returns a deterministic float in [0, 1). */
	nextFloat(): number {
		return this.nextUint32() / 4294967296;
	}

	/** Returns a deterministic integer in [0, maxExclusive). */
	nextInt(maxExclusive: number): number {
		if (!Number.isInteger(maxExclusive) || maxExclusive <= 0) {
			throw new RangeError(
				`maxExclusive must be a positive integer, got ${maxExclusive}`,
			);
		}
		return Math.floor(this.nextFloat() * maxExclusive);
	}
}

/**
 * Deterministic 7-Bag piece generator powered by Mulberry32.
 * Deals batches of all 7 tetrominoes shuffled with Fisher-Yates.
 */
export class BagGenerator {
	private readonly rng: Mulberry32;
	private readonly queue: PieceType[];

	constructor(
		seed: number,
		existingRng?: Mulberry32,
		initialQueue?: PieceType[],
	) {
		this.rng = existingRng ? existingRng.clone() : new Mulberry32(seed);
		this.queue = initialQueue ? [...initialQueue] : [];
		this.ensureCapacity(14);
	}

	/** Consumes and returns the next piece in the stream. */
	next(): PieceType {
		this.ensureCapacity(7);
		const piece = this.queue.shift();
		if (!piece) {
			throw new Error("BagGenerator queue unexpectedly empty");
		}
		this.ensureCapacity(7);
		return piece;
	}

	/** Peeks at the upcoming `count` pieces without advancing the stream. */
	peek(count: number): PieceType[] {
		if (count <= 0) {
			return [];
		}
		this.ensureCapacity(count);
		return this.queue.slice(0, count);
	}

	/** Clones the generator state (both buffered queue and internal PRNG). */
	clone(): BagGenerator {
		return new BagGenerator(0, this.rng, this.queue);
	}

	private ensureCapacity(minLength: number): void {
		while (this.queue.length < minLength) {
			this.refillBag();
		}
	}

	private refillBag(): void {
		const bag: PieceType[] = [...ALL_PIECES];
		for (let i = bag.length - 1; i > 0; i--) {
			const j = this.rng.nextInt(i + 1);
			const tmp = bag[i];
			bag[i] = bag[j];
			bag[j] = tmp;
		}
		this.queue.push(...bag);
	}
}
