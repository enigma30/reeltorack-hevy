import { describe, expect, it } from "vitest";
import { getGymPresetById, PostRoutinesRequestBody } from "@reeltorack/shared";
import {
  computeBridgeRepCeiling,
  evaluatePostWorkoutProgression,
  hevyKgToGymDisplay,
  quantizeLoadToHevyKg
} from "../src/index.js";

describe("@reeltorack/progression Hardware Quantizer & Double Progression", () => {
  it("preserves exact US pound display round-trip through Hevy weight_kg", () => {
    for (const lb of [15, 20, 35, 50, 80, 90, 135, 225]) {
      const q = quantizeLoadToHevyKg({
        rawLoad: lb,
        rawUnit: "lb",
        gymUnitSystem: "lb",
        stepInGymUnit: 5
      });
      expect(q.displayValue).toBe(lb);
      expect(hevyKgToGymDisplay(q.weightKg, "lb", 5)).toBe(lb);
    }
  });

  it("computes dynamic Epley bridge rep ceilings across large 10-lb stack jumps", () => {
    // 80 lb -> 90 lb (+12.5% jump) with base floor 8 reps requires 13 reps before jumping!
    const bridge80To90 = computeBridgeRepCeiling({
      currentDisplayLoad: 80,
      stepInGymUnit: 10,
      baseRepFloor: 8,
      baseRepCeiling: 12
    });
    expect(bridge80To90).toBe(13);

    // 20 lb -> 30 lb (+50% cable lateral raise jump!) caps safely at <=20 reps
    const bridge20To30 = computeBridgeRepCeiling({
      currentDisplayLoad: 20,
      stepInGymUnit: 10,
      baseRepFloor: 10,
      baseRepCeiling: 12
    });
    expect(bridge20To30).toBe(20);
  });

  it("advances micro-reps on 10-lb stacks, levels up pins when bridge is cleared, and strips folder_id on PUT", () => {
    const hotelGym = getGymPresetById("hotel-50lb-10stack");
    const q80 = quantizeLoadToHevyKg({
      rawLoad: 80,
      rawUnit: "lb",
      gymUnitSystem: "lb",
      stepInGymUnit: 10
    });
    const q35 = quantizeLoadToHevyKg({
      rawLoad: 35,
      rawUnit: "lb",
      gymUnitSystem: "lb",
      stepInGymUnit: 5
    });

    const routine: PostRoutinesRequestBody["routine"] = {
      title: "Hotel Push & Complex",
      folder_id: 99,
      notes: "Managed by ReelToRack",
      exercises: [
        {
          exercise_template_id: "94B7239B",
          superset_id: null,
          rest_seconds: 90,
          notes: "🎥 01:10 — Elbows pinned.",
          sets: [
            { type: "normal", weight_kg: q80.weightKg, reps: 10, distance_meters: null, duration_seconds: null, custom_metric: null, rep_range: { start: 8, end: 12 } },
            { type: "normal", weight_kg: q80.weightKg, reps: 10, distance_meters: null, duration_seconds: null, custom_metric: null, rep_range: { start: 8, end: 12 } }
          ]
        },
        {
          exercise_template_id: "custom-bear-complex",
          superset_id: null,
          rest_seconds: 150,
          notes: "[Complex: Deadlift -> Clean -> Push Press]",
          sets: [
            { type: "normal", weight_kg: q35.weightKg, reps: 6, distance_meters: null, duration_seconds: null, custom_metric: null, rep_range: { start: 5, end: 7 } },
            { type: "normal", weight_kg: q35.weightKg, reps: 6, distance_meters: null, duration_seconds: null, custom_metric: null, rep_range: { start: 5, end: 7 } }
          ]
        }
      ]
    };

    const rules = {
      "94B7239B": {
        exerciseTemplateId: "94B7239B",
        exerciseTitle: "Triceps Rope Pushdown",
        stepInGymUnit: 10,
        baseRepFloor: 8,
        baseRepCeiling: 12,
        complexMultiplier: 1
      },
      "custom-bear-complex": {
        exerciseTemplateId: "custom-bear-complex",
        exerciseTitle: "DB Bear Complex",
        stepInGymUnit: 5,
        baseRepFloor: 5,
        baseRepCeiling: 7,
        complexMultiplier: 3,
        maxLoadInGymUnit: 50
      }
    };

    // Session 1: Lifter hits 80 lb x 11, 11 on Pushdown (below 13 bridge) and 35 lb x 7, 7 on Bear Complex (cleared 7 ceiling!)
    const res = evaluatePostWorkoutProgression({
      currentRoutine: routine,
      loggedWorkout: {
        id: "w-1",
        title: "Hotel Push & Complex",
        start_time: "2026-12-22T10:00:00Z",
        end_time: "2026-12-22T10:45:00Z",
        exercises: [
          {
            index: 0,
            title: "Triceps Rope Pushdown",
            exercise_template_id: "94B7239B",
            sets: [
              { index: 0, type: "normal", weight_kg: q80.weightKg, reps: 11 },
              { index: 1, type: "normal", weight_kg: q80.weightKg, reps: 11 }
            ]
          },
          {
            index: 1,
            title: "DB Bear Complex",
            exercise_template_id: "custom-bear-complex",
            sets: [
              { index: 0, type: "normal", weight_kg: q35.weightKg, reps: 7 },
              { index: 1, type: "normal", weight_kg: q35.weightKg, reps: 7 }
            ]
          }
        ]
      },
      rulesByTemplateId: rules,
      gym: hotelGym
    });

    expect(res.updated).toBe(true);
    expect("folder_id" in res.putRoutinePayload.routine).toBe(false);

    // Exercise 0 advances micro-rep target to 12 at 80 lb (since 13 unlocks 90 lb)
    expect(res.decisions[0]?.action).toBe("ADVANCE_REP_TARGET");
    expect(res.decisions[0]?.nextRepTarget).toBe(12);
    expect(res.decisions[0]?.bridgeRepCeiling).toBe(13);

    // Exercise 1 (Bear Complex) levels up from 35 lb -> 40 lb and tracks 3x mechanical tonnage!
    expect(res.decisions[1]?.action).toBe("LEVEL_UP_PIN");
    expect(res.decisions[1]?.nextDisplayLoad).toBe(40);
    expect(res.decisions[1]?.mechanicalTonnageKg).toBeCloseTo(3 * q35.weightKg * 14, 1);
  });
});
