/**
 * Standard Guideline Rotation System (SRS + competitive 180° kicks) & T-Spin detector.
 *
 * Coordinate note:
 * Standard SRS wiki tables use `+y = up`. Because Stacker's board uses `+y = down`
 * (`0` at top buffer, `39` at bottom floor), all vertical kick offsets `dy` below
 * are already converted to board coordinates (`dy < 0` kicks upward, `dy > 0` kicks downward).
 */

import type { CellOffset } from "./pieces";
import type { PieceType, RotationState } from "./types";

export type RotationDirection = "cw" | "ccw" | "180";

type TransitionKey =
	| "0>1"
	| "1>0"
	| "1>2"
	| "2>1"
	| "2>3"
	| "3>2"
	| "3>0"
	| "0>3"
	| "0>2"
	| "2>0"
	| "1>3"
	| "3>1";

/**
 * SRS 90° + SRS+ 180° wall kick table for J, L, S, T, Z pieces (in `+y = down` board coordinates).
 */
const JLSTZ_KICKS: Readonly<Record<TransitionKey, readonly CellOffset[]>> = {
	// 90-degree SRS transitions (5 tests each)
	"0>1": [
		[0, 0],
		[-1, 0],
		[-1, -1],
		[0, 2],
		[-1, 2],
	],
	"1>0": [
		[0, 0],
		[1, 0],
		[1, 1],
		[0, -2],
		[1, -2],
	],
	"1>2": [
		[0, 0],
		[1, 0],
		[1, 1],
		[0, -2],
		[1, -2],
	],
	"2>1": [
		[0, 0],
		[-1, 0],
		[-1, -1],
		[0, 2],
		[-1, 2],
	],
	"2>3": [
		[0, 0],
		[1, 0],
		[1, -1],
		[0, 2],
		[1, 2],
	],
	"3>2": [
		[0, 0],
		[-1, 0],
		[-1, 1],
		[0, -2],
		[-1, -2],
	],
	"3>0": [
		[0, 0],
		[-1, 0],
		[-1, 1],
		[0, -2],
		[-1, -2],
	],
	"0>3": [
		[0, 0],
		[1, 0],
		[1, -1],
		[0, 2],
		[1, 2],
	],
	// 180-degree transitions (6 tests each, competitive SRS+ table)
	"0>2": [
		[0, 0],
		[0, -1],
		[1, -1],
		[-1, -1],
		[1, 0],
		[-1, 0],
	],
	"2>0": [
		[0, 0],
		[0, 1],
		[-1, 1],
		[1, 1],
		[-1, 0],
		[1, 0],
	],
	"1>3": [
		[0, 0],
		[1, 0],
		[1, -2],
		[1, -1],
		[0, -2],
		[0, -1],
	],
	"3>1": [
		[0, 0],
		[-1, 0],
		[-1, -2],
		[-1, -1],
		[0, -2],
		[0, -1],
	],
};

/**
 * SRS 90° + SRS+ 180° wall kick table for the `I` piece (in `+y = down` board coordinates).
 */
const I_KICKS: Readonly<Record<TransitionKey, readonly CellOffset[]>> = {
	"0>1": [
		[0, 0],
		[-2, 0],
		[1, 0],
		[-2, 1],
		[1, -2],
	],
	"1>0": [
		[0, 0],
		[2, 0],
		[-1, 0],
		[2, -1],
		[-1, 2],
	],
	"1>2": [
		[0, 0],
		[-1, 0],
		[2, 0],
		[-1, -2],
		[2, 1],
	],
	"2>1": [
		[0, 0],
		[1, 0],
		[-2, 0],
		[1, 2],
		[-2, -1],
	],
	"2>3": [
		[0, 0],
		[2, 0],
		[-1, 0],
		[2, -1],
		[-1, 2],
	],
	"3>2": [
		[0, 0],
		[-2, 0],
		[1, 0],
		[-2, 1],
		[1, -2],
	],
	"3>0": [
		[0, 0],
		[1, 0],
		[-2, 0],
		[1, 2],
		[-2, -1],
	],
	"0>3": [
		[0, 0],
		[-1, 0],
		[2, 0],
		[-1, -2],
		[2, 1],
	],
	// 180-degree I kicks
	"0>2": [
		[0, 0],
		[0, -1],
		[1, 0],
		[-1, 0],
		[0, 1],
	],
	"2>0": [
		[0, 0],
		[0, 1],
		[-1, 0],
		[1, 0],
		[0, -1],
	],
	"1>3": [
		[0, 0],
		[1, 0],
		[0, -1],
		[0, 1],
		[-1, 0],
	],
	"3>1": [
		[0, 0],
		[-1, 0],
		[0, -1],
		[0, 1],
		[1, 0],
	],
};

const O_KICKS: readonly CellOffset[] = [[0, 0]];

export function getTargetRotation(
	current: RotationState,
	direction: RotationDirection,
): RotationState {
	const delta = direction === "cw" ? 1 : direction === "ccw" ? 3 : 2;
	return ((current + delta) % 4) as RotationState;
}

export function getWallKickOffsets(
	piece: PieceType,
	from: RotationState,
	to: RotationState,
): readonly CellOffset[] {
	if (from === to || piece === "O") {
		return O_KICKS;
	}
	const key = `${from}>${to}` as TransitionKey;
	if (piece === "I") {
		return I_KICKS[key];
	}
	return JLSTZ_KICKS[key];
}

export interface RotationAttemptResult {
	readonly success: boolean;
	readonly x: number;
	readonly y: number;
	readonly rotation: RotationState;
	/** 0-based index of the kick offset that succeeded (`0` = basic rotation without offset, `-1` if failed). */
	readonly kickIndex: number;
}

/**
 * Attempts to rotate a piece using the SRS / 180° wall kick table and a placement predicate.
 */
export function tryRotatePiece(
	piece: PieceType,
	x: number,
	y: number,
	currentRotation: RotationState,
	direction: RotationDirection,
	canPlace: (
		piece: PieceType,
		testX: number,
		testY: number,
		testRotation: RotationState,
	) => boolean,
): RotationAttemptResult {
	const targetRotation = getTargetRotation(currentRotation, direction);
	const kicks = getWallKickOffsets(piece, currentRotation, targetRotation);

	for (let i = 0; i < kicks.length; i++) {
		const [dx, dy] = kicks[i];
		const candidateX = x + dx;
		const candidateY = y + dy;

		if (canPlace(piece, candidateX, candidateY, targetRotation)) {
			return {
				success: true,
				x: candidateX,
				y: candidateY,
				rotation: targetRotation,
				kickIndex: i,
			};
		}
	}

	return {
		success: false,
		x,
		y,
		rotation: currentRotation,
		kickIndex: -1,
	};
}

export type SpinType = "none" | "tspin" | "tspinMini";

/**
 * Front two corner offsets `[dx, dy]` inside the 3x3 T bounding box for each rotation state.
 * The remaining two diagonal corners `(0,0), (2,0), (2,2), (0,2)` are the back corners.
 */
const T_FRONT_CORNERS: Readonly<
	Record<RotationState, readonly [CellOffset, CellOffset]>
> = {
	0: [
		[0, 0],
		[2, 0],
	],
	1: [
		[2, 0],
		[2, 2],
	],
	2: [
		[0, 2],
		[2, 2],
	],
	3: [
		[0, 0],
		[0, 2],
	],
};

const T_ALL_CORNERS: readonly [CellOffset, CellOffset, CellOffset, CellOffset] =
	[
		[0, 0],
		[2, 0],
		[2, 2],
		[0, 2],
	];

/**
 * Guideline 3-Corner T-Spin / T-Spin Mini detection:
 * - Requires piece === "T" and that the last successful action before locking was a rotation.
 * - Counts how many of the 4 diagonal corners around T's center `(x + 1, y + 1)` are occupied
 *   (walls and floor outside the board count as occupied per Guideline).
 * - If >= 3 corners are occupied:
 *   - Full `tspin` when both front corners are occupied OR the rotation used the final SRS TST kick (`kickIndex === 4`).
 *   - Otherwise `tspinMini`.
 */
export function detectTSpin(
	piece: PieceType,
	x: number,
	y: number,
	rotation: RotationState,
	wasLastMoveRotation: boolean,
	lastKickIndex: number,
	isCellBlocked: (boardX: number, boardY: number) => boolean,
): SpinType {
	if (piece !== "T" || !wasLastMoveRotation) {
		return "none";
	}

	let occupiedCorners = 0;
	for (const [dx, dy] of T_ALL_CORNERS) {
		if (isCellBlocked(x + dx, y + dy)) {
			occupiedCorners++;
		}
	}

	if (occupiedCorners < 3) {
		return "none";
	}

	const [frontA, frontB] = T_FRONT_CORNERS[rotation];
	const bothFrontOccupied =
		isCellBlocked(x + frontA[0], y + frontA[1]) &&
		isCellBlocked(x + frontB[0], y + frontB[1]);

	if (bothFrontOccupied || lastKickIndex === 4) {
		return "tspin";
	}

	return "tspinMini";
}
