import type { SpinKind } from "./types";

export interface AttackCalculationInput {
	readonly linesCleared: number;
	readonly spin: SpinKind;
	/** Whether the player already had Back-to-Back active PRIOR to this line clear. */
	readonly previousBackToBack: boolean;
	/** Consecutive clear streak index (`0` on first clear, `1` on 2nd consecutive clear, etc.). */
	readonly combo: number;
}

export interface AttackCalculationResult {
	readonly attackLines: number;
	readonly nextBackToBack: boolean;
	/** True when this clear benefited from an already-active B2B chain (`+1` garbage). */
	readonly backToBackBonusApplied: boolean;
	readonly label: string;
}

/**
 * Progressive combo bonus table starting from the 2nd consecutive clear (`combo >= 1`),
 * matching SPEC.md Section 3 ("Combo: bônus progressivo a partir do 2º combo consecutivo").
 *
 * Streak 1 (`combo = 0`): +0
 * Streak 2 (`combo = 1`): +1
 * Streak 3–4 (`combo = 2..3`): +1
 * Streak 5–6 (`combo = 4..5`): +2
 * Streak 7–8 (`combo = 6..7`): +3
 * Streak 9–11 (`combo = 8..10`): +4
 * Streak 12+ (`combo >= 11`): +5
 */
const COMBO_BONUS_TABLE = [0, 1, 1, 1, 2, 2, 3, 3, 4, 4, 4, 5] as const;

export function getComboBonus(combo: number): number {
	if (combo <= 0) {
		return 0;
	}
	const clamped = Math.min(combo, COMBO_BONUS_TABLE.length - 1);
	return COMBO_BONUS_TABLE[clamped];
}

/**
 * Computes competitive 1v1 garbage output, Back-to-Back state transition, and HUD/canvas label
 * according to SPEC.md Section 3:
 * - Single: 0 | Double: 1 | Triple: 2 | Quad: 4
 * - Spin (T-Spin): Mini = 0, Single = 2, Double = 4, Triple = 6
 * - Back-to-Back (consecutive Quad or Spin clear): +1
 * - Combo: progressive bonus starting at the 2nd consecutive clear (`combo >= 1`)
 */
export function calculateAttack(
	input: AttackCalculationInput,
): AttackCalculationResult {
	const { linesCleared, spin, previousBackToBack, combo } = input;

	if (linesCleared <= 0) {
		return {
			attackLines: 0,
			nextBackToBack: previousBackToBack,
			backToBackBonusApplied: false,
			label:
				spin === "tspin" ? "T-SPIN" : spin === "tspinMini" ? "T-SPIN MINI" : "",
		};
	}

	let baseAttack = 0;
	let qualifiesForB2B = false;
	let label = "";

	if (spin === "tspin") {
		qualifiesForB2B = true;
		if (linesCleared === 1) {
			baseAttack = 2;
			label = "T-SPIN SINGLE";
		} else if (linesCleared === 2) {
			baseAttack = 4;
			label = "T-SPIN DOUBLE";
		} else {
			baseAttack = 6;
			label = "T-SPIN TRIPLE";
		}
	} else if (spin === "tspinMini") {
		qualifiesForB2B = true;
		baseAttack = linesCleared >= 2 ? 1 : 0;
		label = linesCleared >= 2 ? "T-SPIN MINI DOUBLE" : "T-SPIN MINI";
	} else {
		if (linesCleared === 1) {
			baseAttack = 0;
			label = "SINGLE";
		} else if (linesCleared === 2) {
			baseAttack = 1;
			label = "DOUBLE";
		} else if (linesCleared === 3) {
			baseAttack = 2;
			label = "TRIPLE";
		} else {
			baseAttack = 4;
			qualifiesForB2B = true;
			label = "QUAD";
		}
	}

	const backToBackBonusApplied = qualifiesForB2B && previousBackToBack;
	const b2bBonus = backToBackBonusApplied ? 1 : 0;
	const comboBonus = getComboBonus(combo);

	return {
		attackLines: baseAttack + b2bBonus + comboBonus,
		nextBackToBack: qualifiesForB2B,
		backToBackBonusApplied,
		label,
	};
}
