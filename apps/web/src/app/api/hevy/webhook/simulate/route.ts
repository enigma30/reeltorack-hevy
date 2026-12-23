import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { evaluatePostWorkoutProgression, quantizeLoadToHevyKg } from "@reeltorack/progression";
import { getGymPresetById, HevyWorkout } from "@reeltorack/shared";
import {
  getAuthenticatedSession,
  getStore,
  resolveHevyClientForUser
} from "@/lib/server-env";

/**
 * Interactive Post-Workout Webhook Simulator:
 * Simulates Hevy firing `workout.created` against the selected (or most recent) managed routine,
 * demonstrating 10-lb stack rep-bridge milestones, 3x Bear Complex mechanical tonnage, and 1-Tap Undo!
 */
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      hevyRoutineId?: string;
      scenario?: "bridge_milestone" | "clear_bridge_level_up";
    };
    const scenario = body.scenario ?? "clear_bridge_level_up";

    const store = getStore();
    const session = await getAuthenticatedSession();
    const resolved = await resolveHevyClientForUser(session?.hevyUserId);
    const ownerId = resolved?.hevyUserId ?? "demo-sandbox-user";

    let routines = await store.listManagedRoutines(ownerId);

    // Auto-seed a realistic Hotel 10-lb Stack + Bear Complex routine if user clicks Simulate first!
    if (routines.length === 0) {
      const hotel = getGymPresetById("hotel-50lb-10stack");
      const q30 = quantizeLoadToHevyKg({
        rawLoad: 30,
        rawUnit: "lb",
        gymUnitSystem: "lb",
        stepInGymUnit: 10
      });
      const q40 = quantizeLoadToHevyKg({
        rawLoad: 40,
        rawUnit: "lb",
        gymUnitSystem: "lb",
        stepInGymUnit: 5
      });
      const seededId = `sandbox-routine-${randomUUID().slice(0, 6)}`;
      await store.saveManagedRoutine({
        hevyRoutineId: seededId,
        hevyUserId: ownerId,
        routineTitle: "Hotel Push & DB Bear Complex (Demo)",
        gymProfileId: hotel.id,
        sourceUrl: "https://www.youtube.com/watch?v=science_push_demo",
        currentRoutineBody: {
          title: "Hotel Push & DB Bear Complex (Demo)",
          notes: "Managed by ReelToRack",
          exercises: [
            {
              exercise_template_id: "demo-katana-cable",
              superset_id: null,
              rest_seconds: 90,
              notes: "🎥 04:48 — Cross dual cables behind head; 10-lb stack.",
              sets: [
                { type: "normal", weight_kg: q30.weightKg, reps: 11, distance_meters: null, duration_seconds: null, custom_metric: null, rep_range: { start: 10, end: 15 } },
                { type: "normal", weight_kg: q30.weightKg, reps: 11, distance_meters: null, duration_seconds: null, custom_metric: null, rep_range: { start: 10, end: 15 } },
                { type: "normal", weight_kg: q30.weightKg, reps: 11, distance_meters: null, duration_seconds: null, custom_metric: null, rep_range: { start: 10, end: 15 } }
              ]
            },
            {
              exercise_template_id: "demo-bear-complex",
              superset_id: null,
              rest_seconds: 150,
              notes: "🎥 00:04 — [Complex: DB RDL -> Hang Clean -> Push Press]",
              sets: [
                { type: "normal", weight_kg: q40.weightKg, reps: 6, distance_meters: null, duration_seconds: null, custom_metric: null, rep_range: { start: 5, end: 7 } },
                { type: "normal", weight_kg: q40.weightKg, reps: 6, distance_meters: null, duration_seconds: null, custom_metric: null, rep_range: { start: 5, end: 7 } },
                { type: "normal", weight_kg: q40.weightKg, reps: 6, distance_meters: null, duration_seconds: null, custom_metric: null, rep_range: { start: 5, end: 7 } }
              ]
            }
          ]
        },
        rulesByTemplateId: {
          "demo-katana-cable": {
            exerciseTemplateId: "demo-katana-cable",
            exerciseTitle: "Katana Cable Tricep Extension (10-lb Stack)",
            stepInGymUnit: 10,
            baseRepFloor: 10,
            baseRepCeiling: 14,
            complexMultiplier: 1
          },
          "demo-bear-complex": {
            exerciseTemplateId: "demo-bear-complex",
            exerciseTitle: "DB Bear Complex (3-Lift Chain)",
            stepInGymUnit: 5,
            baseRepFloor: 5,
            baseRepCeiling: 7,
            complexMultiplier: 3,
            maxLoadInGymUnit: 50
          }
        },
        updatedAtIso: new Date().toISOString()
      });
      routines = await store.listManagedRoutines(ownerId);
    }

    const target =
      (body.hevyRoutineId
        ? routines.find((r) => r.hevyRoutineId === body.hevyRoutineId)
        : null) ?? routines[0]!;

    const savedGyms = await store.listGymProfiles(ownerId);
    const gym =
      savedGyms.find((g) => g.id === target.gymProfileId) ??
      getGymPresetById(target.gymProfileId);

    // Synthesize completed sets from current routine targets
    const simulatedWorkoutId = `sim-wk-${randomUUID().slice(0, 8)}`;
    const simulatedWorkout: HevyWorkout = {
      id: simulatedWorkoutId,
      title: target.currentRoutineBody.title,
      routine_id: target.hevyRoutineId,
      start_time: new Date(Date.now() - 45 * 60_000).toISOString(),
      end_time: new Date().toISOString(),
      exercises: target.currentRoutineBody.exercises.map((ex, idx) => {
        const rule = target.rulesByTemplateId[ex.exercise_template_id];
        const workingSets = ex.sets.filter((s) => s.type !== "warmup");
        const weightKg = workingSets[0]?.weight_kg ?? 20;
        const baseTarget = workingSets[0]?.reps ?? rule?.baseRepFloor ?? 10;
        const achievedReps =
          scenario === "clear_bridge_level_up"
            ? Math.max(baseTarget + 4, (rule?.baseRepCeiling ?? 12) + 4, 18)
            : baseTarget + 1;

        return {
          index: idx,
          title: rule?.exerciseTitle ?? `Exercise ${idx + 1}`,
          exercise_template_id: ex.exercise_template_id,
          sets: workingSets.map((_, sIdx) => ({
            index: sIdx,
            type: "normal" as const,
            weight_kg: weightKg,
            reps: rule && rule.complexMultiplier > 1 ? Math.min(8, achievedReps) : achievedReps,
            rpe: 8.5
          }))
        };
      })
    };

    const prog = evaluatePostWorkoutProgression({
      currentRoutine: target.currentRoutineBody,
      loggedWorkout: simulatedWorkout,
      rulesByTemplateId: target.rulesByTemplateId,
      gym
    });

    const nowIso = new Date().toISOString();
    let createdSnapshotId: string | null = null;

    if (prog.updated) {
      createdSnapshotId = `snap-${randomUUID().slice(0, 8)}`;
      await store.saveRoutineSnapshot({
        snapshotId: createdSnapshotId,
        hevyRoutineId: target.hevyRoutineId,
        hevyUserId: ownerId,
        reason: "webhook_progression",
        summary: `Before simulated webhook (${scenario === "clear_bridge_level_up" ? "Pin Level-Up" : "Micro-Rep Bridge"})`,
        previousRoutineBody: {
          title: target.currentRoutineBody.title,
          notes: target.currentRoutineBody.notes ?? null,
          exercises: target.currentRoutineBody.exercises
        },
        createdAtIso: nowIso
      });

      if (resolved && !target.hevyRoutineId.startsWith("sandbox-routine-")) {
        await resolved.client.updateRoutine(target.hevyRoutineId, prog.putRoutinePayload);
      }

      await store.saveManagedRoutine({
        ...target,
        currentRoutineBody: prog.putRoutinePayload.routine,
        updatedAtIso: nowIso
      });
    }

    const receipt = {
      workoutId: simulatedWorkoutId,
      hevyUserId: ownerId,
      hevyRoutineId: target.hevyRoutineId,
      processedAtIso: nowIso,
      changesSummary: prog.decisions.map((d) => d.summary),
      totalMechanicalTonnageKg: prog.totalMechanicalTonnageKg
    };
    await store.saveWebhookReceipt(receipt);

    return NextResponse.json({
      ok: true,
      updated: prog.updated,
      snapshotId: createdSnapshotId,
      decisions: prog.decisions,
      putRoutinePayload: prog.putRoutinePayload,
      receipt
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Webhook simulation failed.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
