import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  parseHevyWebhookPayload,
  verifyHevyWebhookSignature
} from "@reeltorack/hevy-client";
import { evaluatePostWorkoutProgression } from "@reeltorack/progression";
import { getGymPresetById } from "@reeltorack/shared";
import { getStore, resolveHevyClientForUser } from "@/lib/server-env";

export async function POST(req: NextRequest) {
  const rawBody = await req.text();
  // Per developers.hevy.com docs, OAuth app webhooks sign Hevy-Signature using HEVY_CLIENT_SECRET
  const webhookSecret =
    process.env.HEVY_WEBHOOK_SECRET?.trim() || process.env.HEVY_CLIENT_SECRET?.trim() || "";
  const sigHeader = req.headers.get("hevy-signature");

  if (
    !webhookSecret ||
    !verifyHevyWebhookSignature({
      rawBody,
      signatureHeader: sigHeader,
      webhookSecret
    })
  ) {
    return NextResponse.json({ error: "Invalid Hevy-Signature." }, { status: 401 });
  }

  try {
    const parsedEvent = parseHevyWebhookPayload(JSON.parse(rawBody));
    const store = getStore();

    // Idempotency guard
    const existingReceipt = await store.getWebhookReceipt(parsedEvent.workoutId);
    if (existingReceipt) {
      return NextResponse.json({ ok: true, deduplicated: true, receipt: existingReceipt });
    }

    const resolved = await resolveHevyClientForUser(parsedEvent.hevyUserId);
    if (!resolved) {
      return NextResponse.json({ ok: true, ignored: "No stored token for user_id." });
    }

    const workout = await resolved.client.getWorkout(parsedEvent.workoutId);
    const managedList = await store.listManagedRoutines(resolved.hevyUserId);
    const targetManaged =
      (workout.routine_id
        ? managedList.find((r) => r.hevyRoutineId === workout.routine_id)
        : null) ??
      managedList.find((r) =>
        r.currentRoutineBody.exercises.some((ex) =>
          workout.exercises.some((wEx) => wEx.exercise_template_id === ex.exercise_template_id)
        )
      );

    if (!targetManaged) {
      return NextResponse.json({ ok: true, ignored: "Workout does not match a managed routine." });
    }

    const savedGyms = await store.listGymProfiles(resolved.hevyUserId);
    const gym =
      savedGyms.find((g) => g.id === targetManaged.gymProfileId) ??
      getGymPresetById(targetManaged.gymProfileId);

    const prog = evaluatePostWorkoutProgression({
      currentRoutine: targetManaged.currentRoutineBody,
      loggedWorkout: workout,
      rulesByTemplateId: targetManaged.rulesByTemplateId,
      gym
    });

    const nowIso = new Date().toISOString();
    if (prog.updated) {
      await store.saveRoutineSnapshot({
        snapshotId: `snap-${randomUUID().slice(0, 8)}`,
        hevyRoutineId: targetManaged.hevyRoutineId,
        hevyUserId: resolved.hevyUserId,
        reason: "webhook_progression",
        summary: `Pre-webhook backup before ${workout.title}`,
        previousRoutineBody: {
          title: targetManaged.currentRoutineBody.title,
          notes: targetManaged.currentRoutineBody.notes ?? null,
          exercises: targetManaged.currentRoutineBody.exercises
        },
        createdAtIso: nowIso
      });

      await resolved.client.updateRoutine(targetManaged.hevyRoutineId, prog.putRoutinePayload);
      await store.saveManagedRoutine({
        ...targetManaged,
        currentRoutineBody: prog.putRoutinePayload.routine,
        updatedAtIso: nowIso
      });
    }

    const receipt = {
      workoutId: workout.id,
      hevyUserId: resolved.hevyUserId,
      hevyRoutineId: targetManaged.hevyRoutineId,
      processedAtIso: nowIso,
      changesSummary: prog.decisions.map((d) => d.summary),
      totalMechanicalTonnageKg: prog.totalMechanicalTonnageKg
    };
    await store.saveWebhookReceipt(receipt);

    return NextResponse.json({ ok: true, updated: prog.updated, receipt });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Webhook processing failed.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
