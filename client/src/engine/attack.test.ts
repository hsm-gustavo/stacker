import { describe, expect, it } from "vitest";
import { calculateAttack, getComboBonus } from "./attack";

describe("Attack, Back-to-Back & Combo calculator", () => {
	it("follows SPEC.md base garbage values for standard clears", () => {
		expect(
			calculateAttack({
				linesCleared: 1,
				spin: "none",
				previousBackToBack: false,
				combo: 0,
			}),
		).toMatchObject({ attackLines: 0, nextBackToBack: false, label: "SINGLE" });

		expect(
			calculateAttack({
				linesCleared: 2,
				spin: "none",
				previousBackToBack: false,
				combo: 0,
			}),
		).toMatchObject({ attackLines: 1, nextBackToBack: false, label: "DOUBLE" });

		expect(
			calculateAttack({
				linesCleared: 3,
				spin: "none",
				previousBackToBack: false,
				combo: 0,
			}),
		).toMatchObject({ attackLines: 2, nextBackToBack: false, label: "TRIPLE" });

		expect(
			calculateAttack({
				linesCleared: 4,
				spin: "none",
				previousBackToBack: false,
				combo: 0,
			}),
		).toMatchObject({ attackLines: 4, nextBackToBack: true, label: "QUAD" });
	});

	it("follows SPEC.md base garbage values for T-Spin clears", () => {
		expect(
			calculateAttack({
				linesCleared: 1,
				spin: "tspinMini",
				previousBackToBack: false,
				combo: 0,
			}).attackLines,
		).toBe(0);

		expect(
			calculateAttack({
				linesCleared: 1,
				spin: "tspin",
				previousBackToBack: false,
				combo: 0,
			}).attackLines,
		).toBe(2);

		expect(
			calculateAttack({
				linesCleared: 2,
				spin: "tspin",
				previousBackToBack: false,
				combo: 0,
			}).attackLines,
		).toBe(4);

		expect(
			calculateAttack({
				linesCleared: 3,
				spin: "tspin",
				previousBackToBack: false,
				combo: 0,
			}).attackLines,
		).toBe(6);
	});

	it("adds +1 Back-to-Back bonus on consecutive Quads/Spins and breaks B2B on Single/Double/Triple", () => {
		// Consecutive Quad -> 4 + 1 = 5
		const b2bQuad = calculateAttack({
			linesCleared: 4,
			spin: "none",
			previousBackToBack: true,
			combo: 0,
		});
		expect(b2bQuad.attackLines).toBe(5);
		expect(b2bQuad.backToBackBonusApplied).toBe(true);
		expect(b2bQuad.nextBackToBack).toBe(true);

		// Normal Double breaks B2B without getting B2B bonus
		const normalDouble = calculateAttack({
			linesCleared: 2,
			spin: "none",
			previousBackToBack: true,
			combo: 0,
		});
		expect(normalDouble.attackLines).toBe(1);
		expect(normalDouble.backToBackBonusApplied).toBe(false);
		expect(normalDouble.nextBackToBack).toBe(false);
	});

	it("applies progressive combo bonus starting from the 2nd consecutive clear (combo >= 1)", () => {
		expect(getComboBonus(0)).toBe(0);
		expect(getComboBonus(1)).toBe(1);
		expect(getComboBonus(4)).toBe(2);
		expect(getComboBonus(6)).toBe(3);
		expect(getComboBonus(8)).toBe(4);
		expect(getComboBonus(12)).toBe(5);
	});
});
