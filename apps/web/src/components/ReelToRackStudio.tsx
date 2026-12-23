"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  BRAND,
  CompiledRoutinePlan,
  GYM_PRESETS,
  GymProfile,
  HEVY_FREE_TIER_CUSTOM_EXERCISE_LIMIT,
  HEVY_MAX_SETS_PER_ROUTINE,
  VideoWorkoutExtract
} from "@reeltorack/shared";

interface DemoScenarioMeta {
  id: string;
  badge: string;
  title: string;
  subtitle: string;
  recommendedGymPresetId: string;
}

interface ExistingHevyRoutineSummary {
  id: string;
  title: string;
  exerciseCount: number;
  totalSets?: number;
  updatedAt: string | null;
}

interface StoredSnapshotItem {
  snapshotId: string;
  hevyRoutineId: string;
  reason: string;
  summary: string;
  previousRoutineBody?: unknown;
  createdAtIso: string;
}

interface SessionState {
  connected: boolean;
  authMode: "hevy_oauth" | "dev_api_key" | "sandbox_demo";
  hevyUserId: string | null;
  username: string | null;
  oauthConfigured: boolean;
  serverGeminiConfigured: boolean;
  costShield: {
    maxDailyServerCalls: number;
    maxDailyUserCalls: number;
    remainingGlobalCalls: number;
    remainingUserCalls: number;
  };
  gyms: GymProfile[];
  existingHevyRoutines?: ExistingHevyRoutineSummary[];
  managedRoutines: Array<{
    hevyRoutineId: string;
    routineTitle: string;
    gymProfileId: string;
    updatedAtIso: string;
  }>;
  snapshots: StoredSnapshotItem[];
  webhookReceipts: Array<{
    workoutId: string;
    processedAtIso: string;
    changesSummary: string[];
    totalMechanicalTonnageKg: number;
  }>;
}

const BYOK_STORAGE_KEY = "rtr_byok_gemini_key_session";

const HARDWARE_LABELS: Array<{
  key: keyof GymProfile["specificHardware"];
  label: string;
}> = [
  { key: "barbell_olympic", label: "Olympic Barbell (45 lb)" },
  { key: "ez_curl_bar", label: "EZ Zig-Zag Curl Bar" },
  { key: "dual_adjustable_cable", label: "Dual Adjustable Cable" },
  { key: "smith_machine", label: "Smith Machine" },
  { key: "hack_or_pendulum_squat", label: "Pendulum / Hack Squat" },
  { key: "leg_press", label: "Leg Press" },
  { key: "leg_extension_curl", label: "Leg Extension / Curl" },
  { key: "pec_deck_fly", label: "Pec Deck / Rear Delt" },
  { key: "lat_pulldown_station", label: "Lat Pulldown Station" },
  { key: "seated_row_cable", label: "Seated Cable Row" },
  { key: "pullup_bar", label: "Pull-Up Bar" },
  { key: "adjustable_bench", label: "Adjustable Incline Bench" }
];

export function ReelToRackStudio(props: {
  demoScenarios: DemoScenarioMeta[];
  initialScenarioId: string;
  initialGym: GymProfile;
  initialAgenticSteps: string[];
  initialExtract: VideoWorkoutExtract;
  initialPlan: CompiledRoutinePlan;
}) {
  const [activeTab, setActiveTab] = useState<"studio" | "gyms" | "autopilot">("studio");
  const [gyms, setGyms] = useState<GymProfile[]>([...GYM_PRESETS]);
  const [activeGym, setActiveGym] = useState<GymProfile>(props.initialGym);
  const [selectedDemoId, setSelectedDemoId] = useState<string | null>(props.initialScenarioId);
  const [videoUrlInput, setVideoUrlInput] = useState<string>("");
  const [extract, setExtract] = useState<VideoWorkoutExtract>(props.initialExtract);
  const [plan, setPlan] = useState<CompiledRoutinePlan>(props.initialPlan);
  const [agenticSteps, setAgenticSteps] = useState<string[]>(props.initialAgenticSteps);
  const [slotOverrides, setSlotOverrides] = useState<
    Record<number, "CUSTOM_MINT" | "NATIVE_FALLBACK">
  >({});
  const [skipSwapSlots, setSkipSwapSlots] = useState<number[]>([]);
  const [socialClipPrompt, setSocialClipPrompt] = useState<{
    platform: string;
    normalizedUrl: string;
    captionHint: string | null;
    reason: string;
  } | null>(null);

  const [byokKey, setByokKey] = useState<string>("");
  const [showByokModal, setShowByokModal] = useState<boolean>(false);
  const [showPayloadInspector, setShowPayloadInspector] = useState<boolean>(false);
  const [busyMessage, setBusyMessage] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [successBanner, setSuccessBanner] = useState<{
    message: string;
    hevyDeepLink?: string;
  } | null>(null);
  const [sessionState, setSessionState] = useState<SessionState | null>(null);
  const [selectedSyncAction, setSelectedSyncAction] = useState<string>("create");
  const [useShortNames, setUseShortNames] = useState<boolean>(true);
  const [customRoutineTitle, setCustomRoutineTitle] = useState<string>(
    props.initialPlan.hevyPostRoutinePayload.routine.title
  );
  const [captionFlowInput, setCaptionFlowInput] = useState<string>("");
  const [routineLimitPrompt, setRoutineLimitPrompt] = useState<{
    message: string;
    routines: ExistingHevyRoutineSummary[];
  } | null>(null);
  const [localSnapshots, setLocalSnapshots] = useState<StoredSnapshotItem[]>([]);

  const workoutClipInputRef = useRef<HTMLInputElement | null>(null);
  const gymVideoInputRef = useRef<HTMLInputElement | null>(null);

  const refreshSession = useCallback(async () => {
    const res = await fetch("/api/session");
    if (!res.ok) return;
    const data = (await res.json()) as SessionState;
    setSessionState(data);
    if (data.gyms?.length) {
      setGyms(data.gyms);
    }
  }, []);

  useEffect(() => {
    const savedKey = window.sessionStorage.getItem(BYOK_STORAGE_KEY) ?? "";
    if (savedKey) setByokKey(savedKey);
    try {
      const savedLocal = window.localStorage.getItem(BRAND.localStorageKey);
      if (savedLocal) {
        const parsed = JSON.parse(savedLocal) as { snapshots?: StoredSnapshotItem[] };
        if (Array.isArray(parsed.snapshots)) {
          setLocalSnapshots(parsed.snapshots);
        }
      }
    } catch {
      // Ignore malformed localStorage
    }
    void refreshSession();

    const params = new URLSearchParams(window.location.search);
    const sharedUrl = params.get("sharedUrl");
    if (sharedUrl) {
      setVideoUrlInput(sharedUrl);
    }
    const hevyStatus = params.get("hevy");
    if (hevyStatus === "connected") {
      setSuccessBanner({
        message: "Connected to Hevy OAuth! Your routines & custom exercises now sync directly to your Hevy app."
      });
    } else if (hevyStatus === "missing_oauth_config") {
      setErrorBanner(
        "HEVY_CLIENT_ID / HEVY_CLIENT_SECRET are not in .env.local yet. Add them to enable live OAuth login (Preview Sandbox works right away!)."
      );
    } else if (hevyStatus === "token_exchange_failed" || hevyStatus === "oauth_state_error") {
      setErrorBanner(
        "Hevy OAuth authorization expired or could not complete. Click 'Connect with Hevy (OAuth)' in the top-right corner to sign in again."
      );
    }
  }, [refreshSession]);

  const buildHeaders = useCallback(
    (json = true): Record<string, string> => {
      const h: Record<string, string> = {};
      if (json) h["Content-Type"] = "application/json";
      if (byokKey.trim()) h["x-gemini-key"] = byokKey.trim();
      const params = new URLSearchParams(window.location.search);
      const access = params.get("access");
      if (access) h["x-access-code"] = access;
      return h;
    },
    [byokKey]
  );

  const recompileDeterministic = useCallback(
    async (
      nextExtract: VideoWorkoutExtract,
      nextGym: GymProfile,
      nextOverrides: Record<number, "CUSTOM_MINT" | "NATIVE_FALLBACK">,
      nextSkips: number[],
      nextShortNames: boolean = useShortNames
    ) => {
      const res = await fetch("/api/routines/compile", {
        method: "POST",
        headers: buildHeaders(true),
        body: JSON.stringify({
          extract: nextExtract,
          gymProfile: nextGym,
          slotResolutionOverrides: nextOverrides,
          skipGymAdaptationSlots: nextSkips,
          useShortNames: nextShortNames
        })
      });
      const data = (await res.json()) as { plan?: CompiledRoutinePlan; error?: string };
      if (res.ok && data.plan) {
        setPlan(data.plan);
        setCustomRoutineTitle(data.plan.hevyPostRoutinePayload.routine.title);
      } else if (data.error) {
        setErrorBanner(data.error);
      }
    },
    [buildHeaders, useShortNames]
  );

  const handleSelectGym = async (gymId: string) => {
    const found = gyms.find((g) => g.id === gymId) ?? GYM_PRESETS[0]!;
    setActiveGym(found);
    setSuccessBanner(null);
    await recompileDeterministic(extract, found, slotOverrides, skipSwapSlots);
  };

  const handleLoadDemoScenario = async (scenario: DemoScenarioMeta) => {
    setErrorBanner(null);
    setSuccessBanner(null);
    setSocialClipPrompt(null);
    setSelectedDemoId(scenario.id);
    setSlotOverrides({});
    setSkipSwapSlots([]);

    const targetGym =
      gyms.find((g) => g.id === scenario.recommendedGymPresetId) ?? activeGym;
    setActiveGym(targetGym);
    setBusyMessage("Compiling sample workout video with Gemini 4 blueprint...");

    try {
      const res = await fetch("/api/video/extract", {
        method: "POST",
        headers: buildHeaders(true),
        body: JSON.stringify({
          demoScenarioId: scenario.id,
          gymProfile: targetGym
        })
      });
      const data = (await res.json()) as {
        extract?: VideoWorkoutExtract;
        plan?: CompiledRoutinePlan;
        agenticSteps?: string[];
        error?: string;
      };
      if (res.ok && data.extract && data.plan) {
        setExtract(data.extract);
        setPlan(data.plan);
        setCustomRoutineTitle(data.plan.hevyPostRoutinePayload.routine.title);
        setAgenticSteps(data.agenticSteps ?? []);
      } else {
        setErrorBanner(data.error ?? "Failed to load demo scenario.");
      }
    } finally {
      setBusyMessage(null);
    }
  };

  const handleExtractFromUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!videoUrlInput.trim()) return;
    setErrorBanner(null);
    setSuccessBanner(null);
    setSocialClipPrompt(null);
    setSelectedDemoId(null);
    setSlotOverrides({});
    setSkipSwapSlots([]);
    setBusyMessage("Gemini 4 Hydrogen analyzing workout video frames & coaching audio...");

    try {
      const res = await fetch("/api/video/extract", {
        method: "POST",
        headers: buildHeaders(true),
        body: JSON.stringify({
          url: videoUrlInput.trim(),
          gymProfile: activeGym,
          useShortNames
        })
      });
      const data = (await res.json()) as {
        status?: string;
        extract?: VideoWorkoutExtract;
        plan?: CompiledRoutinePlan;
        agenticSteps?: string[];
        platform?: string;
        normalizedUrl?: string;
        captionHint?: string | null;
        reason?: string;
        error?: string;
      };

      if (data.status === "NEEDS_CLIP_UPLOAD") {
        setSocialClipPrompt({
          platform: data.platform ?? "instagram_reel",
          normalizedUrl: data.normalizedUrl ?? videoUrlInput.trim(),
          captionHint: data.captionHint ?? null,
          reason:
            data.reason ??
            "Drop the saved video clip below for direct Gemini 4 Files API visual analysis."
        });
        return;
      }

      if (!res.ok || !data.extract || !data.plan) {
        setErrorBanner(data.error ?? "Could not extract workout from URL.");
        return;
      }

      setExtract(data.extract);
      setPlan(data.plan);
      setCustomRoutineTitle(data.plan.hevyPostRoutinePayload.routine.title);
      setAgenticSteps(data.agenticSteps ?? []);
      void refreshSession();
    } finally {
      setBusyMessage(null);
    }
  };

  const handleExtractFromCaptionFlow = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!captionFlowInput.trim()) return;
    setErrorBanner(null);
    setSuccessBanner(null);
    setSelectedDemoId(null);
    setSlotOverrides({});
    setSkipSwapSlots([]);
    setBusyMessage("Compiling Reel movement flow & short custom exercise names...");

    try {
      const res = await fetch("/api/video/extract", {
        method: "POST",
        headers: buildHeaders(true),
        body: JSON.stringify({
          textPrompt: captionFlowInput.trim(),
          sourceUrl: socialClipPrompt?.normalizedUrl ?? null,
          sourcePlatform:
            (socialClipPrompt?.platform as "instagram_reel" | "tiktok") ?? "instagram_reel",
          gymProfile: activeGym,
          useShortNames
        })
      });
      const data = (await res.json()) as {
        extract?: VideoWorkoutExtract;
        plan?: CompiledRoutinePlan;
        agenticSteps?: string[];
        error?: string;
      };
      if (!res.ok || !data.extract || !data.plan) {
        setErrorBanner(data.error ?? "Failed to compile Reel exercises.");
        return;
      }
      setSocialClipPrompt(null);
      setExtract(data.extract);
      setPlan(data.plan);
      setCustomRoutineTitle(data.plan.hevyPostRoutinePayload.routine.title);
      setAgenticSteps(data.agenticSteps ?? []);
      void refreshSession();
    } finally {
      setBusyMessage(null);
    }
  };

  const handleUploadWorkoutClip = async (file: File) => {
    setErrorBanner(null);
    setSuccessBanner(null);
    setSelectedDemoId(null);
    setSlotOverrides({});
    setSkipSwapSlots([]);
    setBusyMessage(`Uploading "${file.name}" to Gemini 4 Files API & extracting lifts...`);

    try {
      const form = new FormData();
      form.append("file", file);
      form.append("gymProfile", JSON.stringify(activeGym));
      if (socialClipPrompt?.captionHint) {
        form.append("captionHint", socialClipPrompt.captionHint);
      }
      if (socialClipPrompt?.normalizedUrl) {
        form.append("sourceUrl", socialClipPrompt.normalizedUrl);
        form.append("sourcePlatform", socialClipPrompt.platform);
      }

      const res = await fetch("/api/video/extract", {
        method: "POST",
        headers: buildHeaders(false),
        body: form
      });
      const data = (await res.json()) as {
        extract?: VideoWorkoutExtract;
        plan?: CompiledRoutinePlan;
        agenticSteps?: string[];
        error?: string;
      };
      if (!res.ok || !data.extract || !data.plan) {
        setErrorBanner(data.error ?? "Failed to analyze uploaded workout video.");
        return;
      }
      setSocialClipPrompt(null);
      setExtract(data.extract);
      setPlan(data.plan);
      setCustomRoutineTitle(data.plan.hevyPostRoutinePayload.routine.title);
      setAgenticSteps(data.agenticSteps ?? []);
      void refreshSession();
    } finally {
      setBusyMessage(null);
    }
  };

  const handleToggleSlotCustomResolution = async (
    slotIndex: number,
    currentResolution: "NATIVE_MATCH" | "CUSTOM_MINT" | "NATIVE_FALLBACK"
  ) => {
    const nextMode: "CUSTOM_MINT" | "NATIVE_FALLBACK" =
      currentResolution === "CUSTOM_MINT" ? "NATIVE_FALLBACK" : "CUSTOM_MINT";
    const nextOverrides: Record<number, "CUSTOM_MINT" | "NATIVE_FALLBACK"> = {
      ...slotOverrides,
      [slotIndex]: nextMode
    };
    setSlotOverrides(nextOverrides);
    await recompileDeterministic(extract, activeGym, nextOverrides, skipSwapSlots);
  };

  const handleToggleSkipGymSwap = async (slotIndex: number) => {
    const exists = skipSwapSlots.includes(slotIndex);
    const nextSkips = exists
      ? skipSwapSlots.filter((idx) => idx !== slotIndex)
      : [...skipSwapSlots, slotIndex];
    setSkipSwapSlots(nextSkips);
    await recompileDeterministic(extract, activeGym, slotOverrides, nextSkips);
  };

  const persistLocalSnapshot = useCallback((snap: StoredSnapshotItem) => {
    setLocalSnapshots((prev) => {
      const next = [snap, ...prev.filter((s) => s.snapshotId !== snap.snapshotId)].slice(0, 25);
      try {
        window.localStorage.setItem(
          BRAND.localStorageKey,
          JSON.stringify({ snapshots: next })
        );
      } catch {
        // Ignore storage quota errors
      }
      return next;
    });
  }, []);

  const handleSyncToHevy = async (overrideAction?: {
    mode: "create" | "append" | "replace";
    targetRoutineId?: string | null;
  }) => {
    setErrorBanner(null);
    setSuccessBanner(null);

    let syncMode: "create" | "append" | "replace" = "create";
    let targetRoutineId: string | null = null;

    if (overrideAction) {
      syncMode = overrideAction.mode;
      targetRoutineId = overrideAction.targetRoutineId ?? null;
    } else if (selectedSyncAction.startsWith("append:")) {
      syncMode = "append";
      targetRoutineId = selectedSyncAction.slice("append:".length);
    } else if (selectedSyncAction.startsWith("replace:")) {
      syncMode = "replace";
      targetRoutineId = selectedSyncAction.slice("replace:".length);
    }

    setBusyMessage(
      syncMode === "append"
        ? "Backing up existing Hevy routine & appending new exercises while keeping previous exercises..."
        : syncMode === "replace"
          ? "Backing up existing Hevy routine & replacing slot via PUT /v1/routines/{id}..."
          : "Syncing Custom Exercises & Playable Routine to Hevy..."
    );

    try {
      const res = await fetch("/api/hevy/routines/sync", {
        method: "POST",
        headers: buildHeaders(true),
        body: JSON.stringify({
          extract,
          gymProfile: activeGym,
          slotResolutionOverrides: slotOverrides,
          skipGymAdaptationSlots: skipSwapSlots,
          syncMode,
          targetRoutineId,
          useShortNames,
          customRoutineTitle: customRoutineTitle.trim() || null
        })
      });
      const data = (await res.json()) as {
        ok?: boolean;
        reasonCode?: string;
        existingRoutines?: ExistingHevyRoutineSummary[];
        backupSnapshot?: StoredSnapshotItem;
        message?: string;
        hevyDeepLink?: string;
        error?: string;
      };

      if (res.status === 409 && data.reasonCode === "ROUTINE_LIMIT_EXCEEDED") {
        setRoutineLimitPrompt({
          message:
            data.error ??
            "Hevy Free accounts allow up to 4 saved routines. Pick a routine slot below to update in-place (full backup saved for 1-Tap Restore!).",
          routines: data.existingRoutines ?? sessionState?.existingHevyRoutines ?? []
        });
        return;
      }

      if (!res.ok || !data.ok) {
        setErrorBanner(data.error ?? "Routine sync failed.");
        return;
      }

      setRoutineLimitPrompt(null);
      if (data.backupSnapshot) {
        persistLocalSnapshot(data.backupSnapshot);
      }
      setSuccessBanner({
        message: data.message ?? "Synced to Hevy — Open Hevy to Train!",
        hevyDeepLink: data.hevyDeepLink
      });
      await refreshSession();
    } finally {
      setBusyMessage(null);
    }
  };

  const handleRunDemoGymScan = async () => {
    setErrorBanner(null);
    setBusyMessage("Running Gemini 4 Vision 15s Hotel Gym Equipment & Stack Scan...");
    try {
      const res = await fetch("/api/gyms/scan", {
        method: "POST",
        headers: buildHeaders(true),
        body: JSON.stringify({ demoScan: true })
      });
      const data = (await res.json()) as { gym?: GymProfile; error?: string };
      if (!res.ok || !data.gym) {
        setErrorBanner(data.error ?? "Gym scan failed.");
        return;
      }
      const scanned = data.gym;
      setGyms((prev) => [scanned, ...prev.filter((g) => g.id !== scanned.id)]);
      setActiveGym(scanned);
      await recompileDeterministic(extract, scanned, slotOverrides, skipSwapSlots);
      setSuccessBanner({
        message: `Scanned "${scanned.name}" (50-lb max DBs · 10-lb cable stack, no micro-weight) & re-compiled active routine!`
      });
      void refreshSession();
    } finally {
      setBusyMessage(null);
    }
  };

  const handleUploadGymVideo = async (file: File) => {
    setErrorBanner(null);
    setBusyMessage(`Scanning "${file.name}" with Gemini 4 Vision...`);
    try {
      const form = new FormData();
      form.append("file", file);
      form.append("gymName", `Scanned: ${file.name.replace(/\.[^.]+$/, "")}`);
      form.append("unitSystem", activeGym.unitSystem);

      const res = await fetch("/api/gyms/scan", {
        method: "POST",
        headers: buildHeaders(false),
        body: form
      });
      const data = (await res.json()) as { gym?: GymProfile; error?: string };
      if (!res.ok || !data.gym) {
        setErrorBanner(data.error ?? "Gym video scan failed.");
        return;
      }
      const scanned = data.gym;
      setGyms((prev) => [scanned, ...prev.filter((g) => g.id !== scanned.id)]);
      setActiveGym(scanned);
      await recompileDeterministic(extract, scanned, slotOverrides, skipSwapSlots);
      setSuccessBanner({
        message: `Created "${scanned.name}" from your gym video & adapted your routine!`
      });
      void refreshSession();
    } finally {
      setBusyMessage(null);
    }
  };

  const handleToggleHardwareBit = async (key: keyof GymProfile["specificHardware"]) => {
    const updated: GymProfile = {
      ...activeGym,
      id: activeGym.source === "preset" ? `custom-${activeGym.id}` : activeGym.id,
      name:
        activeGym.source === "preset" && !activeGym.name.endsWith(" (Edited)")
          ? `${activeGym.name} (Edited)`
          : activeGym.name,
      source: "custom",
      specificHardware: {
        ...activeGym.specificHardware,
        [key]: !activeGym.specificHardware[key]
      }
    };
    setActiveGym(updated);
    setGyms((prev) => [updated, ...prev.filter((g) => g.id !== updated.id)]);
    await recompileDeterministic(extract, updated, slotOverrides, skipSwapSlots);
  };

  const handleUpdateIncrement = async (
    field: "dumbbellMax" | "cableStackStep" | "cableHasAddOnMicroWeight",
    value: number | boolean
  ) => {
    const updated: GymProfile = {
      ...activeGym,
      id: activeGym.source === "preset" ? `custom-${activeGym.id}` : activeGym.id,
      name:
        activeGym.source === "preset" && !activeGym.name.endsWith(" (Edited)")
          ? `${activeGym.name} (Edited)`
          : activeGym.name,
      source: "custom",
      increments: {
        ...activeGym.increments,
        [field]: value
      }
    };
    setActiveGym(updated);
    setGyms((prev) => [updated, ...prev.filter((g) => g.id !== updated.id)]);
    await recompileDeterministic(extract, updated, slotOverrides, skipSwapSlots);
  };

  const handleSimulateWebhook = async (
    scenario: "bridge_milestone" | "clear_bridge_level_up"
  ) => {
    setErrorBanner(null);
    setBusyMessage("Simulating Hevy workout.created webhook & running Double Progression...");
    try {
      const res = await fetch("/api/hevy/webhook/simulate", {
        method: "POST",
        headers: buildHeaders(true),
        body: JSON.stringify({ scenario })
      });
      const data = (await res.json()) as {
        ok?: boolean;
        decisions?: Array<{ summary: string }>;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setErrorBanner(data.error ?? "Webhook simulation failed.");
        return;
      }
      const lines = (data.decisions ?? []).map((d) => d.summary).join(" · ");
      setSuccessBanner({
        message: `Webhook Double Progression Applied: ${lines}`
      });
      await refreshSession();
    } finally {
      setBusyMessage(null);
    }
  };

  const handleUndoSnapshot = async (snap: StoredSnapshotItem) => {
    setErrorBanner(null);
    setBusyMessage("Restoring pre-mutation routine snapshot via PUT /v1/routines/{id}...");
    try {
      const res = await fetch("/api/hevy/routines/undo", {
        method: "POST",
        headers: buildHeaders(true),
        body: JSON.stringify({
          snapshotId: snap.snapshotId,
          directSnapshot: snap.previousRoutineBody
            ? {
                hevyRoutineId: snap.hevyRoutineId,
                previousRoutineBody: snap.previousRoutineBody
              }
            : undefined
        })
      });
      const data = (await res.json()) as { ok?: boolean; summary?: string; error?: string };
      if (!res.ok || !data.ok) {
        setErrorBanner(data.error ?? "Snapshot undo failed.");
        return;
      }
      setSuccessBanner({ message: data.summary ?? "Routine snapshot restored!" });
      await refreshSession();
    } finally {
      setBusyMessage(null);
    }
  };

  const mergedSnapshots: StoredSnapshotItem[] = (() => {
    const map = new Map<string, StoredSnapshotItem>();
    for (const s of localSnapshots) map.set(s.snapshotId, s);
    for (const s of sessionState?.snapshots ?? []) {
      if (!map.has(s.snapshotId)) map.set(s.snapshotId, s);
    }
    return Array.from(map.values()).sort((a, b) =>
      b.createdAtIso.localeCompare(a.createdAtIso)
    );
  })();

  const swapCount = plan.slots.filter((s) => s.gymSwapApplied !== null).length;

  return (
    <div className="app-shell">
      {/* Persistent Top Telemetry Bar */}
      <header className="top-header">
        <div className="brand-cluster">
          <div className="brand-logo">R2R</div>
          <div>
            <div className="brand-title">
              <span>{BRAND.name}</span>
              <span className="badge-pill badge-volt">for Hevy</span>
            </div>
            <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
              Video &amp; Reel → Gym-Adapted Hevy Routine
            </div>
          </div>
        </div>

        <div className="header-controls">
          <select
            aria-label="Active Gym Profile"
            className="select-pill"
            value={activeGym.id}
            onChange={(e) => void handleSelectGym(e.target.value)}
          >
            {gyms.map((g) => (
              <option key={g.id} value={g.id}>
                🏋️ Gym: {g.name}
              </option>
            ))}
          </select>

          <button
            type="button"
            className="btn"
            onClick={() => setShowByokModal((prev) => !prev)}
            title="Daily Free Quota & Optional Bring-Your-Own Free Gemini Key"
          >
            {byokKey.trim()
              ? "🔑 BYOK Gemini Active"
              : `🛡️ Pool: ${sessionState?.costShield.remainingGlobalCalls ?? 150} left`}
          </button>

          {sessionState?.connected ? (
            <button
              type="button"
              className="btn"
              onClick={async () => {
                await fetch("/api/hevy/oauth/disconnect", { method: "POST" });
                await refreshSession();
              }}
            >
              ✅ Hevy: @{sessionState.username ?? "connected"} (Disconnect)
            </button>
          ) : (
            <a href="/api/hevy/oauth/start" className="btn btn-hevy">
              ⚡ Connect with Hevy (OAuth)
            </a>
          )}
        </div>
      </header>

      {/* Optional BYOK Gemini API Key Drawer ($0 Protection) */}
      {showByokModal && (
        <div className="panel" style={{ marginTop: 14 }}>
          <div style={{ fontWeight: 700, marginBottom: 4 }}>
            🔑 Optional: Bring Your Own Free Google AI Studio Key (Unlimited Video Compiles)
          </div>
          <div className="subtext">
            Stored strictly in your browser&apos;s temporary <code>sessionStorage</code> and never
            persisted on our server. Sample workouts and cached YouTube links always run at $0
            without a key.
          </div>
          <div className="url-form">
            <input
              type="password"
              className="text-input"
              placeholder="Paste AIzaSy... key from aistudio.google.com"
              value={byokKey}
              onChange={(e) => {
                setByokKey(e.target.value);
                window.sessionStorage.setItem(BYOK_STORAGE_KEY, e.target.value);
              }}
            />
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => setShowByokModal(false)}
            >
              Save for Session
            </button>
          </div>
        </div>
      )}

      {/* 3-Surface Navigation */}
      <nav className="nav-tabs">
        <button
          type="button"
          className={`nav-tab ${activeTab === "studio" ? "active" : ""}`}
          onClick={() => setActiveTab("studio")}
        >
          🎬 1. Reel → Routine Studio
        </button>
        <button
          type="button"
          className={`nav-tab ${activeTab === "gyms" ? "active" : ""}`}
          onClick={() => setActiveTab("gyms")}
        >
          🏋️ 2. My Gyms &amp; 15s Video Scanner
        </button>
        <button
          type="button"
          className={`nav-tab ${activeTab === "autopilot" ? "active" : ""}`}
          onClick={() => setActiveTab("autopilot")}
        >
          📈 3. Webhook Progression &amp; 1-Tap Undo
        </button>
      </nav>

      {busyMessage && (
        <div className="telemetry-strip">⏳ {busyMessage}</div>
      )}
      {errorBanner && (
        <div className="alert-banner alert-error">⚠️ {errorBanner}</div>
      )}
      {successBanner && (
        <div className="alert-banner alert-success" style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
          <span>✅ {successBanner.message}</span>
          {successBanner.hevyDeepLink && (
            <a href={successBanner.hevyDeepLink} className="btn btn-primary">
              Open Hevy App to Train →
            </a>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* SURFACE 1: REEL -> ROUTINE STUDIO                                 */}
      {/* ================================================================= */}
      {activeTab === "studio" && (
        <>
          <section className="panel">
            <h1 className="hero-headline">
              Rescue Saved Workout Videos Straight Into Your Hevy Rack
            </h1>
            <p className="subtext">
              Paste any YouTube workout, YouTube Short, or Instagram Reel (or try a 1-click Sample
              Workout below). Gemini 4 extracts every movement &amp; timestamped form cue, matches
              Hevy&apos;s official library, mints missing Custom Exercises, and adapts to{" "}
              <strong>{activeGym.name}</strong>.
            </p>

            {/* 3 Instant Sample Workout Chips */}
            <div className="demo-chips">
              {props.demoScenarios.map((sc) => (
                <button
                  key={sc.id}
                  type="button"
                  className={`demo-chip ${selectedDemoId === sc.id ? "selected" : ""}`}
                  onClick={() => void handleLoadDemoScenario(sc)}
                >
                  <div style={{ marginBottom: 5 }}>
                    <span className="badge-pill badge-cyan">{sc.badge}</span>
                  </div>
                  <div style={{ fontWeight: 700, fontSize: 14.5, marginBottom: 3 }}>
                    {sc.title}
                  </div>
                  <div style={{ fontSize: 12.5, color: "var(--text-secondary)" }}>
                    {sc.subtitle}
                  </div>
                </button>
              ))}
            </div>

            {/* Universal URL Paste Form */}
            <form className="url-form" onSubmit={(e) => void handleExtractFromUrl(e)}>
              <input
                type="url"
                className="text-input"
                placeholder="Paste YouTube URL, YouTube Short, Instagram Reel, or TikTok link..."
                value={videoUrlInput}
                onChange={(e) => setVideoUrlInput(e.target.value)}
              />
              <button
                type="submit"
                className="btn btn-primary"
                disabled={Boolean(busyMessage) || !videoUrlInput.trim()}
              >
                Compile Video →
              </button>
            </form>

            {/* Zero-Fail Video File Uploader + Instant Reel Caption / Compound Flow Compiler */}
            <div
              className={`upload-bar ${socialClipPrompt ? "highlight" : ""}`}
              style={{ flexDirection: "column", alignItems: "stretch", gap: 10 }}
            >
              <div
                style={{
                  display: "flex",
                  flexWrap: "wrap",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: 10
                }}
              >
                <div style={{ fontSize: 13 }}>
                  {socialClipPrompt ? (
                    <>
                      <strong>📲 {socialClipPrompt.reason}</strong>
                      {socialClipPrompt.captionHint && (
                        <div style={{ fontSize: 12, marginTop: 3, opacity: 0.9 }}>
                          Pre-loaded caption hint: &ldquo;{socialClipPrompt.captionHint.slice(0, 120)}...&rdquo;
                        </div>
                      )}
                    </>
                  ) : (
                    <span style={{ color: "var(--text-secondary)" }}>
                      Instagram Reel login-walled or testing a quick compound flow? Upload a saved{" "}
                      <code>.mp4</code> clip OR paste the Reel caption / exercise chain directly:
                    </span>
                  )}
                </div>
                <div>
                  <input
                    ref={workoutClipInputRef}
                    type="file"
                    accept="video/mp4,video/quicktime,video/webm"
                    style={{ display: "none" }}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleUploadWorkoutClip(f);
                    }}
                  />
                  <button
                    type="button"
                    className="btn"
                    onClick={() => workoutClipInputRef.current?.click()}
                  >
                    📁 Upload Saved Reel / Clip (.mp4 / .mov)
                  </button>
                </div>
              </div>

              <form
                onSubmit={(e) => void handleExtractFromCaptionFlow(e)}
                style={{ display: "flex", flexWrap: "wrap", gap: 8 }}
              >
                <input
                  type="text"
                  aria-label="Reel Caption or Compound Exercise Flow"
                  className="text-input"
                  style={{ flex: 1, minWidth: 240, padding: "8px 12px", fontSize: 13 }}
                  placeholder="Or paste IG Reel caption / compound flow (e.g. Barbell DL -> Hang Clean -> OHP 4x5; KB Around the World 3x10)"
                  value={captionFlowInput}
                  onChange={(e) => setCaptionFlowInput(e.target.value)}
                />
                <button
                  type="submit"
                  className="btn"
                  disabled={Boolean(busyMessage) || !captionFlowInput.trim()}
                >
                  ⚡ Compile Reel Flow →
                </button>
              </form>
            </div>
          </section>

          {/* Gemini 4 Agentic Timeline Telemetry */}
          {agenticSteps.length > 0 && (
            <div className="telemetry-strip">
              <div style={{ fontWeight: 700, marginBottom: 4, color: "var(--accent-volt)" }}>
                ⚡ Gemini 4 Perception &amp; Deterministic Hevy Compiler Trace
              </div>
              {agenticSteps.map((step, i) => (
                <div key={i}>▸ {step}</div>
              ))}
            </div>
          )}

          {/* Compiled Hevy Routine Blueprint */}
          <section className="panel">
            <div className="slot-top">
              <div>
                <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, marginBottom: 4 }}>
                  <span className="badge-pill badge-volt">
                    Folder: [{BRAND.hevyDefaultFolderTitle}]
                  </span>
                  <span className="badge-pill badge-cyan">
                    Custom Slots: {plan.existingCustomCount} existing + {plan.newCustomMintCount} new /{" "}
                    {HEVY_FREE_TIER_CUSTOM_EXERCISE_LIMIT} Free Cap
                  </span>
                  <span className="badge-pill badge-emerald">
                    Sets:{" "}
                    {plan.hevyPostRoutinePayload.routine.exercises.reduce(
                      (s, ex) => s + ex.sets.length,
                      0
                    )}{" "}
                    / {HEVY_MAX_SETS_PER_ROUTINE} Routine Cap
                  </span>
                  {swapCount > 0 && (
                    <span className="badge-pill badge-amber">
                      🔄 {swapCount} Adapted for {plan.gymProfileName}
                    </span>
                  )}
                </div>
                <div
                  style={{
                    display: "flex",
                    flexWrap: "wrap",
                    alignItems: "center",
                    gap: 10,
                    marginTop: 6,
                    marginBottom: 4
                  }}
                >
                  <input
                    type="text"
                    aria-label="Hevy Routine Name"
                    className="text-input"
                    style={{
                      fontSize: 17,
                      fontWeight: 800,
                      padding: "6px 11px",
                      minWidth: 240,
                      maxWidth: 380
                    }}
                    value={customRoutineTitle}
                    onChange={(e) => setCustomRoutineTitle(e.target.value)}
                  />
                  <button
                    type="button"
                    className="btn"
                    style={{ fontSize: 12, padding: "6px 10px" }}
                    onClick={() => {
                      const next = !useShortNames;
                      setUseShortNames(next);
                      void recompileDeterministic(
                        extract,
                        activeGym,
                        slotOverrides,
                        skipSwapSlots,
                        next
                      );
                    }}
                  >
                    {useShortNames ? "✂️ Short Names: ON" : "✂️ Short Names: OFF"}
                  </button>
                </div>
                <p className="subtext">
                  {extract.routineSummary} ({extract.estimatedMinutes} min · {plan.slots.length}{" "}
                  exercises)
                </p>
              </div>

              <button
                type="button"
                className="btn"
                onClick={() => setShowPayloadInspector((p) => !p)}
              >
                {showPayloadInspector ? "Hide Hevy API JSON" : "{ } Inspect Hevy REST Payloads"}
              </button>
            </div>

            {showPayloadInspector && (
              <pre className="code-drawer">
                {JSON.stringify(
                  {
                    "POST /v1/exercise_templates (Gap-Only Custom Mints)":
                      plan.hevyCustomExercisePayloads,
                    "POST /v1/routines (Playable Routine + Timestamp Cues)":
                      plan.hevyPostRoutinePayload
                  },
                  null,
                  2
                )}
              </pre>
            )}

            <div className="slot-grid">
              {plan.slots.map((slot) => {
                const routineEx =
                  plan.hevyPostRoutinePayload.routine.exercises[slot.slotIndex];
                const workingSets =
                  routineEx?.sets.filter((s) => s.type !== "warmup") ?? [];
                const warmupCount =
                  routineEx?.sets.filter((s) => s.type === "warmup").length ?? 0;
                const repRange = workingSets[0]?.rep_range;

                return (
                  <div
                    key={slot.slotIndex}
                    className={`slot-card ${slot.gymSwapApplied ? "swapped" : ""}`}
                  >
                    <div className="slot-top">
                      <div>
                        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
                          {slot.formattedTimestamp && (
                            <span className="badge-pill badge-cyan">
                              🎥 {slot.formattedTimestamp}
                            </span>
                          )}
                          {slot.resolution === "NATIVE_MATCH" && (
                            <span className="badge-pill badge-emerald">
                              ✅ Official Hevy ID: {slot.matchedTemplate?.id}
                            </span>
                          )}
                          {slot.resolution === "CUSTOM_MINT" && (
                            <span className="badge-pill badge-volt">
                              ✨ New Custom Exercise ({slot.customDraft?.exercise.equipment_category} ·{" "}
                              {slot.customDraft?.exercise.muscle_group})
                            </span>
                          )}
                          {slot.resolution === "NATIVE_FALLBACK" && (
                            <span className="badge-pill badge-amber">
                              🛡️ Free-Tier Safe Native Fallback ({slot.fallbackNativeTemplate?.title})
                            </span>
                          )}
                          {slot.complexMultiplier > 1 && (
                            <span className="badge-pill badge-volt">
                              ⛓️ {slot.complexMultiplier}× Chained Complex Work
                            </span>
                          )}
                        </div>
                        <div className="slot-title" style={{ marginTop: 6 }}>
                          {slot.slotIndex + 1}. {slot.finalDisplayName}
                        </div>
                      </div>

                      {/* 1-Tap Toggle between Minting Custom Exercise vs Native Fallback */}
                      {slot.customDraft && (
                        <button
                          type="button"
                          className="btn"
                          onClick={() =>
                            void handleToggleSlotCustomResolution(
                              slot.slotIndex,
                              slot.resolution
                            )
                          }
                        >
                          {slot.resolution === "CUSTOM_MINT"
                            ? `Use Native (${slot.fallbackNativeTemplate?.title ?? "Fallback"}) Instead`
                            : "✨ Mint Custom Exercise in Hevy"}
                        </button>
                      )}
                    </div>

                    <div className="meta-row">
                      <span className="meta-chip">
                        {workingSets.length} working sets
                        {warmupCount > 0 ? ` (+${warmupCount} warmup)` : ""}
                      </span>
                      <span className="meta-chip">
                        {repRange
                          ? `${repRange.start}–${repRange.end} reps`
                          : `${workingSets[0]?.reps ?? 10} reps`}
                      </span>
                      <span className="meta-chip">
                        Rest: {routineEx?.rest_seconds ?? 90}s
                      </span>
                      {slot.quantizedDisplayLoad && (
                        <span className="meta-chip">
                          Target: {slot.quantizedDisplayLoad.value} {slot.quantizedDisplayLoad.unit} (
                          {slot.quantizedDisplayLoad.weightKg} kg) · Pin step:{" "}
                          {slot.hardwareStepInGymUnit} {activeGym.unitSystem}
                        </span>
                      )}
                      {routineEx?.superset_id != null && (
                        <span className="meta-chip">
                          Superset #{routineEx.superset_id}
                        </span>
                      )}
                    </div>

                    {slot.gymSwapApplied && (
                      <div className="swap-banner">
                        <span>
                          🔄 <strong>Adapted from {slot.originalMovementName}:</strong>{" "}
                          {slot.gymSwapApplied.reason}
                        </span>
                        <button
                          type="button"
                          className="btn"
                          style={{ padding: "4px 10px", fontSize: 12 }}
                          onClick={() => void handleToggleSkipGymSwap(slot.slotIndex)}
                        >
                          Keep Original Move
                        </button>
                      </div>
                    )}

                    {skipSwapSlots.includes(slot.slotIndex) && (
                      <div className="swap-banner">
                        <span>Keeping original movement ({slot.originalMovementName}).</span>
                        <button
                          type="button"
                          className="btn"
                          style={{ padding: "4px 10px", fontSize: 12 }}
                          onClick={() => void handleToggleSkipGymSwap(slot.slotIndex)}
                        >
                          Re-Apply {activeGym.name} Adaptation
                        </button>
                      </div>
                    )}

                    {slot.pinnedExerciseNotes && (
                      <div className="cue-box">
                        <strong>Pinned Hevy Note:</strong> {slot.pinnedExerciseNotes}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Free-Tier 4-Routine Cap Auto-Recovery Picker (Append OR Replace!) */}
            {routineLimitPrompt && (
              <div
                className="swap-banner"
                style={{
                  marginTop: 18,
                  padding: 16,
                  flexDirection: "column",
                  alignItems: "stretch",
                  gap: 12
                }}
              >
                <div>
                  <div style={{ fontWeight: 800, fontSize: 14.5, marginBottom: 3 }}>
                    🛡️ Hevy Free-Tier 4-Routine Limit Reached — Append (Keep Existing Exercises) or Replace a Slot!
                  </div>
                  <div style={{ fontSize: 13, opacity: 0.95 }}>
                    {routineLimitPrompt.message}
                  </div>
                </div>
                <div className="demo-chips" style={{ marginTop: 0 }}>
                  {routineLimitPrompt.routines.map((r) => (
                    <div
                      key={r.id}
                      className="demo-chip"
                      style={{ cursor: "default", display: "flex", flexDirection: "column", gap: 8 }}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", gap: 6, flexWrap: "wrap" }}>
                        <span className="badge-pill badge-amber">
                          {r.exerciseCount} exercises · {r.totalSets ?? "—"}/{HEVY_MAX_SETS_PER_ROUTINE} sets
                        </span>
                      </div>
                      <div style={{ fontWeight: 800, fontSize: 15 }}>
                        &ldquo;{r.title}&rdquo;
                      </div>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 2 }}>
                        <button
                          type="button"
                          className="btn btn-primary"
                          style={{ fontSize: 12.5, padding: "6px 11px", flex: 1 }}
                          disabled={Boolean(busyMessage)}
                          onClick={() => {
                            setSelectedSyncAction(`append:${r.id}`);
                            void handleSyncToHevy({ mode: "append", targetRoutineId: r.id });
                          }}
                        >
                          ➕ Append (Keep {r.exerciseCount} Ex)
                        </button>
                        <button
                          type="button"
                          className="btn"
                          style={{ fontSize: 12.5, padding: "6px 11px" }}
                          disabled={Boolean(busyMessage)}
                          onClick={() => {
                            setSelectedSyncAction(`replace:${r.id}`);
                            void handleSyncToHevy({ mode: "replace", targetRoutineId: r.id });
                          }}
                        >
                          🔄 Replace Slot
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="sync-footer">
              <div className="subtext" style={{ flex: 1, minWidth: 240 }}>
                Create a new session routine (when under cap / Pro), <strong>Append</strong> new Reel
                lifts onto an existing routine (keeping previous exercises!), or{" "}
                <strong>Replace</strong> a slot — every mutation saves a 1-Tap Undo backup.
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10 }}>
                {sessionState?.connected &&
                  (sessionState.existingHevyRoutines?.length ?? 0) > 0 && (
                    <select
                      aria-label="Target Hevy Routine Sync Mode"
                      className="select-pill"
                      value={selectedSyncAction}
                      onChange={(e) => setSelectedSyncAction(e.target.value)}
                    >
                      <option value="create">
                        ✨ Create New Routine ({sessionState.existingHevyRoutines?.length ?? 0}{" "}
                        in Hevy)
                      </option>
                      <optgroup label="➕ Append to Routine (Keeps Previous Exercises)">
                        {sessionState.existingHevyRoutines?.map((r) => (
                          <option key={`append:${r.id}`} value={`append:${r.id}`}>
                            ➕ Append to &ldquo;{r.title}&rdquo; ({r.exerciseCount} ex ·{" "}
                            {r.totalSets ?? 0}/{HEVY_MAX_SETS_PER_ROUTINE} sets)
                          </option>
                        ))}
                      </optgroup>
                      <optgroup label="🔄 Replace Routine Slot (Overwrites with Undo Backup)">
                        {sessionState.existingHevyRoutines?.map((r) => (
                          <option key={`replace:${r.id}`} value={`replace:${r.id}`}>
                            🔄 Replace &ldquo;{r.title}&rdquo; (Saves Undo Backup)
                          </option>
                        ))}
                      </optgroup>
                    </select>
                  )}
                <button
                  type="button"
                  className="btn btn-primary"
                  style={{ fontSize: 15, padding: "12px 22px" }}
                  disabled={Boolean(busyMessage)}
                  onClick={() => void handleSyncToHevy()}
                >
                  {sessionState?.connected
                    ? selectedSyncAction.startsWith("append:")
                      ? "➕ Append Exercises to Selected Hevy Routine →"
                      : selectedSyncAction.startsWith("replace:")
                        ? "🔄 Backup & Replace Selected Hevy Routine →"
                        : `🚀 Sync New Routine to Hevy [${BRAND.hevyDefaultFolderTitle}] →`
                    : "🚀 Simulate Sync to Hevy (or Connect OAuth Top-Right) →"}
                </button>
              </div>
            </div>
          </section>
        </>
      )}

      {/* ================================================================= */}
      {/* SURFACE 2: MY GYMS & 15-SECOND VIDEO SCANNER                      */}
      {/* ================================================================= */}
      {activeTab === "gyms" && (
        <div className="two-col">
          <section className="panel">
            <span className="badge-pill badge-cyan">Gemini 4 Multimodal Room Inventory</span>
            <h2 className="hero-headline" style={{ marginTop: 8 }}>
              15-Second Gym &amp; Weight-Stack Video Scanner
            </h2>
            <p className="subtext">
              Traveling to a hotel or apartment gym? Film a quick 15-second pan across the dumbbell
              rack and cable stacks. Gemini 4 extracts your exact max dumbbell weight, missing bars
              (like EZ-Curl bars), and 10-lb stack jumps without micro-plates.
            </p>

            <div style={{ display: "flex", flexWrap: "wrap", gap: 10, marginTop: 16 }}>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void handleRunDemoGymScan()}
              >
                🏨 Try 15s Marriott Hotel Gym Video Scan (Sample)
              </button>

              <input
                ref={gymVideoInputRef}
                type="file"
                accept="video/mp4,video/quicktime,video/webm"
                style={{ display: "none" }}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleUploadGymVideo(f);
                }}
              />
              <button
                type="button"
                className="btn"
                onClick={() => gymVideoInputRef.current?.click()}
              >
                📹 Upload My 15s Gym Walkthrough (.mp4 / .mov)
              </button>
            </div>

            {activeGym.scanNotes.length > 0 && (
              <div className="telemetry-strip" style={{ marginTop: 18, marginBottom: 0 }}>
                <div style={{ fontWeight: 700, color: "var(--accent-volt)", marginBottom: 4 }}>
                  Active Profile Notes — {activeGym.name}
                </div>
                {activeGym.scanNotes.map((n, i) => (
                  <div key={i}>▸ {n}</div>
                ))}
              </div>
            )}
          </section>

          <section className="panel">
            <h2 style={{ fontSize: 19, fontWeight: 800 }}>
              Hardware &amp; Stack Increment Profile: {activeGym.name}
            </h2>
            <p className="subtext">
              Toggle any station or weight jump below — your active workout routine re-compiles
              deterministically in &lt;10ms at $0.
            </p>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginTop: 14 }}>
              <label style={{ fontSize: 13 }}>
                Max Dumbbell ({activeGym.unitSystem})
                <input
                  type="number"
                  className="text-input"
                  style={{ width: "100%", minWidth: 0, marginTop: 4 }}
                  value={activeGym.increments.dumbbellMax}
                  onChange={(e) =>
                    void handleUpdateIncrement("dumbbellMax", Number(e.target.value || 50))
                  }
                />
              </label>
              <label style={{ fontSize: 13 }}>
                Cable Stack Pin Jump ({activeGym.unitSystem})
                <select
                  className="text-input"
                  style={{ width: "100%", minWidth: 0, marginTop: 4 }}
                  value={activeGym.increments.cableStackStep}
                  onChange={(e) =>
                    void handleUpdateIncrement("cableStackStep", Number(e.target.value))
                  }
                >
                  <option value={5}>5 {activeGym.unitSystem}</option>
                  <option value={10}>10 {activeGym.unitSystem} (Standard Stack)</option>
                  <option value={15}>15 {activeGym.unitSystem} (Heavy Stack)</option>
                </select>
              </label>
            </div>

            <label className="checkbox-item" style={{ marginTop: 10 }}>
              <input
                type="checkbox"
                checked={activeGym.increments.cableHasAddOnMicroWeight}
                onChange={(e) =>
                  void handleUpdateIncrement("cableHasAddOnMicroWeight", e.target.checked)
                }
              />
              <span>Cable stack has 5-lb / 2.5-kg add-on micro-weight</span>
            </label>

            <div className="checkbox-grid">
              {HARDWARE_LABELS.map((item) => (
                <label key={item.key} className="checkbox-item">
                  <input
                    type="checkbox"
                    checked={activeGym.specificHardware[item.key]}
                    onChange={() => void handleToggleHardwareBit(item.key)}
                  />
                  <span>{item.label}</span>
                </label>
              ))}
            </div>

            <div style={{ marginTop: 16 }}>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => setActiveTab("studio")}
              >
                View Adapted Routine in Studio →
              </button>
            </div>
          </section>
        </div>
      )}

      {/* ================================================================= */}
      {/* SURFACE 3: WEBHOOK DOUBLE PROGRESSION & 1-TAP UNDO                */}
      {/* ================================================================= */}
      {activeTab === "autopilot" && (
        <>
          <section className="panel">
            <span className="badge-pill badge-volt">Autonomous Post-Workout Agent</span>
            <h2 className="hero-headline" style={{ marginTop: 8 }}>
              Increment-Aware Webhook Double Progression &amp; 1-Tap Undo
            </h2>
            <p className="subtext">
              When you finish a workout in the Hevy app, Hevy fires a signed{" "}
              <code>workout.created</code> webhook. Instead of stalling on 10-lb cable stack jumps,{" "}
              {BRAND.name} calculates the exact Epley bridge rep ceiling (e.g.,{" "}
              <code>80 lb × 13 reps → 90 lb × 8 reps</code>), tracks <code>3×</code> true mechanical
              work on Chained Complexes, and updates your next routine via{" "}
              <code>PUT /v1/routines/&#123;id&#125;</code> with an immutable backup snapshot.
            </p>

            <div style={{ display: "flex", flexWrap: "wrap", gap: 10, marginTop: 16 }}>
              <button
                type="button"
                className="btn"
                disabled={Boolean(busyMessage)}
                onClick={() => void handleSimulateWebhook("bridge_milestone")}
              >
                🎯 Simulate Webhook: Micro-Rep Milestone (+1 Rep on 10-lb Stack)
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={Boolean(busyMessage)}
                onClick={() => void handleSimulateWebhook("clear_bridge_level_up")}
              >
                🚀 Simulate Webhook: Clear Bridge Ceiling (Level Up Pin + 3× Bear Complex)
              </button>
            </div>
          </section>

          <div className="two-col">
            <section className="panel">
              <h3 style={{ fontSize: 17, fontWeight: 700, marginBottom: 10 }}>
                Recent Webhook Progression Receipts
              </h3>
              {(sessionState?.webhookReceipts.length ?? 0) === 0 ? (
                <p className="subtext">
                  No webhook events yet. Click one of the Simulate Webhook buttons above (or finish
                  a synced workout in Hevy) to see Double Progression in action!
                </p>
              ) : (
                <div className="slot-grid" style={{ marginTop: 0 }}>
                  {sessionState?.webhookReceipts.map((r) => (
                    <div key={r.workoutId} className="slot-card">
                      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: "var(--text-secondary)" }}>
                        <span>Workout {r.workoutId}</span>
                        <span>Mechanical Work: {r.totalMechanicalTonnageKg} kg</span>
                      </div>
                      <ul style={{ marginTop: 8, paddingLeft: 18, fontSize: 13.5 }}>
                        {r.changesSummary.map((line, idx) => (
                          <li key={idx}>{line}</li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="panel">
              <h3 style={{ fontSize: 17, fontWeight: 700, marginBottom: 10 }}>
                Immutable Routine Snapshots (1-Tap Undo)
              </h3>
              {mergedSnapshots.length === 0 ? (
                <p className="subtext">
                  Every routine sync, slot replacement, and webhook mutation stores a pre-change
                  backup here so you can revert in 1 tap.
                </p>
              ) : (
                <div className="slot-grid" style={{ marginTop: 0 }}>
                  {mergedSnapshots.map((snap) => (
                    <div key={snap.snapshotId} className="slot-card">
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
                        <div>
                          <span className="badge-pill badge-cyan">{snap.reason}</span>
                          <div style={{ fontWeight: 600, fontSize: 13.5, marginTop: 5 }}>
                            {snap.summary}
                          </div>
                        </div>
                        <button
                          type="button"
                          className="btn"
                          onClick={() => void handleUndoSnapshot(snap)}
                        >
                          ↩ Restore
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  );
}
