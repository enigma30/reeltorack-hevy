export const LB_TO_KG = 0.45359237;
export const KG_TO_LB = 2.20462262;

export interface QuantizeInput {
  rawLoad: number;
  rawUnit: "lb" | "kg";
  gymUnitSystem: "lb" | "kg";
  stepInGymUnit: number;
  minInGymUnit?: number;
  maxInGymUnit?: number;
}

export interface QuantizedLoad {
  displayValue: number;
  displayUnit: "lb" | "kg";
  weightKg: number;
}

/**
 * Quantizes a target load to real gym hardware increments FIRST in the gym's native unit
 * (lb or kg), then converts cleanly to Hevy's required metric weight_kg (PROGRESSION.md Sec 3).
 */
export function quantizeLoadToHevyKg(input: QuantizeInput): QuantizedLoad {
  const step = input.stepInGymUnit > 0 ? input.stepInGymUnit : input.gymUnitSystem === "lb" ? 5 : 2.5;
  const minVal = input.minInGymUnit ?? step;
  const maxVal = input.maxInGymUnit ?? 2000;

  const inGymUnit =
    input.rawUnit === input.gymUnitSystem
      ? input.rawLoad
      : input.gymUnitSystem === "lb"
        ? input.rawLoad * KG_TO_LB
        : input.rawLoad * LB_TO_KG;

  let snapped = Math.round(inGymUnit / step) * step;
  snapped = Math.max(minVal, Math.min(maxVal, Number(snapped.toFixed(2))));

  const weightKg =
    input.gymUnitSystem === "kg"
      ? Number(snapped.toFixed(2))
      : Number((snapped * LB_TO_KG).toFixed(2));

  return {
    displayValue: snapped,
    displayUnit: input.gymUnitSystem,
    weightKg
  };
}

export function hevyKgToGymDisplay(
  weightKg: number,
  gymUnitSystem: "lb" | "kg",
  stepInGymUnit = gymUnitSystem === "lb" ? 5 : 2.5
): number {
  if (gymUnitSystem === "kg") {
    return Number(weightKg.toFixed(2));
  }
  const rawLb = weightKg * KG_TO_LB;
  // Snap tiny floating-point conversion drift (e.g. 79.999 -> 80) when within 0.15 lb of a pin
  const nearestStep = Math.round(rawLb / stepInGymUnit) * stepInGymUnit;
  if (Math.abs(rawLb - nearestStep) <= 0.25) {
    return Number(nearestStep.toFixed(2));
  }
  return Number(rawLb.toFixed(1));
}
