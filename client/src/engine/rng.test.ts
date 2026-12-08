import { describe, expect, it } from "vitest";
import { ALL_PIECES, BagGenerator, Mulberry32 } from "./rng";

describe("Mulberry32", () => {
	it("produces identical sequences for identical seeds", () => {
		const rngA = new Mulberry32(0x1234abcd);
		const rngB = new Mulberry32(0x1234abcd);

		for (let i = 0; i < 250; i++) {
			expect(rngA.nextUint32()).toBe(rngB.nextUint32());
		}
	});

	it("diverges for different seeds and keeps floats within [0, 1)", () => {
		const rngA = new Mulberry32(1);
		const rngB = new Mulberry32(2);

		let identicalCount = 0;
		for (let i = 0; i < 100; i++) {
			const a = rngA.nextFloat();
			const b = rngB.nextFloat();
			expect(a).toBeGreaterThanOrEqual(0);
			expect(a).toBeLessThan(1);
			expect(b).toBeGreaterThanOrEqual(0);
			expect(b).toBeLessThan(1);
			if (a === b) {
				identicalCount++;
			}
		}
		expect(identicalCount).toBe(0);
	});

	it("clones mid-stream state accurately", () => {
		const original = new Mulberry32(42);
		for (let i = 0; i < 15; i++) {
			original.nextUint32();
		}

		const cloned = original.clone();
		for (let i = 0; i < 50; i++) {
			expect(cloned.nextUint32()).toBe(original.nextUint32());
		}
	});
});

describe("BagGenerator", () => {
	it("generates identical piece streams for the same seed", () => {
		const bagA = new BagGenerator(987654321);
		const bagB = new BagGenerator(987654321);

		const seqA = Array.from({ length: 140 }, () => bagA.next());
		const seqB = Array.from({ length: 140 }, () => bagB.next());

		expect(seqA).toEqual(seqB);
	});

	it("guarantees every aligned 7-piece batch is a permutation of all 7 pieces", () => {
		const bag = new BagGenerator(20261208);

		for (let batch = 0; batch < 25; batch++) {
			const seen = new Set<string>();
			for (let i = 0; i < 7; i++) {
				seen.add(bag.next());
			}
			expect(seen.size).toBe(ALL_PIECES.length);
			for (const piece of ALL_PIECES) {
				expect(seen.has(piece)).toBe(true);
			}
		}
	});

	it("peeks upcoming pieces without mutating stream order", () => {
		const bag = new BagGenerator(777);
		const preview = bag.peek(5);
		expect(preview).toHaveLength(5);
		expect(bag.peek(5)).toEqual(preview);

		const consumed = Array.from({ length: 5 }, () => bag.next());
		expect(consumed).toEqual(preview);
	});
});
