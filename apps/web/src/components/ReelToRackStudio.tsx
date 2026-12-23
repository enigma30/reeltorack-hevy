"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  BRAND,
  CompiledExerciseSlot,
  CompiledRoutinePlan,
  GYM_PRESETS,
  GymProfile,
  HEVY_FREE_TIER_CUSTOM_EXERCISE_LIMIT,
  HEVY_FREE_TIER_ROUTINE_LIMIT,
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
  profilePic?: string | null;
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

type AppDestination = "import" | "routines" | "gyms" | "activity";

type StatusNotice = {
  kind: "loading" | "success" | "error";
  message: string;
  hevyDeepLink?: string;
  undoSnapshot?: StoredSnapshotItem;
} | null;

const BYOK_STORAGE_KEY = "rtr_byok_gemini_key_session";

const HARDWARE_LABELS: Array<{
  key: keyof GymProfile["specificHardware"];
  label: string;
}> = [
  { key: "barbell_olympic", label: "Olympic Barbell (45 lb)" },
  { key: "ez_curl_bar", label: "EZ Curl Bar" },
  { key: "dual_adjustable_cable", label: "Dual Cable Pulley" },
  { key: "smith_machine", label: "Smith Machine" },
  { key: "hack_or_pendulum_squat", label: "Pendulum / Hack Squat" },
  { key: "leg_press", label: "Leg Press" },
  { key: "leg_extension_curl", label: "Leg Extension & Curl" },
  { key: "pec_deck_fly", label: "Pec Deck / Rear Delt" },
  { key: "lat_pulldown_station", label: "Lat Pulldown" },
  { key: "seated_row_cable", label: "Seated Cable Row" },
  { key: "pullup_bar", label: "Pull-Up Bar" },
  { key: "adjustable_bench", label: "Adjustable Bench" }
];

function isProtectedMegaRoutine(r: ExistingHevyRoutineSummary): boolean {
  return r.title.trim().toLowerCase() === "all" || r.exerciseCount >= 25;
}

function validateSupportedVideoUrlClient(raw: string): { valid: boolean; error?: string } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { valid: false, error: "Paste a YouTube, YouTube Shorts, Instagram Reel, or TikTok URL." };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, error: "Enter a valid https:// video link." };
  }
  const host = parsed.hostname.toLowerCase().replace(/^(www\.|m\.)/, "");
  const isYoutube = host === "youtube.com" || host === "youtu.be";
  const isInstagram =
    host === "instagram.com" && /^\/(reel|reels|p|tv)\/[A-Za-z0-9_-]+/.test(parsed.pathname);
  const isTiktok = host === "tiktok.com" || host === "vm.tiktok.com";

  if (!isYoutube && !isInstagram && !isTiktok) {
    return {
      valid: false,
      error:
        "Unsupported domain. Paste a YouTube, YouTube Shorts, Instagram Reel, or TikTok video URL — or upload an .mp4 clip below."
    };
  }
  return { valid: true };
}

function formatIncrementStepLabel(
  slot: CompiledExerciseSlot,
  unit: "lb" | "kg"
): string {
  const eq =
    slot.matchedTemplate?.equipment ??
    slot.customDraft?.exercise.equipment_category ??
    slot.fallbackNativeTemplate?.equipment ??
    "other";
  if (eq === "dumbbell") return `${slot.hardwareStepInGymUnit} ${unit} DB step`;
  if (eq === "barbell") return `${slot.hardwareStepInGymUnit} ${unit} plate jump`;
  if (eq === "machine") return `${slot.hardwareStepInGymUnit} ${unit} stack pin`;
  return `${slot.hardwareStepInGymUnit} ${unit} step`;
}

function cleanDisplayArrows(text: string): string {
  return text.replace(/\s*->\s*/g, " → ");
}

export function ReelToRackStudio(props: {
  demoScenarios: DemoScenarioMeta[];
  initialScenarioId: string;
  initialGym: GymProfile;
  initialAgenticSteps: string[];
  initialExtract: VideoWorkoutExtract;
  initialPlan: CompiledRoutinePlan;
}) {
  const [activeTab, setActiveTab] = useState<AppDestination>("import");
  const [gyms, setGyms] = useState<GymProfile[]>([...GYM_PRESETS]);
  const [activeGym, setActiveGym] = useState<GymProfile>(props.initialGym);
  const [selectedDemoId, setSelectedDemoId] = useState<string | null>(props.initialScenarioId);
  const [suggestedGymId, setSuggestedGymId] = useState<string | null>(null);

  const [videoUrlInput, setVideoUrlInput] = useState<string>("");
  const [urlValidationError, setUrlValidationError] = useState<string | null>(null);
  const [captionFlowInput, setCaptionFlowInput] = useState<string>("");
  const [showMoreImportOptions, setShowMoreImportOptions] = useState<boolean>(false);

  const [extract, setExtract] = useState<VideoWorkoutExtract>(props.initialExtract);
  const [plan, setPlan] = useState<CompiledRoutinePlan>(props.initialPlan);
  const [agenticSteps, setAgenticSteps] = useState<string[]>(props.initialAgenticSteps);
  const [slotOverrides, setSlotOverrides] = useState<
    Record<number, "CUSTOM_MINT" | "NATIVE_FALLBACK">
  >({});
  const [skipSwapSlots, setSkipSwapSlots] = useState<number[]>([]);
  const [useShortNames, setUseShortNames] = useState<boolean>(true);
  const [customRoutineTitle, setCustomRoutineTitle] = useState<string>(
    cleanDisplayArrows(props.initialPlan.hevyPostRoutinePayload.routine.title)
  );

  const [socialClipPrompt, setSocialClipPrompt] = useState<{
    platform: string;
    normalizedUrl: string;
    captionHint: string | null;
    reason: string;
  } | null>(null);

  const [byokKey, setByokKey] = useState<string>("");
  const [showByokModal, setShowByokModal] = useState<boolean>(false);
  const [showSyncModal, setShowSyncModal] = useState<boolean>(false);
  const [syncModeChoice, setSyncModeChoice] = useState<"create" | "append" | "replace">("create");
  const [syncTargetRoutineId, setSyncTargetRoutineId] = useState<string>("");

  const [statusNotice, setStatusNotice] = useState<StatusNotice>(null);
  const [sessionState, setSessionState] = useState<SessionState | null>(null);
  const [sessionLoaded, setSessionLoaded] = useState<boolean>(false);
  const [localSnapshots, setLocalSnapshots] = useState<StoredSnapshotItem[]>([]);

  const workoutClipInputRef = useRef<HTMLInputElement | null>(null);
  const gymVideoInputRef = useRef<HTMLInputElement | null>(null);

  const refreshSession = useCallback(async (): Promise<SessionState | null> => {
    try {
      const res = await fetch("/api/session");
      if (!res.ok) {
        setSessionLoaded(true);
        return null;
      }
      const data = (await res.json()) as SessionState;
      setSessionState(data);
      setSessionLoaded(true);
      if (data.gyms?.length) {
        setGyms(data.gyms);
      }
      // Pre-select a safe non-protected routine target for Append when user is at the 4-routine Free cap
      const routines = data.existingHevyRoutines ?? [];
      if (routines.length >= HEVY_FREE_TIER_ROUTINE_LIMIT) {
        const preferredAppend =
          routines.find((r) => !isProtectedMegaRoutine(r) && r.exerciseCount <= 4) ??
          routines.find((r) => !isProtectedMegaRoutine(r)) ??
          routines[0];
        if (preferredAppend) {
          setSyncTargetRoutineId((prev) => prev || preferredAppend.id);
        }
      }
      return data;
    } catch {
      setSessionLoaded(true);
      return null;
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

    const params = new URLSearchParams(window.location.search);
    const sharedUrl = params.get("sharedUrl");
    if (sharedUrl) {
      setVideoUrlInput(sharedUrl);
    }
    const hevyStatus = params.get("hevy");

    void (async () => {
      const liveSession = await refreshSession();
      if (hevyStatus) {
        // Strip stale ?hevy=... query param so refreshing or sharing the URL never shows out-of-sync banners!
        const cleanUrl = new URL(window.location.href);
        cleanUrl.searchParams.delete("hevy");
        window.history.replaceState({}, "", cleanUrl.pathname + cleanUrl.search);

        if (hevyStatus === "connected") {
          if (liveSession?.connected) {
            setStatusNotice({
              kind: "success",
              message: `Connected to Hevy as @${liveSession.username ?? "lifter"}. Routines now push directly to your Hevy app.`
            });
          } else {
            setStatusNotice({
              kind: "error",
              message: "Hevy session is not active in this browser — tap Connect Hevy in the top bar to sign in."
            });
          }
        } else if (hevyStatus === "missing_oauth_config") {
          setStatusNotice({
            kind: "error",
            message: "Hevy OAuth client credentials are not configured on this server."
          });
        } else if (hevyStatus === "token_exchange_failed" || hevyStatus === "oauth_state_error") {
          setStatusNotice({
            kind: "error",
            message: "Hevy sign-in expired before completing. Tap Connect Hevy to try again."
          });
        }
      }
    })();
  }, [refreshSession]);

  // Close modals cleanly on Escape
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setShowByokModal(false);
        setShowSyncModal(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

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
        setCustomRoutineTitle(
          cleanDisplayArrows(data.plan.hevyPostRoutinePayload.routine.title)
        );
      } else if (data.error) {
        setStatusNotice({ kind: "error", message: data.error });
      }
    },
    [buildHeaders, useShortNames]
  );

  const handleSelectGym = async (gymId: string) => {
    const found = gyms.find((g) => g.id === gymId) ?? GYM_PRESETS[0]!;
    setActiveGym(found);
    setSuggestedGymId(null);
    await recompileDeterministic(extract, found, slotOverrides, skipSwapSlots);
  };

  const handleLoadDemoScenario = async (scenario: DemoScenarioMeta) => {
    // Clear any previous invalid URL or social rescue state, while preserving the user's selected activeGym!
    setVideoUrlInput("");
    setCaptionFlowInput("");
    setUrlValidationError(null);
    setSocialClipPrompt(null);
    setSelectedDemoId(scenario.id);
    setSlotOverrides({});
    setSkipSwapSlots([]);
    setSuggestedGymId(
      scenario.recommendedGymPresetId !== activeGym.id
        ? scenario.recommendedGymPresetId
        : null
    );
    setStatusNotice({ kind: "loading", message: `Loading "${scenario.title}"...` });

    try {
      const res = await fetch("/api/video/extract", {
        method: "POST",
        headers: buildHeaders(true),
        body: JSON.stringify({
          demoScenarioId: scenario.id,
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
      if (res.ok && data.extract && data.plan) {
        setExtract(data.extract);
        setPlan(data.plan);
        setCustomRoutineTitle(
          cleanDisplayArrows(data.plan.hevyPostRoutinePayload.routine.title)
        );
        setAgenticSteps(data.agenticSteps ?? []);
        setStatusNotice(null);
      } else {
        setStatusNotice({
          kind: "error",
          message: data.error ?? "Failed to load sample workout."
        });
      }
    } catch {
      setStatusNotice({ kind: "error", message: "Network error while loading sample." });
    }
  };

  const handleExtractFromUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    const check = validateSupportedVideoUrlClient(videoUrlInput);
    if (!check.valid) {
      setUrlValidationError(check.error ?? "Invalid video URL.");
      return;
    }

    setUrlValidationError(null);
    setSocialClipPrompt(null);
    setSelectedDemoId(null);
    setSuggestedGymId(null);
    setSlotOverrides({});
    setSkipSwapSlots([]);
    setStatusNotice({
      kind: "loading",
      message: "Analyzing workout video & matching Hevy exercise library..."
    });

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
        setShowMoreImportOptions(true);
        setSocialClipPrompt({
          platform: data.platform ?? "instagram_reel",
          normalizedUrl: data.normalizedUrl ?? videoUrlInput.trim(),
          captionHint: data.captionHint ?? null,
          reason:
            data.reason ??
            "Social link requires login from cloud servers — upload the saved clip or paste the Reel exercises below."
        });
        setStatusNotice(null);
        return;
      }

      if (!res.ok || !data.extract || !data.plan) {
        setStatusNotice({
          kind: "error",
          message: data.error ?? "Could not extract workout from URL."
        });
        return;
      }

      setExtract(data.extract);
      setPlan(data.plan);
      setCustomRoutineTitle(
        cleanDisplayArrows(data.plan.hevyPostRoutinePayload.routine.title)
      );
      setAgenticSteps(data.agenticSteps ?? []);
      setStatusNotice({
        kind: "success",
        message: `Compiled ${data.plan.slots.length} movement${data.plan.slots.length === 1 ? "" : "s"} for ${activeGym.name}.`
      });
      void refreshSession();
    } catch {
      setStatusNotice({ kind: "error", message: "Network error while analyzing video URL." });
    }
  };

  const handleExtractFromCaptionFlow = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!captionFlowInput.trim()) return;
    setUrlValidationError(null);
    setSelectedDemoId(null);
    setSuggestedGymId(null);
    setSlotOverrides({});
    setSkipSwapSlots([]);
    setStatusNotice({
      kind: "loading",
      message: "Compiling exercise flow & matching Hevy templates..."
    });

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
        setStatusNotice({
          kind: "error",
          message: data.error ?? "Failed to compile exercises."
        });
        return;
      }
      setSocialClipPrompt(null);
      setExtract(data.extract);
      setPlan(data.plan);
      setCustomRoutineTitle(
        cleanDisplayArrows(data.plan.hevyPostRoutinePayload.routine.title)
      );
      setAgenticSteps(data.agenticSteps ?? []);
      setStatusNotice({
        kind: "success",
        message: `Compiled ${data.plan.slots.length} movement${data.plan.slots.length === 1 ? "" : "s"} into routine preview.`
      });
      void refreshSession();
    } catch {
      setStatusNotice({ kind: "error", message: "Network error while compiling flow." });
    }
  };

  const handleUploadWorkoutClip = async (file: File) => {
    setUrlValidationError(null);
    setSelectedDemoId(null);
    setSuggestedGymId(null);
    setSlotOverrides({});
    setSkipSwapSlots([]);
    setStatusNotice({
      kind: "loading",
      message: `Analyzing "${file.name}" video frames...`
    });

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
        setStatusNotice({
          kind: "error",
          message: data.error ?? "Failed to analyze uploaded workout clip."
        });
        return;
      }
      setSocialClipPrompt(null);
      setExtract(data.extract);
      setPlan(data.plan);
      setCustomRoutineTitle(
        cleanDisplayArrows(data.plan.hevyPostRoutinePayload.routine.title)
      );
      setAgenticSteps(data.agenticSteps ?? []);
      setStatusNotice({
        kind: "success",
        message: `Extracted ${data.plan.slots.length} exercises from "${file.name}".`
      });
      void refreshSession();
    } catch {
      setStatusNotice({ kind: "error", message: "Upload failed." });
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

  const handleMergeDuplicateSlots = async (primaryIdx: number, duplicateIdx: number) => {
    const sorted = [...extract.movements].sort((a, b) => a.orderIndex - b.orderIndex);
    const primary = sorted[primaryIdx];
    const dup = sorted[duplicateIdx];
    if (!primary || !dup) return;

    const mergedMovements = sorted
      .filter((_, idx) => idx !== duplicateIdx)
      .map((m, newIdx) => {
        if (m === primary) {
          return {
            ...m,
            orderIndex: newIdx,
            workingSets: Math.min(8, m.workingSets + dup.workingSets),
            coachingCue: [m.coachingCue, dup.coachingCue].filter(Boolean).join(" · ").slice(0, 240)
          };
        }
        return { ...m, orderIndex: newIdx };
      });

    const nextExtract: VideoWorkoutExtract = {
      ...extract,
      movements: mergedMovements
    };
    setExtract(nextExtract);
    setSlotOverrides({});
    setSkipSwapSlots([]);
    await recompileDeterministic(nextExtract, activeGym, {}, []);
    setStatusNotice({
      kind: "success",
      message: `Merged sets into Exercise #${primaryIdx + 1}.`
    });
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

  const openSyncReviewModal = (presetMode?: "create" | "append" | "replace", presetTargetId?: string) => {
    const routines = sessionState?.existingHevyRoutines ?? [];
    if (presetMode) {
      setSyncModeChoice(presetMode);
      if (presetTargetId) setSyncTargetRoutineId(presetTargetId);
    } else if (sessionState?.connected && routines.length >= HEVY_FREE_TIER_ROUTINE_LIMIT) {
      // Smart default when at 4 routines: suggest Append to a safe small routine!
      setSyncModeChoice("append");
      const safeDefault =
        routines.find((r) => !isProtectedMegaRoutine(r) && r.exerciseCount <= 4) ??
        routines.find((r) => !isProtectedMegaRoutine(r)) ??
        routines[0];
      if (safeDefault && !syncTargetRoutineId) {
        setSyncTargetRoutineId(safeDefault.id);
      }
    } else {
      setSyncModeChoice("create");
    }
    setShowSyncModal(true);
  };

  const executeSyncToHevy = async (override?: {
    mode: "create" | "append" | "replace";
    targetRoutineId?: string | null;
  }) => {
    const mode = override?.mode ?? syncModeChoice;
    const targetId =
      mode === "create"
        ? null
        : (override?.targetRoutineId ?? syncTargetRoutineId) || null;

    if (mode !== "create" && !targetId) {
      setStatusNotice({ kind: "error", message: "Select an existing Hevy routine first." });
      return;
    }

    const routines = sessionState?.existingHevyRoutines ?? [];
    const targetMeta = routines.find((r) => r.id === targetId);
    if (mode === "replace" && targetMeta && isProtectedMegaRoutine(targetMeta)) {
      setStatusNotice({
        kind: "error",
        message: `"${targetMeta.title}" is protected (${targetMeta.exerciseCount} exercises) and cannot be overwritten. Use Append or choose another routine.`
      });
      return;
    }

    setShowSyncModal(false);
    setStatusNotice({
      kind: "loading",
      message:
        mode === "append"
          ? `Saving undo backup & appending exercises to "${targetMeta?.title ?? "routine"}"...`
          : mode === "replace"
            ? `Saving undo backup & updating "${targetMeta?.title ?? "routine"}"...`
            : "Pushing routine & custom exercises to Hevy..."
    });

    try {
      const res = await fetch("/api/hevy/routines/sync", {
        method: "POST",
        headers: buildHeaders(true),
        body: JSON.stringify({
          extract,
          gymProfile: activeGym,
          slotResolutionOverrides: slotOverrides,
          skipGymAdaptationSlots: skipSwapSlots,
          syncMode: mode,
          targetRoutineId: targetId,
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
        const latestRoutines = data.existingRoutines ?? routines;
        const safeTarget =
          latestRoutines.find((r) => !isProtectedMegaRoutine(r) && r.exerciseCount <= 4) ??
          latestRoutines.find((r) => !isProtectedMegaRoutine(r)) ??
          latestRoutines[0];
        setSyncModeChoice("append");
        if (safeTarget) setSyncTargetRoutineId(safeTarget.id);
        setShowSyncModal(true);
        setStatusNotice({
          kind: "error",
          message:
            "Free Hevy accounts support up to 4 routines. Choose Append below to add these moves into an existing routine while keeping previous exercises!"
        });
        return;
      }

      if (!res.ok || !data.ok) {
        setStatusNotice({
          kind: "error",
          message: data.error ?? "Routine sync failed."
        });
        return;
      }

      if (data.backupSnapshot) {
        persistLocalSnapshot(data.backupSnapshot);
      }
      setStatusNotice({
        kind: "success",
        message: cleanDisplayArrows(data.message ?? "Synced to Hevy — Open Hevy to Train!"),
        hevyDeepLink: data.hevyDeepLink,
        undoSnapshot: mode !== "create" ? data.backupSnapshot : undefined
      });
      await refreshSession();
    } catch {
      setStatusNotice({ kind: "error", message: "Network error while syncing to Hevy." });
    }
  };

  const handleRunDemoGymScan = async () => {
    setStatusNotice({
      kind: "loading",
      message: "Scanning 15-second hotel gym walkthrough..."
    });
    try {
      const res = await fetch("/api/gyms/scan", {
        method: "POST",
        headers: buildHeaders(true),
        body: JSON.stringify({ demoScan: true })
      });
      const data = (await res.json()) as { gym?: GymProfile; error?: string };
      if (!res.ok || !data.gym) {
        setStatusNotice({ kind: "error", message: data.error ?? "Gym scan failed." });
        return;
      }
      const scanned = data.gym;
      setGyms((prev) => [scanned, ...prev.filter((g) => g.id !== scanned.id)]);
      setActiveGym(scanned);
      await recompileDeterministic(extract, scanned, slotOverrides, skipSwapSlots);
      setStatusNotice({
        kind: "success",
        message: `Active gym updated to "${scanned.name}" (50 lb max DBs · 10 lb cable stack) and routine re-compiled.`
      });
      void refreshSession();
    } catch {
      setStatusNotice({ kind: "error", message: "Gym scan failed." });
    }
  };

  const handleUploadGymVideo = async (file: File) => {
    setStatusNotice({
      kind: "loading",
      message: `Analyzing "${file.name}" equipment & weight stacks...`
    });
    try {
      const form = new FormData();
      form.append("file", file);
      form.append("gymName", file.name.replace(/\.[^.]+$/, ""));
      form.append("unitSystem", activeGym.unitSystem);

      const res = await fetch("/api/gyms/scan", {
        method: "POST",
        headers: buildHeaders(false),
        body: form
      });
      const data = (await res.json()) as { gym?: GymProfile; error?: string };
      if (!res.ok || !data.gym) {
        setStatusNotice({ kind: "error", message: data.error ?? "Gym video scan failed." });
        return;
      }
      const scanned = data.gym;
      setGyms((prev) => [scanned, ...prev.filter((g) => g.id !== scanned.id)]);
      setActiveGym(scanned);
      await recompileDeterministic(extract, scanned, slotOverrides, skipSwapSlots);
      setStatusNotice({
        kind: "success",
        message: `Saved gym profile "${scanned.name}" and adapted active routine.`
      });
      void refreshSession();
    } catch {
      setStatusNotice({ kind: "error", message: "Gym video upload failed." });
    }
  };

  const handleToggleHardwareBit = async (key: keyof GymProfile["specificHardware"]) => {
    const updated: GymProfile = {
      ...activeGym,
      id: activeGym.source === "preset" ? `custom-${activeGym.id}` : activeGym.id,
      name:
        activeGym.source === "preset" && !activeGym.name.endsWith(" (Custom)")
          ? `${activeGym.name} (Custom)`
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
        activeGym.source === "preset" && !activeGym.name.endsWith(" (Custom)")
          ? `${activeGym.name} (Custom)`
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
    setStatusNotice({
      kind: "loading",
      message: "Running post-workout progression evaluation..."
    });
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
        setStatusNotice({
          kind: "error",
          message: data.error ?? "Progression simulation failed."
        });
        return;
      }
      const lines = (data.decisions ?? [])
        .map((d) => cleanDisplayArrows(d.summary))
        .join(" · ");
      await refreshSession();
      setStatusNotice({
        kind: "success",
        message: `Progression applied: ${lines}`
      });
    } catch {
      setStatusNotice({ kind: "error", message: "Simulation request failed." });
    }
  };

  const handleUndoSnapshot = async (snap: StoredSnapshotItem) => {
    setStatusNotice({
      kind: "loading",
      message: "Restoring routine backup in Hevy..."
    });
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
        setStatusNotice({ kind: "error", message: data.error ?? "Restore failed." });
        return;
      }
      await refreshSession();
      setStatusNotice({
        kind: "success",
        message: data.summary ?? "Previous routine restored in Hevy."
      });
    } catch {
      setStatusNotice({ kind: "error", message: "Network error while restoring backup." });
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
  const compiledTotalSets = plan.hevyPostRoutinePayload.routine.exercises.reduce(
    (s, ex) => s + ex.sets.length,
    0
  );
  const existingRoutines = sessionState?.existingHevyRoutines ?? [];
  const isConnected = Boolean(sessionState?.connected);

  // Dynamically generate accurate trace lines straight from the compiled slots (guaranteed 0 timestamp mismatch!)
  const liveCompiledTrace = [
    ...agenticSteps.filter((line) => !/^\d{2}:\d{2}\s*—/.test(line)).map(cleanDisplayArrows),
    ...plan.slots.map((slot) => {
      const ts = slot.formattedTimestamp ? `${slot.formattedTimestamp} — ` : "";
      const modeTag =
        slot.resolution === "NATIVE_MATCH"
          ? `Matched Hevy ID ${slot.matchedTemplate?.id}`
          : slot.resolution === "CUSTOM_MINT"
            ? `Custom Template (${slot.customDraft?.exercise.equipment_category} / ${slot.customDraft?.exercise.muscle_group})`
            : `Library Fallback (${slot.fallbackNativeTemplate?.title})`;
      return `${ts}${cleanDisplayArrows(slot.finalDisplayName)} → ${modeTag}`;
    })
  ];

  // Detect any duplicate exercise_template_id across slots
  const firstSlotByTemplateId = new Map<string, number>();
  plan.hevyPostRoutinePayload.routine.exercises.forEach((ex, idx) => {
    if (
      !ex.exercise_template_id.startsWith("PENDING_") &&
      !firstSlotByTemplateId.has(ex.exercise_template_id)
    ) {
      firstSlotByTemplateId.set(ex.exercise_template_id, idx);
    }
  });

  const suggestedGymObj = suggestedGymId
    ? gyms.find((g) => g.id === suggestedGymId) ?? null
    : null;

  return (
    <div className="app-shell">
      {/* ================================================================= */}
      {/* TOP BAR (Brand · 4-Tab Segmented Nav · Active Gym · Auth)         */}
      {/* ================================================================= */}
      <header className="top-header">
        <div className="brand-cluster">
          <div className="brand-logo">R2R</div>
          <div>
            <div className="brand-title">
              <span>{BRAND.name}</span>
              <span className="tag-pill tag-volt">Hevy</span>
            </div>
            <div
              className="brand-subtitle"
              style={{ fontSize: 11.5, color: "var(--text-muted)" }}
            >
              Video &amp; Reel Routine Compiler
            </div>
          </div>
        </div>

        <nav className="desktop-nav" aria-label="Primary">
          <button
            type="button"
            className={`nav-item ${activeTab === "import" ? "active" : ""}`}
            onClick={() => setActiveTab("import")}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
              <polyline points="7 10 12 15 17 10" />
              <line x1="12" y1="15" x2="12" y2="3" />
            </svg>
            <span>Import</span>
          </button>
          <button
            type="button"
            className={`nav-item ${activeTab === "routines" ? "active" : ""}`}
            onClick={() => setActiveTab("routines")}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <rect x="3" y="4" width="18" height="5" rx="1" />
              <rect x="3" y="13" width="18" height="7" rx="1" />
            </svg>
            <span>Routines</span>
            {existingRoutines.length > 0 && (
              <span className="nav-count">{existingRoutines.length}</span>
            )}
          </button>
          <button
            type="button"
            className={`nav-item ${activeTab === "gyms" ? "active" : ""}`}
            onClick={() => setActiveTab("gyms")}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M6.5 6.5v11M17.5 6.5v11M3 9v6M21 9v6M6.5 12h11" />
            </svg>
            <span>Gyms</span>
          </button>
          <button
            type="button"
            className={`nav-item ${activeTab === "activity" ? "active" : ""}`}
            onClick={() => setActiveTab("activity")}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
            </svg>
            <span>Activity</span>
            {mergedSnapshots.length > 0 && (
              <span className="nav-count">{mergedSnapshots.length}</span>
            )}
          </button>
        </nav>

        <div className="header-controls">
          <select
            aria-label="Active Gym Profile"
            className="select-control gym-header-select"
            value={activeGym.id}
            onChange={(e) => void handleSelectGym(e.target.value)}
          >
            {gyms.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>

          <button
            type="button"
            className="btn btn-sm"
            aria-label="API Quota and Gemini Key Settings"
            onClick={() => setShowByokModal(true)}
          >
            {byokKey.trim()
              ? "API Key Active"
              : `${sessionState?.costShield.remainingGlobalCalls ?? 150} credits`}
          </button>

          {!sessionLoaded ? (
            <span className="tag-pill tag-neutral">Checking Hevy…</span>
          ) : isConnected ? (
            <div style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              <span className="tag-pill tag-emerald">
                <span className="live-dot" />
                <span>@{sessionState?.username ?? "connected"}</span>
              </span>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={async () => {
                  await fetch("/api/hevy/oauth/disconnect", { method: "POST" });
                  setStatusNotice({ kind: "success", message: "Signed out of Hevy." });
                  await refreshSession();
                }}
              >
                Sign out
              </button>
            </div>
          ) : (
            <a href="/api/hevy/oauth/start" className="btn btn-hevy btn-sm">
              Connect Hevy
            </a>
          )}
        </div>
      </header>

      {/* ================================================================= */}
      {/* UNIFIED MUTUALLY-EXCLUSIVE STATUS BANNER (Never overlaps!)        */}
      {/* ================================================================= */}
      {statusNotice && (
        <div
          role="status"
          aria-live="polite"
          className={`status-bar status-${statusNotice.kind}`}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
            {statusNotice.kind === "loading" && <span className="spinner" />}
            <span>{statusNotice.message}</span>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
            {statusNotice.undoSnapshot && (
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => void handleUndoSnapshot(statusNotice.undoSnapshot!)}
              >
                Undo
              </button>
            )}
            {statusNotice.hevyDeepLink && (
              <a href={statusNotice.hevyDeepLink} className="btn btn-sm btn-primary">
                Open Hevy →
              </a>
            )}
            {statusNotice.kind !== "loading" && (
              <button
                type="button"
                className="icon-close"
                aria-label="Dismiss message"
                onClick={() => setStatusNotice(null)}
              >
                ×
              </button>
            )}
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 1: IMPORT (Video/Reel Importer + Clean Routine Preview)       */}
      {/* ================================================================= */}
      {activeTab === "import" && (
        <div className="page-section">
          <section className="surface-card">
            <h1 className="section-title">Turn any workout video into a playable Hevy routine</h1>
            <p className="section-sub">
              Paste a YouTube video, Short, or Instagram Reel. Lifts match to Hevy&apos;s official
              library first, missing movements become clean Custom Exercises, and equipment adapts
              to <strong>{activeGym.name}</strong>.
            </p>

            <form className="url-form" onSubmit={(e) => void handleExtractFromUrl(e)} noValidate>
              <input
                type="url"
                aria-label="Workout Video URL"
                className={`text-input ${urlValidationError ? "invalid" : ""}`}
                placeholder="Paste YouTube, YouTube Shorts, Instagram Reel, or TikTok link…"
                value={videoUrlInput}
                onChange={(e) => {
                  setVideoUrlInput(e.target.value);
                  if (urlValidationError) setUrlValidationError(null);
                }}
              />
              <button
                type="submit"
                className="btn btn-primary"
                disabled={statusNotice?.kind === "loading"}
              >
                Import Video →
              </button>
            </form>
            {urlValidationError && (
              <div className="field-error" role="alert">
                {urlValidationError}
              </div>
            )}

            {/* Toggle for saved clip upload or quick compound flow text */}
            <div style={{ marginTop: 12, display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
              <span style={{ fontSize: 12.5, color: "var(--text-muted)" }}>
                Or try a sample workout below
              </span>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => setShowMoreImportOptions((p) => !p)}
              >
                {showMoreImportOptions || socialClipPrompt
                  ? "Hide clip upload & text flow"
                  : "Upload .mp4 clip or type compound flow"}
              </button>
            </div>

            {(showMoreImportOptions || socialClipPrompt) && (
              <div className={`rescue-box ${socialClipPrompt ? "highlight" : ""}`}>
                <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
                  <div style={{ fontSize: 13 }}>
                    {socialClipPrompt ? (
                      <strong>{socialClipPrompt.reason}</strong>
                    ) : (
                      <span style={{ color: "var(--text-secondary)" }}>
                        Upload a saved Reel/TikTok video clip or type a compound chain directly:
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
                      className="btn btn-sm"
                      onClick={() => workoutClipInputRef.current?.click()}
                    >
                      Upload Video (.mp4 / .mov)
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
                    style={{ minHeight: 38, padding: "7px 12px", fontSize: 13 }}
                    placeholder="e.g. Barbell DL → Hang Clean → OHP 4x5; KB Around the World 3x10"
                    value={captionFlowInput}
                    onChange={(e) => setCaptionFlowInput(e.target.value)}
                  />
                  <button
                    type="submit"
                    className="btn btn-sm"
                    disabled={statusNotice?.kind === "loading" || !captionFlowInput.trim()}
                  >
                    Compile Flow →
                  </button>
                </form>
              </div>
            )}

            {/* 3 Sample Cards (Never overwrite user's active gym silently!) */}
            <div className="sample-grid">
              {props.demoScenarios.map((sc) => (
                <button
                  key={sc.id}
                  type="button"
                  className={`sample-card ${selectedDemoId === sc.id ? "selected" : ""}`}
                  onClick={() => void handleLoadDemoScenario(sc)}
                >
                  <span className="tag-pill tag-blue">{sc.badge}</span>
                  <div className="sample-card-title">{cleanDisplayArrows(sc.title)}</div>
                  <div className="sample-card-sub">{sc.subtitle}</div>
                </button>
              ))}
            </div>

            {suggestedGymObj && (
              <div className="inline-callout" style={{ marginTop: 12 }}>
                <span>
                  Keeping your active gym (<strong>{activeGym.name}</strong>). Want to preview how
                  this workout adapts for <strong>{suggestedGymObj.name}</strong>?
                </span>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => void handleSelectGym(suggestedGymObj.id)}
                >
                  Switch to {suggestedGymObj.name} →
                </button>
              </div>
            )}
          </section>

          {/* Compiled Routine Preview Surface */}
          <section className="surface-card">
            <div className="blueprint-header">
              <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 7 }}>
                <span className="tag-pill tag-volt">Folder: {BRAND.hevyDefaultFolderTitle}</span>
                <span className="tag-pill tag-neutral tnum">
                  {plan.slots.length} exercises · {compiledTotalSets}/{HEVY_MAX_SETS_PER_ROUTINE}{" "}
                  sets
                </span>
                <span className="tag-pill tag-blue tnum">
                  Custom Moves: {plan.newCustomMintCount} new ({plan.existingCustomCount}/
                  {HEVY_FREE_TIER_CUSTOM_EXERCISE_LIMIT} used)
                </span>
                {swapCount > 0 && (
                  <span className="tag-pill tag-amber">
                    {swapCount} adapted for {plan.gymProfileName}
                  </span>
                )}
              </div>

              <div className="blueprint-title-row">
                <input
                  type="text"
                  aria-label="Hevy Routine Name"
                  className="title-edit-input"
                  value={customRoutineTitle}
                  onChange={(e) => setCustomRoutineTitle(e.target.value)}
                />
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <button
                    type="button"
                    className="btn btn-sm"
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
                    {useShortNames ? "Short Names: On" : "Short Names: Off"}
                  </button>
                </div>
              </div>

              <p className="section-sub" style={{ marginTop: 0 }}>
                {extract.routineSummary} · Est. {extract.estimatedMinutes} min
              </p>
            </div>

            <div className="exercise-list">
              {plan.slots.map((slot) => {
                const routineEx =
                  plan.hevyPostRoutinePayload.routine.exercises[slot.slotIndex];
                const workingSets =
                  routineEx?.sets.filter((s) => s.type !== "warmup") ?? [];
                const warmupCount =
                  routineEx?.sets.filter((s) => s.type === "warmup").length ?? 0;
                const repRange = workingSets[0]?.rep_range;
                const templateId = routineEx?.exercise_template_id ?? "";
                const duplicatePrimaryIdx =
                  !templateId.startsWith("PENDING_") &&
                  firstSlotByTemplateId.get(templateId) !== undefined &&
                  firstSlotByTemplateId.get(templateId) !== slot.slotIndex
                    ? firstSlotByTemplateId.get(templateId)!
                    : null;

                return (
                  <div
                    key={slot.slotIndex}
                    className={`exercise-card ${slot.gymSwapApplied ? "swapped" : ""}`}
                  >
                    <div className="exercise-top">
                      <div style={{ display: "flex", alignItems: "flex-start", gap: 11, minWidth: 0 }}>
                        <span className="exercise-index">{slot.slotIndex + 1}</span>
                        <div style={{ minWidth: 0 }}>
                          <div className="exercise-name">
                            {cleanDisplayArrows(slot.finalDisplayName)}
                          </div>
                          {slot.resolution === "NATIVE_FALLBACK" && (
                            <div className="exercise-variant-sub">
                              Library match for {cleanDisplayArrows(slot.originalMovementName)}
                            </div>
                          )}
                          <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 6 }}>
                            {slot.formattedTimestamp && (
                              <span className="tag-pill tag-neutral tnum">
                                {slot.formattedTimestamp}
                              </span>
                            )}
                            {slot.resolution === "NATIVE_MATCH" && (
                              <span className="tag-pill tag-emerald">Hevy Library</span>
                            )}
                            {slot.resolution === "CUSTOM_MINT" && (
                              <span className="tag-pill tag-volt">
                                Custom Move · {slot.customDraft?.exercise.equipment_category} ·{" "}
                                {slot.customDraft?.exercise.muscle_group}
                              </span>
                            )}
                            {slot.resolution === "NATIVE_FALLBACK" && (
                              <span className="tag-pill tag-amber">Library Fallback</span>
                            )}
                            {slot.complexMultiplier > 1 && (
                              <span className="tag-pill tag-blue">
                                {slot.complexMultiplier}-Move Complex
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      {slot.customDraft && (
                        <button
                          type="button"
                          className="btn btn-sm"
                          title={
                            slot.resolution === "CUSTOM_MINT"
                              ? `Switch to ${slot.fallbackNativeTemplate?.title ?? "library exercise"}`
                              : `Create custom exercise "${cleanDisplayArrows(slot.customDraft.exercise.title)}"`
                          }
                          onClick={() =>
                            void handleToggleSlotCustomResolution(
                              slot.slotIndex,
                              slot.resolution
                            )
                          }
                        >
                          {slot.resolution === "CUSTOM_MINT"
                            ? "Use Library Lift"
                            : "Create Custom Move"}
                        </button>
                      )}
                    </div>

                    <div className="stat-pills">
                      <span className="stat-pill">
                        {workingSets.length} sets
                        {warmupCount > 0 ? ` + ${warmupCount} warmup` : ""}
                      </span>
                      <span className="stat-pill">
                        {repRange
                          ? `${repRange.start}–${repRange.end} reps`
                          : `${workingSets[0]?.reps ?? 10} reps`}
                      </span>
                      <span className="stat-pill">{routineEx?.rest_seconds ?? 90}s rest</span>
                      {slot.quantizedDisplayLoad && (
                        <span className="stat-pill">
                          {slot.quantizedDisplayLoad.value} {slot.quantizedDisplayLoad.unit} (
                          {slot.quantizedDisplayLoad.weightKg} kg) ·{" "}
                          {formatIncrementStepLabel(slot, activeGym.unitSystem)}
                        </span>
                      )}
                      {routineEx?.superset_id != null && (
                        <span className="stat-pill">Superset A{routineEx.superset_id}</span>
                      )}
                    </div>

                    {duplicatePrimaryIdx !== null && (
                      <div className="inline-callout">
                        <span>
                          Matches the same Hevy template as Exercise #{duplicatePrimaryIdx + 1}.
                        </span>
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() =>
                            void handleMergeDuplicateSlots(duplicatePrimaryIdx, slot.slotIndex)
                          }
                        >
                          Merge Sets (+{workingSets.length} sets)
                        </button>
                      </div>
                    )}

                    {slot.gymSwapApplied && (
                      <div className="inline-callout">
                        <span>
                          Adapted from{" "}
                          <strong>{cleanDisplayArrows(slot.originalMovementName)}</strong>:{" "}
                          {slot.gymSwapApplied.reason}
                        </span>
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => void handleToggleSkipGymSwap(slot.slotIndex)}
                        >
                          Keep Original
                        </button>
                      </div>
                    )}

                    {skipSwapSlots.includes(slot.slotIndex) && (
                      <div className="inline-callout">
                        <span>
                          Keeping original movement (
                          {cleanDisplayArrows(slot.originalMovementName)}).
                        </span>
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => void handleToggleSkipGymSwap(slot.slotIndex)}
                        >
                          Apply {activeGym.name} Swap
                        </button>
                      </div>
                    )}

                    {slot.pinnedExerciseNotes && (
                      <div className="cue-note">{cleanDisplayArrows(slot.pinnedExerciseNotes)}</div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Primary Push Footer */}
            <div className="sync-bar">
              <div style={{ fontSize: 13.5, color: "var(--text-secondary)", maxWidth: 520 }}>
                {isConnected
                  ? existingRoutines.length >= HEVY_FREE_TIER_ROUTINE_LIMIT
                    ? `You have ${existingRoutines.length} routines in Hevy. Append these moves onto an existing routine (keeping previous exercises!) or create/replace with 1-Tap Undo.`
                    : "Ready to push directly into your Hevy app with sets, weights, and coaching notes."
                  : "Connect your Hevy account to push routines directly to your phone, or run a sandbox preview sync."}
              </div>

              <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10 }}>
                {isConnected ? (
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={statusNotice?.kind === "loading"}
                    onClick={() => openSyncReviewModal()}
                  >
                    Push to Hevy →
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      className="btn"
                      disabled={statusNotice?.kind === "loading"}
                      onClick={() => void executeSyncToHevy({ mode: "create" })}
                    >
                      Preview Sandbox Sync
                    </button>
                    <a href="/api/hevy/oauth/start" className="btn btn-hevy">
                      Connect Hevy to Push →
                    </a>
                  </>
                )}
              </div>
            </div>

            {/* Tucked Technical & API Details Drawer (Zero default clutter!) */}
            <details className="tech-disclosure">
              <summary>
                <span>Technical &amp; Hevy REST API Details</span>
              </summary>
              <div className="code-drawer" style={{ marginBottom: 10 }}>
                {liveCompiledTrace.map((step, i) => (
                  <div key={i}>▸ {step}</div>
                ))}
              </div>
              <pre className="code-drawer">
                {JSON.stringify(
                  {
                    "POST /v1/exercise_templates": plan.hevyCustomExercisePayloads,
                    "POST /v1/routines": plan.hevyPostRoutinePayload
                  },
                  null,
                  2
                )}
              </pre>
            </details>
          </section>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 2: ROUTINES (Live Hevy Routines · Protected "All" · Append)   */}
      {/* ================================================================= */}
      {activeTab === "routines" && (
        <div className="page-section">
          <section className="surface-card">
            <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
              <div>
                <h1 className="section-title">Your Hevy Routines</h1>
                <p className="section-sub">
                  Manage how new video imports land in Hevy. Append compound finishers onto an
                  existing routine to keep your roster under 4–10 routines without losing previous
                  exercises.
                </p>
              </div>
              {!isConnected && (
                <a href="/api/hevy/oauth/start" className="btn btn-hevy">
                  Connect Hevy
                </a>
              )}
            </div>

            {isConnected && existingRoutines.length > 0 ? (
              <div className="routine-grid">
                {existingRoutines.map((r) => {
                  const protectedSlot = isProtectedMegaRoutine(r);
                  return (
                    <div key={r.id} className="routine-tile">
                      <div>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                          <span className="tag-pill tag-neutral tnum">
                            {r.exerciseCount} exercises · {r.totalSets ?? 0}/
                            {HEVY_MAX_SETS_PER_ROUTINE} sets
                          </span>
                          {protectedSlot && (
                            <span className="tag-pill tag-amber" title="Protected against full overwrite">
                              Protected
                            </span>
                          )}
                        </div>
                        <div style={{ fontSize: 17, fontWeight: 750, marginTop: 10 }}>
                          {r.title}
                        </div>
                        {r.updatedAt && (
                          <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 2 }}>
                            Updated {new Date(r.updatedAt).toLocaleDateString()}
                          </div>
                        )}
                      </div>

                      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                        <button
                          type="button"
                          className="btn btn-sm btn-primary"
                          onClick={() => openSyncReviewModal("append", r.id)}
                        >
                          + Append Active Import
                        </button>
                        {!protectedSlot && (
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => openSyncReviewModal("replace", r.id)}
                          >
                            Replace Slot
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="rescue-box" style={{ marginTop: 16 }}>
                <div style={{ fontSize: 13.5, color: "var(--text-secondary)" }}>
                  {isConnected
                    ? "No routines found in your Hevy account yet. Import a workout video on the Import tab and push your first routine!"
                    : "Sign in with Hevy to view your live routines, set counts, and 1-tap Append targets."}
                </div>
              </div>
            )}
          </section>

          {sessionState?.managedRoutines && sessionState.managedRoutines.length > 0 && (
            <section className="surface-card">
              <h2 style={{ fontSize: 17, fontWeight: 750 }}>
                Progression-Tracked Routines ({sessionState.managedRoutines.length})
              </h2>
              <div className="routine-grid">
                {sessionState.managedRoutines.map((mr) => (
                  <div key={mr.hevyRoutineId} className="routine-tile">
                    <div>
                      <span className="tag-pill tag-emerald">Auto-Progression Active</span>
                      <div style={{ fontSize: 15.5, fontWeight: 700, marginTop: 8 }}>
                        {cleanDisplayArrows(mr.routineTitle)}
                      </div>
                      <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 3 }}>
                        Gym: {mr.gymProfileId}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 3: GYMS (Equipment Profile & 15s Video Scanner)               */}
      {/* ================================================================= */}
      {activeTab === "gyms" && (
        <div className="page-section">
          <div className="two-col">
            <section className="surface-card">
              <span className="tag-pill tag-blue">15-Second Room Scan</span>
              <h1 className="section-title" style={{ marginTop: 8 }}>
                Scan any hotel or apartment gym
              </h1>
              <p className="section-sub">
                Pan across the dumbbell rack and cable tower for 15 seconds. ReelToRack detects
                your max dumbbell weight, missing bars, and 10-lb cable stack jumps so every
                routine adapts automatically.
              </p>

              <div style={{ display: "flex", flexWrap: "wrap", gap: 10, marginTop: 16 }}>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={statusNotice?.kind === "loading"}
                  onClick={() => void handleRunDemoGymScan()}
                >
                  Run Sample Hotel Gym Scan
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
                  disabled={statusNotice?.kind === "loading"}
                  onClick={() => gymVideoInputRef.current?.click()}
                >
                  Upload Gym Video (.mp4 / .mov)
                </button>
              </div>

              {activeGym.scanNotes.length > 0 && (
                <div className="rescue-box" style={{ marginTop: 16 }}>
                  <div style={{ fontSize: 12.5, fontWeight: 700, color: "var(--accent-volt)" }}>
                    Profile Summary — {activeGym.name}
                  </div>
                  {activeGym.scanNotes.map((n, i) => (
                    <div key={i} style={{ fontSize: 13, color: "var(--text-secondary)" }}>
                      • {n}
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="surface-card">
              <h2 className="section-title">Equipment &amp; Weight Increments</h2>
              <p className="section-sub">
                Editing <strong>{activeGym.name}</strong> updates your active routine immediately.
              </p>

              <div className="two-col" style={{ marginTop: 14, gap: 10 }}>
                <label style={{ fontSize: 13, color: "var(--text-secondary)" }}>
                  Max Dumbbell ({activeGym.unitSystem})
                  <input
                    type="number"
                    className="text-input tnum"
                    style={{ width: "100%", marginTop: 5 }}
                    value={activeGym.increments.dumbbellMax}
                    onChange={(e) =>
                      void handleUpdateIncrement("dumbbellMax", Number(e.target.value || 50))
                    }
                  />
                </label>
                <label style={{ fontSize: 13, color: "var(--text-secondary)" }}>
                  Cable Stack Pin Step ({activeGym.unitSystem})
                  <select
                    className="text-input tnum"
                    style={{ width: "100%", marginTop: 5 }}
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
                <span>5-{activeGym.unitSystem} add-on micro-weight available on cable stacks</span>
              </label>

              <div style={{ fontWeight: 650, fontSize: 13, marginTop: 16, color: "var(--text-secondary)" }}>
                Available Stations
              </div>
              <div className="checkbox-grid">
                {HARDWARE_LABELS.map((hw) => (
                  <label key={hw.key} className="checkbox-item">
                    <input
                      type="checkbox"
                      checked={activeGym.specificHardware[hw.key]}
                      onChange={() => void handleToggleHardwareBit(hw.key)}
                    />
                    <span>{hw.label}</span>
                  </label>
                ))}
              </div>
            </section>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 4: ACTIVITY (Progression Receipts & 1-Tap Undo History)       */}
      {/* ================================================================= */}
      {activeTab === "activity" && (
        <div className="page-section">
          <div className="two-col">
            <section className="surface-card">
              <span className="tag-pill tag-volt">Post-Workout Autopilot</span>
              <h1 className="section-title" style={{ marginTop: 8 }}>
                Progression Receipts
              </h1>
              <p className="section-sub">
                When you finish a session in Hevy, ReelToRack bridges 10-lb stack jumps with rep
                milestones and paces chained complexes by your bottleneck lift.
              </p>

              <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 14 }}>
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={statusNotice?.kind === "loading"}
                  onClick={() => void handleSimulateWebhook("bridge_milestone")}
                >
                  Test +1 Rep Stack Milestone
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  disabled={statusNotice?.kind === "loading"}
                  onClick={() => void handleSimulateWebhook("clear_bridge_level_up")}
                >
                  Test Pin Level-Up &amp; 3× Complex
                </button>
              </div>

              <div className="exercise-list">
                {(sessionState?.webhookReceipts?.length ?? 0) === 0 ? (
                  <div className="rescue-box">
                    <div style={{ fontSize: 13, color: "var(--text-secondary)" }}>
                      No completed workout webhooks yet. Complete a routine in Hevy or run a test
                      progression above.
                    </div>
                  </div>
                ) : (
                  sessionState?.webhookReceipts.map((r) => (
                    <div key={r.workoutId} className="exercise-card">
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                        <span className="tag-pill tag-emerald">Routine Updated</span>
                        <span className="tag-pill tag-neutral tnum">
                          Volume: {r.totalMechanicalTonnageKg} kg
                        </span>
                      </div>
                      <div style={{ fontSize: 13.5, display: "flex", flexDirection: "column", gap: 4 }}>
                        {r.changesSummary.map((line, i) => (
                          <div key={i}>• {cleanDisplayArrows(line)}</div>
                        ))}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </section>

            <section className="surface-card">
              <span className="tag-pill tag-amber">Safety Backups</span>
              <h2 className="section-title" style={{ marginTop: 8 }}>
                Undo History
              </h2>
              <p className="section-sub">
                Every routine append, slot replacement, and post-workout progression saves a full
                snapshot first so you can restore the previous state in one tap.
              </p>

              <div className="exercise-list">
                {mergedSnapshots.length === 0 ? (
                  <div className="rescue-box">
                    <div style={{ fontSize: 13, color: "var(--text-secondary)" }}>
                      Backups appear here automatically whenever you push, append, or progress a
                      routine.
                    </div>
                  </div>
                ) : (
                  mergedSnapshots.map((snap) => (
                    <div key={snap.snapshotId} className="exercise-card">
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10 }}>
                        <div>
                          <span className="tag-pill tag-neutral">{snap.reason.replace(/_/g, " ")}</span>
                          <div style={{ fontSize: 13.5, fontWeight: 600, marginTop: 7 }}>
                            {cleanDisplayArrows(snap.summary)}
                          </div>
                          <div style={{ fontSize: 11.5, color: "var(--text-muted)", marginTop: 2 }}>
                            {new Date(snap.createdAtIso).toLocaleString()}
                          </div>
                        </div>
                        <button
                          type="button"
                          className="btn btn-sm"
                          disabled={statusNotice?.kind === "loading"}
                          onClick={() => void handleUndoSnapshot(snap)}
                        >
                          Restore
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </section>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* PRE-SYNC REVIEW & CONFIRMATION SHEET (Protects "All" Routine!)    */}
      {/* ================================================================= */}
      {showSyncModal && (
        <div
          className="modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowSyncModal(false);
          }}
        >
          <div className="modal-sheet" role="dialog" aria-modal="true" aria-label="Review Hevy Sync">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <h2 style={{ fontSize: 18, fontWeight: 750 }}>Push to Hevy</h2>
              <button
                type="button"
                className="icon-close"
                aria-label="Close sync review"
                onClick={() => setShowSyncModal(false)}
              >
                ×
              </button>
            </div>

            <div className="mode-grid">
              <button
                type="button"
                className={`mode-option ${syncModeChoice === "create" ? "active" : ""}`}
                onClick={() => setSyncModeChoice("create")}
              >
                <div style={{ fontSize: 13.5, fontWeight: 700 }}>New Routine</div>
                <div style={{ fontSize: 11.5, color: "var(--text-secondary)" }}>
                  1 full session ({existingRoutines.length}/{HEVY_FREE_TIER_ROUTINE_LIMIT} Free cap)
                </div>
              </button>
              <button
                type="button"
                className={`mode-option ${syncModeChoice === "append" ? "active" : ""}`}
                disabled={existingRoutines.length === 0}
                onClick={() => {
                  setSyncModeChoice("append");
                  if (!syncTargetRoutineId && existingRoutines[0]) {
                    const safe =
                      existingRoutines.find((r) => !isProtectedMegaRoutine(r)) ??
                      existingRoutines[0];
                    setSyncTargetRoutineId(safe.id);
                  }
                }}
              >
                <div style={{ fontSize: 13.5, fontWeight: 700 }}>Append Moves</div>
                <div style={{ fontSize: 11.5, color: "var(--text-secondary)" }}>
                  Keeps previous exercises
                </div>
              </button>
              <button
                type="button"
                className={`mode-option ${syncModeChoice === "replace" ? "active" : ""}`}
                disabled={existingRoutines.filter((r) => !isProtectedMegaRoutine(r)).length === 0}
                onClick={() => {
                  setSyncModeChoice("replace");
                  const nonProtected = existingRoutines.find((r) => !isProtectedMegaRoutine(r));
                  if (nonProtected) setSyncTargetRoutineId(nonProtected.id);
                }}
              >
                <div style={{ fontSize: 13.5, fontWeight: 700 }}>Replace Slot</div>
                <div style={{ fontSize: 11.5, color: "var(--text-secondary)" }}>
                  Saves 1-Tap Undo backup
                </div>
              </button>
            </div>

            {syncModeChoice === "create" ? (
              <label style={{ fontSize: 13, color: "var(--text-secondary)" }}>
                Routine Name (Folder: {BRAND.hevyDefaultFolderTitle})
                <input
                  type="text"
                  className="text-input"
                  style={{ width: "100%", marginTop: 6 }}
                  value={customRoutineTitle}
                  onChange={(e) => setCustomRoutineTitle(e.target.value)}
                />
              </label>
            ) : (
              <label style={{ fontSize: 13, color: "var(--text-secondary)" }}>
                {syncModeChoice === "append"
                  ? "Target Routine (all existing exercises will be preserved)"
                  : "Routine Slot to Replace (full Undo backup saved first)"}
                <select
                  className="text-input"
                  style={{ width: "100%", marginTop: 6 }}
                  value={syncTargetRoutineId}
                  onChange={(e) => setSyncTargetRoutineId(e.target.value)}
                >
                  {existingRoutines.map((r) => {
                    const locked = syncModeChoice === "replace" && isProtectedMegaRoutine(r);
                    return (
                      <option key={r.id} value={r.id} disabled={locked}>
                        {r.title} ({r.exerciseCount} exercises · {r.totalSets ?? 0}/
                        {HEVY_MAX_SETS_PER_ROUTINE} sets)
                        {locked ? " — Protected" : ""}
                      </option>
                    );
                  })}
                </select>
              </label>
            )}

            <div className="rescue-box" style={{ marginTop: 0 }}>
              <div style={{ fontSize: 13, display: "flex", justifyContent: "space-between" }}>
                <span style={{ color: "var(--text-secondary)" }}>Exercises in import</span>
                <strong className="tnum">
                  {plan.slots.length} ({compiledTotalSets} sets)
                </strong>
              </div>
              <div style={{ fontSize: 13, display: "flex", justifyContent: "space-between" }}>
                <span style={{ color: "var(--text-secondary)" }}>New Custom Exercises</span>
                <strong className="tnum">
                  {plan.newCustomMintCount} ({plan.existingCustomCount}/
                  {HEVY_FREE_TIER_CUSTOM_EXERCISE_LIMIT} Free cap used)
                </strong>
              </div>
            </div>

            <div style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
              <button type="button" className="btn" onClick={() => setShowSyncModal(false)}>
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void executeSyncToHevy()}
              >
                {syncModeChoice === "append"
                  ? "Confirm & Append →"
                  : syncModeChoice === "replace"
                    ? "Backup & Replace →"
                    : "Create Routine in Hevy →"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* API QUOTA & OPTIONAL BYOK GEMINI KEY MODAL (With explicit ×)      */}
      {/* ================================================================= */}
      {showByokModal && (
        <div
          className="modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowByokModal(false);
          }}
        >
          <div className="modal-sheet" role="dialog" aria-modal="true" aria-label="API Quota and Gemini Key">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <h2 style={{ fontSize: 18, fontWeight: 750 }}>Gemini Video Quota &amp; API Key</h2>
              <button
                type="button"
                className="icon-close"
                aria-label="Close API settings"
                onClick={() => setShowByokModal(false)}
              >
                ×
              </button>
            </div>
            <p style={{ fontSize: 13.5, color: "var(--text-secondary)" }}>
              Cached URLs, sample workouts, and gym equipment swaps cost <strong>0 credits</strong>.
              Add an optional Google AI Studio key below for unlimited personal video extractions
              (stored only in your browser&apos;s <code>sessionStorage</code>).
            </p>
            <input
              type="password"
              aria-label="Google AI Studio Gemini API Key"
              className="text-input"
              placeholder="Paste Google AI Studio key (optional)…"
              value={byokKey}
              onChange={(e) => {
                setByokKey(e.target.value);
                window.sessionStorage.setItem(BYOK_STORAGE_KEY, e.target.value.trim());
              }}
            />
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              {byokKey && (
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    setByokKey("");
                    window.sessionStorage.removeItem(BYOK_STORAGE_KEY);
                  }}
                >
                  Clear Key
                </button>
              )}
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => setShowByokModal(false)}
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* MOBILE FIXED BOTTOM NAVIGATION BAR (<= 760px)                     */}
      {/* ================================================================= */}
      <nav className="mobile-bottom-nav" aria-label="Mobile Primary">
        <button
          type="button"
          className={`mobile-tab ${activeTab === "import" ? "active" : ""}`}
          onClick={() => setActiveTab("import")}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
            <polyline points="7 10 12 15 17 10" />
            <line x1="12" y1="15" x2="12" y2="3" />
          </svg>
          <span>Import</span>
        </button>
        <button
          type="button"
          className={`mobile-tab ${activeTab === "routines" ? "active" : ""}`}
          onClick={() => setActiveTab("routines")}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <rect x="3" y="4" width="18" height="5" rx="1" />
            <rect x="3" y="13" width="18" height="7" rx="1" />
          </svg>
          <span>Routines</span>
        </button>
        <button
          type="button"
          className={`mobile-tab ${activeTab === "gyms" ? "active" : ""}`}
          onClick={() => setActiveTab("gyms")}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M6.5 6.5v11M17.5 6.5v11M3 9v6M21 9v6M6.5 12h11" />
          </svg>
          <span>Gyms</span>
        </button>
        <button
          type="button"
          className={`mobile-tab ${activeTab === "activity" ? "active" : ""}`}
          onClick={() => setActiveTab("activity")}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
          </svg>
          <span>Activity</span>
        </button>
      </nav>
    </div>
  );
}
