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
  folderId?: number | null;
  exerciseCount: number;
  totalSets?: number;
  updatedAt: string | null;
}

interface ExistingHevyFolderSummary {
  id: number;
  title: string;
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
  existingHevyFolders?: ExistingHevyFolderSummary[];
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
type BuildSourceMode = "video" | "gym_plan";
type GymPlanFocus = "full_body" | "upper" | "lower" | "push" | "pull" | "conditioning";

type StatusNotice = {
  kind: "loading" | "success" | "error";
  message: string;
  hevyDeepLink?: string;
  undoSnapshot?: StoredSnapshotItem;
  ctaLabel?: string;
  onCta?: () => void;
} | null;

const BYOK_STORAGE_KEY = "rtr_byok_gemini_key_session";
const THEME_STORAGE_KEY = "rtr_theme_pref_v1";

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

const GYM_PLAN_FOCUSES: Array<{ id: GymPlanFocus; title: string; desc: string }> = [
  { id: "full_body", title: "Full Body", desc: "Balanced squat/hinge, push & pull" },
  { id: "upper", title: "Upper Body", desc: "Chest, back, shoulders & arms" },
  { id: "lower", title: "Lower Body", desc: "Quads, hamstrings, glutes & calves" },
  { id: "push", title: "Push Session", desc: "Chest, delts & triceps" },
  { id: "pull", title: "Pull Session", desc: "Lats, upper back & biceps" },
  { id: "conditioning", title: "Complex & Core", desc: "Chained flow + anti-rotation" }
];

const QUICK_GYM_TEMPLATES: Array<{ label: string; basePresetId: string }> = [
  { label: "Office Gym", basePresetId: "hotel-50lb-10stack" },
  { label: "Regular Gym", basePresetId: "commercial-full" },
  { label: "Temp Hotel Gym", basePresetId: "hotel-50lb-10stack" },
  { label: "Home Garage", basePresetId: "garage-rack" }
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

function formatIncrementStepLabel(slot: CompiledExerciseSlot, unit: "lb" | "kg"): string {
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

function mergeGymsList(
  presets: readonly GymProfile[],
  serverGyms: readonly GymProfile[],
  localGyms: readonly GymProfile[],
  deletedIds: ReadonlySet<string>
): GymProfile[] {
  const byId = new Map<string, GymProfile>();
  for (const g of presets) {
    if (!deletedIds.has(g.id)) byId.set(g.id, g);
  }
  for (const g of serverGyms) {
    if (!deletedIds.has(g.id)) byId.set(g.id, g);
  }
  for (const g of localGyms) {
    if (!deletedIds.has(g.id)) byId.set(g.id, g);
  }
  return Array.from(byId.values());
}

export function ReelToRackStudio(props: {
  demoScenarios: DemoScenarioMeta[];
  initialScenarioId: string;
  initialGym: GymProfile;
  initialAgenticSteps: string[];
  initialExtract: VideoWorkoutExtract;
  initialPlan: CompiledRoutinePlan;
}) {
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [activeTab, setActiveTab] = useState<AppDestination>("import");
  const [buildMode, setBuildMode] = useState<BuildSourceMode>("video");

  const [gyms, setGyms] = useState<GymProfile[]>([...GYM_PRESETS]);
  const [localCustomGyms, setLocalCustomGyms] = useState<GymProfile[]>([]);
  const [deletedGymIds, setDeletedGymIds] = useState<string[]>([]);
  const [activeGym, setActiveGym] = useState<GymProfile>(props.initialGym);
  const [suggestedGymId, setSuggestedGymId] = useState<string | null>(null);

  // Gym Add / Rename / Live Camera state
  const [gymRenameDraft, setGymRenameDraft] = useState<string>(props.initialGym.name);
  const [isRenamingGym, setIsRenamingGym] = useState<boolean>(false);
  const [newGymNameInput, setNewGymNameInput] = useState<string>("");
  const [newGymTemplateId, setNewGymTemplateId] = useState<string>("hotel-50lb-10stack");

  const [cameraOpen, setCameraOpen] = useState<boolean>(false);
  const [cameraGymName, setCameraGymName] = useState<string>("Office Gym");
  const [capturedFrames, setCapturedFrames] = useState<string[]>([]);
  const [isRecordingClip, setIsRecordingClip] = useState<boolean>(false);
  const cameraVideoRef = useRef<HTMLVideoElement | null>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);

  // Gym-Based Plan Generator state
  const [planFocus, setPlanFocus] = useState<GymPlanFocus>("full_body");
  const [planDuration, setPlanDuration] = useState<30 | 45 | 60>(45);

  const [selectedDemoId, setSelectedDemoId] = useState<string | null>(props.initialScenarioId);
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
  const [customExerciseTitles, setCustomExerciseTitles] = useState<Record<number, string>>({});
  const [editingSlotTitleIdx, setEditingSlotTitleIdx] = useState<number | null>(null);
  const [slotTitleDraft, setSlotTitleDraft] = useState<string>("");

  const [useShortNames, setUseShortNames] = useState<boolean>(true);
  const [customRoutineTitle, setCustomRoutineTitle] = useState<string>(
    cleanDisplayArrows(props.initialPlan.hevyPostRoutinePayload.routine.title)
  );

  // Routine Rename state on Routines tab
  const [renamingRoutineId, setRenamingRoutineId] = useState<string | null>(null);
  const [routineRenameDraft, setRoutineRenameDraft] = useState<string>("");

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
  const [folderSelection, setFolderSelection] = useState<string>("none");
  const [newFolderNameInput, setNewFolderNameInput] = useState<string>("ReelToRack");

  const [statusNotice, setStatusNotice] = useState<StatusNotice>(null);
  const [sessionState, setSessionState] = useState<SessionState | null>(null);
  const [sessionLoaded, setSessionLoaded] = useState<boolean>(false);
  const [localSnapshots, setLocalSnapshots] = useState<StoredSnapshotItem[]>([]);

  const workoutClipInputRef = useRef<HTMLInputElement | null>(null);
  const gymVideoInputRef = useRef<HTMLInputElement | null>(null);

  // Persist local state (snapshots + custom/renamed gyms)
  const saveLocalAppState = useCallback(
    (next: {
      snapshots?: StoredSnapshotItem[];
      customGyms?: GymProfile[];
      deletedGymIds?: string[];
    }) => {
      try {
        const raw = window.localStorage.getItem(BRAND.localStorageKey);
        const current = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
        const merged = {
          ...current,
          ...(next.snapshots !== undefined ? { snapshots: next.snapshots } : {}),
          ...(next.customGyms !== undefined ? { customGyms: next.customGyms } : {}),
          ...(next.deletedGymIds !== undefined ? { deletedGymIds: next.deletedGymIds } : {})
        };
        window.localStorage.setItem(BRAND.localStorageKey, JSON.stringify(merged));
      } catch {
        // Ignore quota errors
      }
    },
    []
  );

  const stopCameraStream = useCallback(() => {
    if (cameraStreamRef.current) {
      cameraStreamRef.current.getTracks().forEach((t) => t.stop());
      cameraStreamRef.current = null;
    }
    setIsRecordingClip(false);
  }, []);

  useEffect(() => {
    return () => stopCameraStream();
  }, [stopCameraStream]);

  // Apply light/dark theme attribute cleanly
  useEffect(() => {
    const savedTheme = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (savedTheme === "dark" || savedTheme === "light") {
      setTheme(savedTheme);
      document.documentElement.setAttribute("data-theme", savedTheme);
    } else {
      document.documentElement.setAttribute("data-theme", "light");
    }
  }, []);

  const toggleTheme = () => {
    const next = theme === "light" ? "dark" : "light";
    setTheme(next);
    document.documentElement.setAttribute("data-theme", next);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // Ignore
    }
  };

  const refreshSession = useCallback(
    async (
      localGymsOverride?: GymProfile[],
      deletedOverride?: string[]
    ): Promise<SessionState | null> => {
      try {
        const res = await fetch("/api/session");
        if (!res.ok) {
          setSessionLoaded(true);
          return null;
        }
        const data = (await res.json()) as SessionState;
        setSessionState(data);
        setSessionLoaded(true);

        const mergedGyms = mergeGymsList(
          GYM_PRESETS,
          data.gyms ?? [],
          localGymsOverride ?? localCustomGyms,
          new Set(deletedOverride ?? deletedGymIds)
        );
        if (mergedGyms.length > 0) {
          setGyms(mergedGyms);
        }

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
    },
    [deletedGymIds, localCustomGyms]
  );

  useEffect(() => {
    const savedKey = window.sessionStorage.getItem(BYOK_STORAGE_KEY) ?? "";
    if (savedKey) setByokKey(savedKey);

    let loadedLocalGyms: GymProfile[] = [];
    let loadedDeletedIds: string[] = [];
    try {
      const savedLocal = window.localStorage.getItem(BRAND.localStorageKey);
      if (savedLocal) {
        const parsed = JSON.parse(savedLocal) as {
          snapshots?: StoredSnapshotItem[];
          customGyms?: GymProfile[];
          deletedGymIds?: string[];
        };
        if (Array.isArray(parsed.snapshots)) setLocalSnapshots(parsed.snapshots);
        if (Array.isArray(parsed.customGyms)) {
          loadedLocalGyms = parsed.customGyms;
          setLocalCustomGyms(parsed.customGyms);
        }
        if (Array.isArray(parsed.deletedGymIds)) {
          loadedDeletedIds = parsed.deletedGymIds;
          setDeletedGymIds(parsed.deletedGymIds);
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
      const liveSession = await refreshSession(loadedLocalGyms, loadedDeletedIds);
      if (hevyStatus) {
        const cleanUrl = new URL(window.location.href);
        cleanUrl.searchParams.delete("hevy");
        window.history.replaceState({}, "", cleanUrl.pathname + cleanUrl.search);

        if (hevyStatus === "connected") {
          if (liveSession?.connected) {
            setStatusNotice({
              kind: "success",
              message: `Connected to Hevy as @${liveSession.username ?? "lifter"}.`
            });
          } else {
            setStatusNotice({
              kind: "error",
              message: "Hevy session is not active in this browser — tap Connect Hevy in the top bar."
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
      nextShortNames: boolean = useShortNames,
      nextCustomExTitles: Record<number, string> = customExerciseTitles
    ) => {
      const res = await fetch("/api/routines/compile", {
        method: "POST",
        headers: buildHeaders(true),
        body: JSON.stringify({
          extract: nextExtract,
          gymProfile: nextGym,
          slotResolutionOverrides: nextOverrides,
          skipGymAdaptationSlots: nextSkips,
          useShortNames: nextShortNames,
          customExerciseTitles: nextCustomExTitles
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
    [buildHeaders, customExerciseTitles, useShortNames]
  );

  const persistGymChange = async (updatedGym: GymProfile) => {
    const nextLocal = [
      updatedGym,
      ...localCustomGyms.filter((g) => g.id !== updatedGym.id)
    ];
    setLocalCustomGyms(nextLocal);
    const nextAll = [updatedGym, ...gyms.filter((g) => g.id !== updatedGym.id)];
    setGyms(nextAll);
    setActiveGym(updatedGym);
    setGymRenameDraft(updatedGym.name);
    saveLocalAppState({ customGyms: nextLocal });

    await fetch("/api/gyms/scan", {
      method: "POST",
      headers: buildHeaders(true),
      body: JSON.stringify({ saveCustomGym: updatedGym })
    }).catch(() => undefined);
  };

  const handleSelectGym = async (gymId: string) => {
    const found = gyms.find((g) => g.id === gymId) ?? GYM_PRESETS[0]!;
    setActiveGym(found);
    setGymRenameDraft(found.name);
    setIsRenamingGym(false);
    setSuggestedGymId(null);
    await recompileDeterministic(extract, found, slotOverrides, skipSwapSlots);
  };

  const handleCreateNamedGym = async (labelOverride?: string, templateOverride?: string) => {
    const cleanName = (labelOverride ?? newGymNameInput).trim();
    if (!cleanName) {
      setStatusNotice({ kind: "error", message: "Enter a gym name (e.g. Office Gym)." });
      return;
    }
    const baseId = templateOverride ?? newGymTemplateId;
    const basePreset =
      GYM_PRESETS.find((g) => g.id === baseId) ??
      gyms.find((g) => g.id === baseId) ??
      GYM_PRESETS[0]!;

    const created: GymProfile = {
      ...basePreset,
      id: `gym-${Date.now().toString(36)}`,
      name: cleanName.slice(0, 64),
      source: "custom",
      scanNotes: [`Created from "${basePreset.name}" template — customize stations below.`]
    };

    setNewGymNameInput("");
    await persistGymChange(created);
    await recompileDeterministic(extract, created, slotOverrides, skipSwapSlots);
    setStatusNotice({
      kind: "success",
      message: `Added "${created.name}".`,
      ctaLabel: `Prepare Routine for ${created.name} →`,
      onCta: () => {
        setActiveTab("import");
        setBuildMode("gym_plan");
        void handleGenerateGymPlan(created, planFocus, planDuration);
      }
    });
  };

  const handleRenameActiveGym = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = gymRenameDraft.trim();
    if (!cleanName) return;
    const renamed: GymProfile = {
      ...activeGym,
      name: cleanName.slice(0, 64),
      source: activeGym.source === "preset" ? "custom" : activeGym.source
    };
    setIsRenamingGym(false);
    await persistGymChange(renamed);
    await recompileDeterministic(extract, renamed, slotOverrides, skipSwapSlots);
    setStatusNotice({ kind: "success", message: `Renamed gym to "${renamed.name}".` });
  };

  const handleDeleteActiveGym = async () => {
    if (gyms.length <= 1) return;
    const removedName = activeGym.name;
    const removedId = activeGym.id;
    const nextDeleted = Array.from(new Set([...deletedGymIds, removedId]));
    const nextLocal = localCustomGyms.filter((g) => g.id !== removedId);
    const remaining = gyms.filter((g) => g.id !== removedId);
    const fallback = remaining[0] ?? GYM_PRESETS[0]!;

    setDeletedGymIds(nextDeleted);
    setLocalCustomGyms(nextLocal);
    setGyms(remaining.length > 0 ? remaining : [...GYM_PRESETS]);
    setActiveGym(fallback);
    setGymRenameDraft(fallback.name);
    saveLocalAppState({ customGyms: nextLocal, deletedGymIds: nextDeleted });
    await recompileDeterministic(extract, fallback, slotOverrides, skipSwapSlots);
    setStatusNotice({ kind: "success", message: `Removed "${removedName}".` });
  };

  // Live Camera Gym Scanner (getUserMedia + Frame Snapshots + 6s Video Pan)
  const handleStartLiveCamera = async () => {
    setCapturedFrames([]);
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        gymVideoInputRef.current?.click();
        return;
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 } },
        audio: false
      });
      cameraStreamRef.current = stream;
      setCameraOpen(true);
      setTimeout(() => {
        if (cameraVideoRef.current) {
          cameraVideoRef.current.srcObject = stream;
          void cameraVideoRef.current.play().catch(() => undefined);
        }
      }, 60);
    } catch {
      setStatusNotice({
        kind: "error",
        message:
          "Camera permission was not granted in this browser — use Upload Video / Mobile Camera instead."
      });
    }
  };

  const handleSnapCameraFrame = () => {
    const vid = cameraVideoRef.current;
    if (!vid || vid.videoWidth === 0) return;
    const canvas = document.createElement("canvas");
    const scale = Math.min(1, 960 / vid.videoWidth);
    canvas.width = Math.round(vid.videoWidth * scale);
    canvas.height = Math.round(vid.videoHeight * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(vid, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL("image/jpeg", 0.82);
    setCapturedFrames((prev) => [...prev.slice(-3), dataUrl]);
  };

  const handleRecord6sCameraPan = () => {
    const stream = cameraStreamRef.current;
    if (!stream || typeof MediaRecorder === "undefined") {
      handleSnapCameraFrame();
      return;
    }
    setIsRecordingClip(true);
    const chunks: BlobPart[] = [];
    const recorder = new MediaRecorder(stream);
    recorder.ondataavailable = (ev) => {
      if (ev.data.size > 0) chunks.push(ev.data);
    };
    recorder.onstop = () => {
      setIsRecordingClip(false);
      stopCameraStream();
      setCameraOpen(false);
      const blob = new Blob(chunks, { type: recorder.mimeType || "video/webm" });
      const file = new File([blob], `${cameraGymName.trim() || "Scanned Gym"}.webm`, {
        type: blob.type || "video/webm"
      });
      void handleUploadGymVideo(file, cameraGymName.trim() || "Scanned Gym");
    };
    recorder.start();
    setTimeout(() => {
      if (recorder.state === "recording") recorder.stop();
    }, 6000);
  };

  const handleAnalyzeCapturedFrames = async () => {
    if (capturedFrames.length === 0) {
      handleSnapCameraFrame();
    }
    const framesToSend = capturedFrames.length > 0 ? capturedFrames : [];
    const targetName = cameraGymName.trim() || "Scanned Gym";
    stopCameraStream();
    setCameraOpen(false);
    setStatusNotice({
      kind: "loading",
      message: `Analyzing ${targetName} equipment from camera scan...`
    });

    try {
      const res = await fetch("/api/gyms/scan", {
        method: "POST",
        headers: buildHeaders(true),
        body: JSON.stringify({
          liveFrames: framesToSend.length > 0 ? framesToSend : ["placeholder"],
          gymName: targetName,
          unitSystem: activeGym.unitSystem
        })
      });
      const data = (await res.json()) as { gym?: GymProfile; error?: string };
      if (!res.ok || !data.gym) {
        setStatusNotice({ kind: "error", message: data.error ?? "Camera scan failed." });
        return;
      }
      const scanned = data.gym;
      await persistGymChange(scanned);
      await recompileDeterministic(extract, scanned, slotOverrides, skipSwapSlots);
      setStatusNotice({
        kind: "success",
        message: `Saved "${scanned.name}" from camera scan.`,
        ctaLabel: `Prepare Routine for ${scanned.name} →`,
        onCta: () => {
          setActiveTab("import");
          setBuildMode("gym_plan");
          void handleGenerateGymPlan(scanned, planFocus, planDuration);
        }
      });
    } catch {
      setStatusNotice({ kind: "error", message: "Camera scan request failed." });
    }
  };

  const handleGenerateGymPlan = async (
    gymOverride?: GymProfile,
    focusOverride?: GymPlanFocus,
    durationOverride?: 30 | 45 | 60
  ) => {
    const targetGym = gymOverride ?? activeGym;
    const targetFocus = focusOverride ?? planFocus;
    const targetDuration = durationOverride ?? planDuration;

    setSelectedDemoId(null);
    setSuggestedGymId(null);
    setSlotOverrides({});
    setSkipSwapSlots([]);
    setCustomExerciseTitles({});
    setStatusNotice({
      kind: "loading",
      message: `Preparing ${targetDuration}-min routine for ${targetGym.name}...`
    });

    try {
      const res = await fetch("/api/routines/plan", {
        method: "POST",
        headers: buildHeaders(true),
        body: JSON.stringify({
          gymProfile: targetGym,
          focus: targetFocus,
          durationMinutes: targetDuration,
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
        setStatusNotice({ kind: "error", message: data.error ?? "Could not prepare plan." });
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
        message: `Prepared "${data.plan.hevyPostRoutinePayload.routine.title}" using ${targetGym.name} equipment.`
      });
    } catch {
      setStatusNotice({ kind: "error", message: "Network error while generating routine." });
    }
  };

  const handleLoadDemoScenario = async (scenario: DemoScenarioMeta) => {
    setVideoUrlInput("");
    setCaptionFlowInput("");
    setUrlValidationError(null);
    setSocialClipPrompt(null);
    setSelectedDemoId(scenario.id);
    setSlotOverrides({});
    setSkipSwapSlots([]);
    setCustomExerciseTitles({});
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
    setCustomExerciseTitles({});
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
    setCustomExerciseTitles({});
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
    setCustomExerciseTitles({});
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

  const handleSaveSlotCustomTitle = async (slotIndex: number) => {
    const trimmed = slotTitleDraft.trim();
    setEditingSlotTitleIdx(null);
    if (!trimmed) return;
    const nextTitles = { ...customExerciseTitles, [slotIndex]: trimmed };
    setCustomExerciseTitles(nextTitles);
    await recompileDeterministic(
      extract,
      activeGym,
      slotOverrides,
      skipSwapSlots,
      useShortNames,
      nextTitles
    );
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

    const nextExtract: VideoWorkoutExtract = { ...extract, movements: mergedMovements };
    setExtract(nextExtract);
    setSlotOverrides({});
    setSkipSwapSlots([]);
    await recompileDeterministic(nextExtract, activeGym, {}, []);
    setStatusNotice({ kind: "success", message: `Merged sets into Exercise #${primaryIdx + 1}.` });
  };

  const persistLocalSnapshot = useCallback(
    (snap: StoredSnapshotItem) => {
      setLocalSnapshots((prev) => {
        const next = [snap, ...prev.filter((s) => s.snapshotId !== snap.snapshotId)].slice(0, 25);
        saveLocalAppState({ snapshots: next });
        return next;
      });
    },
    [saveLocalAppState]
  );

  // Rename an existing live Hevy routine in-place on the Routines tab
  const handleRenameHevyRoutine = async (routineId: string) => {
    const trimmed = routineRenameDraft.trim();
    if (!trimmed) return;
    setRenamingRoutineId(null);
    setStatusNotice({ kind: "loading", message: `Renaming routine to "${trimmed}" in Hevy...` });

    try {
      const res = await fetch("/api/hevy/routines/rename", {
        method: "POST",
        headers: buildHeaders(true),
        body: JSON.stringify({ routineId, newTitle: trimmed })
      });
      const data = (await res.json()) as {
        ok?: boolean;
        message?: string;
        backupSnapshot?: StoredSnapshotItem;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setStatusNotice({ kind: "error", message: data.error ?? "Rename failed." });
        return;
      }
      if (data.backupSnapshot) persistLocalSnapshot(data.backupSnapshot);
      await refreshSession();
      setStatusNotice({
        kind: "success",
        message: data.message ?? `Renamed routine to "${trimmed}".`,
        undoSnapshot: data.backupSnapshot
      });
    } catch {
      setStatusNotice({ kind: "error", message: "Network error while renaming routine." });
    }
  };

  const openSyncReviewModal = (
    presetMode?: "create" | "append" | "replace",
    presetTargetId?: string
  ) => {
    const routines = sessionState?.existingHevyRoutines ?? [];
    if (presetMode) {
      setSyncModeChoice(presetMode);
      if (presetTargetId) setSyncTargetRoutineId(presetTargetId);
    } else if (sessionState?.connected && routines.length >= HEVY_FREE_TIER_ROUTINE_LIMIT) {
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
        message: `"${targetMeta.title}" is protected (${targetMeta.exerciseCount} exercises) and cannot be overwritten.`
      });
      return;
    }

    const folderChoice =
      folderSelection === "none"
        ? { mode: "none" as const }
        : folderSelection === "new"
          ? { mode: "new" as const, newFolderTitle: newFolderNameInput.trim() || "ReelToRack" }
          : { mode: "existing" as const, folderId: Number(folderSelection) };

    setShowSyncModal(false);
    setStatusNotice({
      kind: "loading",
      message:
        mode === "append"
          ? `Saving undo backup & appending exercises to "${targetMeta?.title ?? "routine"}"...`
          : mode === "replace"
            ? `Saving undo backup & updating "${targetMeta?.title ?? "routine"}"...`
            : "Saving routine to Hevy..."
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
          customRoutineTitle: customRoutineTitle.trim() || null,
          customExerciseTitles,
          folderChoice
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
            "Free Hevy accounts support up to 4 routines. Choose Append below to add these exercises into an existing routine while keeping previous exercises."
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
        message: cleanDisplayArrows(data.message ?? "Saved to Hevy — Open Hevy to Train!"),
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
        body: JSON.stringify({ demoScan: true, gymName: cameraGymName.trim() || undefined })
      });
      const data = (await res.json()) as { gym?: GymProfile; error?: string };
      if (!res.ok || !data.gym) {
        setStatusNotice({ kind: "error", message: data.error ?? "Gym scan failed." });
        return;
      }
      const scanned = data.gym;
      await persistGymChange(scanned);
      await recompileDeterministic(extract, scanned, slotOverrides, skipSwapSlots);
      setStatusNotice({
        kind: "success",
        message: `Active gym updated to "${scanned.name}" (50 lb max DBs · 10 lb cable stack).`,
        ctaLabel: `Prepare Routine for ${scanned.name} →`,
        onCta: () => {
          setActiveTab("import");
          setBuildMode("gym_plan");
          void handleGenerateGymPlan(scanned, planFocus, planDuration);
        }
      });
    } catch {
      setStatusNotice({ kind: "error", message: "Gym scan failed." });
    }
  };

  const handleUploadGymVideo = async (file: File, nameOverride?: string) => {
    const chosenName =
      nameOverride?.trim() || cameraGymName.trim() || file.name.replace(/\.[^.]+$/, "");
    setStatusNotice({
      kind: "loading",
      message: `Analyzing "${chosenName}" equipment & weight stacks...`
    });
    try {
      const form = new FormData();
      form.append("file", file);
      form.append("gymName", chosenName);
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
      await persistGymChange(scanned);
      await recompileDeterministic(extract, scanned, slotOverrides, skipSwapSlots);
      setStatusNotice({
        kind: "success",
        message: `Saved gym "${scanned.name}" and adapted active routine.`,
        ctaLabel: `Prepare Routine for ${scanned.name} →`,
        onCta: () => {
          setActiveTab("import");
          setBuildMode("gym_plan");
          void handleGenerateGymPlan(scanned, planFocus, planDuration);
        }
      });
    } catch {
      setStatusNotice({ kind: "error", message: "Gym video upload failed." });
    }
  };

  const handleToggleHardwareBit = async (key: keyof GymProfile["specificHardware"]) => {
    const updated: GymProfile = {
      ...activeGym,
      id: activeGym.source === "preset" ? `custom-${activeGym.id}` : activeGym.id,
      source: "custom",
      specificHardware: {
        ...activeGym.specificHardware,
        [key]: !activeGym.specificHardware[key]
      }
    };
    await persistGymChange(updated);
    await recompileDeterministic(extract, updated, slotOverrides, skipSwapSlots);
  };

  const handleUpdateIncrement = async (
    field: "dumbbellMax" | "cableStackStep" | "cableHasAddOnMicroWeight",
    value: number | boolean
  ) => {
    const updated: GymProfile = {
      ...activeGym,
      id: activeGym.source === "preset" ? `custom-${activeGym.id}` : activeGym.id,
      source: "custom",
      increments: {
        ...activeGym.increments,
        [field]: value
      }
    };
    await persistGymChange(updated);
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
  const existingFolders = sessionState?.existingHevyFolders ?? [];
  const isConnected = Boolean(sessionState?.connected);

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

  const folderById = new Map(existingFolders.map((f) => [f.id, f.title]));

  return (
    <div className="app-shell">
      {/* ================================================================= */}
      {/* TOP BAR (Brand · 4-Tab Nav · Active Gym · Theme · Auth)           */}
      {/* ================================================================= */}
      <header className="top-header">
        <div className="brand-cluster">
          <div className="brand-logo">R2R</div>
          <div className="brand-title">
            <span>{BRAND.name}</span>
          </div>
        </div>

        <nav className="desktop-nav" aria-label="Primary">
          <button
            type="button"
            className={`nav-item ${activeTab === "import" ? "active" : ""}`}
            onClick={() => setActiveTab("import")}
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M12 3v12m0 0 4-4m-4 4-4-4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
            </svg>
            <span>Build</span>
          </button>
          <button
            type="button"
            className={`nav-item ${activeTab === "routines" ? "active" : ""}`}
            onClick={() => setActiveTab("routines")}
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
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
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M6.5 6.5v11M17.5 6.5v11M3 9v6M21 9v6M6.5 12h11" />
            </svg>
            <span>Gyms</span>
          </button>
          <button
            type="button"
            className={`nav-item ${activeTab === "activity" ? "active" : ""}`}
            onClick={() => setActiveTab("activity")}
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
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
            className="icon-btn"
            aria-label={theme === "light" ? "Switch to dark theme" : "Switch to light theme"}
            title={theme === "light" ? "Switch to dark theme" : "Switch to light theme"}
            onClick={toggleTheme}
          >
            {theme === "light" ? (
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
              </svg>
            ) : (
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="12" cy="12" r="5" />
                <path d="M12 1v2m0 18v2M4.22 4.22l1.42 1.42m12.72 12.72 1.42 1.42M1 12h2m18 0h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42" />
              </svg>
            )}
          </button>

          <button
            type="button"
            className="btn btn-sm"
            aria-label="API Quota and Gemini Key Settings"
            onClick={() => setShowByokModal(true)}
          >
            {byokKey.trim()
              ? "API Key"
              : `${sessionState?.costShield.remainingGlobalCalls ?? 150} left`}
          </button>

          {!sessionLoaded ? (
            <span className="tag-pill tag-neutral">…</span>
          ) : isConnected ? (
            <div style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              <span className="tag-pill tag-ok">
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
            <a href="/api/hevy/oauth/start" className="btn btn-primary btn-sm">
              Connect Hevy
            </a>
          )}
        </div>
      </header>

      {/* ================================================================= */}
      {/* UNIFIED STATUS BANNER                                             */}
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
            {statusNotice.ctaLabel && statusNotice.onCta && (
              <button type="button" className="btn btn-sm btn-primary" onClick={statusNotice.onCta}>
                {statusNotice.ctaLabel}
              </button>
            )}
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
      {/* TAB 1: BUILD (From Video / Reel  OR  Plan for My Gym)             */}
      {/* ================================================================= */}
      {activeTab === "import" && (
        <div className="page-section">
          <section className="surface-card">
            <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
              <div className="segmented-bar" role="tablist" aria-label="Routine Source">
                <button
                  type="button"
                  role="tab"
                  aria-selected={buildMode === "video"}
                  className={`segment-btn ${buildMode === "video" ? "active" : ""}`}
                  onClick={() => setBuildMode("video")}
                >
                  From Video or Reel
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={buildMode === "gym_plan"}
                  className={`segment-btn ${buildMode === "gym_plan" ? "active" : ""}`}
                  onClick={() => setBuildMode("gym_plan")}
                >
                  Plan for {activeGym.name.split("(")[0]!.trim()}
                </button>
              </div>

              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => setActiveTab("gyms")}
              >
                Gym: {activeGym.name} (Edit / Scan) →
              </button>
            </div>

            {buildMode === "video" ? (
              <>
                <h1 className="section-title" style={{ marginTop: 14 }}>
                  Import a workout video into Hevy
                </h1>
                <p className="section-sub">
                  Paste a YouTube video, Short, or Instagram Reel. Lifts match to Hevy&apos;s
                  library first, missing movements become Custom Exercises, and equipment adapts to{" "}
                  <strong>{activeGym.name}</strong>.
                </p>

                <form
                  className="url-form"
                  onSubmit={(e) => void handleExtractFromUrl(e)}
                  noValidate
                >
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

                <div
                  style={{
                    marginTop: 12,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    flexWrap: "wrap",
                    gap: 8
                  }}
                >
                  <span style={{ fontSize: 12.5, color: "var(--text-muted)" }}>
                    Sample workouts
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
                  <div className={`sub-box ${socialClipPrompt ? "highlight" : ""}`}>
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

                <div className="sample-grid">
                  {props.demoScenarios.map((sc) => (
                    <button
                      key={sc.id}
                      type="button"
                      className={`sample-card ${selectedDemoId === sc.id ? "selected" : ""}`}
                      onClick={() => void handleLoadDemoScenario(sc)}
                    >
                      <span className="tag-pill tag-neutral">{sc.badge}</span>
                      <div className="sample-card-title">{cleanDisplayArrows(sc.title)}</div>
                      <div className="sample-card-sub">{sc.subtitle}</div>
                    </button>
                  ))}
                </div>

                {suggestedGymObj && (
                  <div className="inline-callout" style={{ marginTop: 12 }}>
                    <span>
                      Keeping your active gym (<strong>{activeGym.name}</strong>). Preview how this
                      workout adapts for <strong>{suggestedGymObj.name}</strong>?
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
              </>
            ) : (
              /* GYM-TAILORED ROUTINE PLANNER */
              <div style={{ marginTop: 14 }}>
                <h1 className="section-title">
                  Prepare a routine for {activeGym.name}
                </h1>
                <p className="section-sub">
                  Generates a balanced session using only the stations and weight increments
                  available in <strong>{activeGym.name}</strong> (max dumbbell:{" "}
                  {activeGym.increments.dumbbellMax} {activeGym.unitSystem}).
                </p>

                <div className="focus-grid">
                  {GYM_PLAN_FOCUSES.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      className={`focus-pill ${planFocus === f.id ? "active" : ""}`}
                      onClick={() => setPlanFocus(f.id)}
                    >
                      <div style={{ fontSize: 13.5, fontWeight: 700 }}>{f.title}</div>
                      <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>{f.desc}</div>
                    </button>
                  ))}
                </div>

                <div
                  style={{
                    marginTop: 14,
                    display: "flex",
                    flexWrap: "wrap",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 12
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <span style={{ fontSize: 13, color: "var(--text-secondary)" }}>Duration:</span>
                    {([30, 45, 60] as const).map((mins) => (
                      <button
                        key={mins}
                        type="button"
                        className={`btn btn-sm ${planDuration === mins ? "btn-primary" : ""}`}
                        onClick={() => setPlanDuration(mins)}
                      >
                        {mins} min
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={statusNotice?.kind === "loading"}
                    onClick={() => void handleGenerateGymPlan()}
                  >
                    Generate Routine →
                  </button>
                </div>
              </div>
            )}
          </section>

          {/* Compiled Routine Preview Surface */}
          <section className="surface-card">
            <div className="blueprint-header">
              <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 7 }}>
                <span className="tag-pill tag-neutral tnum">
                  {plan.slots.length} exercises · {compiledTotalSets}/{HEVY_MAX_SETS_PER_ROUTINE}{" "}
                  sets
                </span>
                <span className="tag-pill tag-neutral tnum">
                  Custom Moves: {plan.newCustomMintCount} new ({plan.existingCustomCount}/
                  {HEVY_FREE_TIER_CUSTOM_EXERCISE_LIMIT} Free cap)
                </span>
                {swapCount > 0 && (
                  <span className="tag-pill tag-warn">
                    {swapCount} adapted for {plan.gymProfileName}
                  </span>
                )}
              </div>

              <div className="blueprint-title-row">
                <div style={{ display: "flex", alignItems: "center", gap: 8, flex: 1, minWidth: 240 }}>
                  <input
                    type="text"
                    aria-label="Hevy Routine Name"
                    className="title-edit-input"
                    placeholder="Routine name in Hevy…"
                    value={customRoutineTitle}
                    onChange={(e) => setCustomRoutineTitle(e.target.value)}
                  />
                </div>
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
                {extract.routineSummary} · Est. {extract.estimatedMinutes} min · Tap the routine
                title above to rename before saving.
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
                      <div style={{ display: "flex", alignItems: "flex-start", gap: 11, minWidth: 0, flex: 1 }}>
                        <span className="exercise-index">{slot.slotIndex + 1}</span>
                        <div style={{ minWidth: 0, flex: 1 }}>
                          {editingSlotTitleIdx === slot.slotIndex ? (
                            <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                              <input
                                type="text"
                                aria-label="Custom Exercise Name"
                                className="text-input"
                                style={{ minHeight: 34, padding: "4px 10px", fontSize: 14, maxWidth: 300 }}
                                value={slotTitleDraft}
                                onChange={(e) => setSlotTitleDraft(e.target.value)}
                              />
                              <button
                                type="button"
                                className="btn btn-sm btn-primary"
                                onClick={() => void handleSaveSlotCustomTitle(slot.slotIndex)}
                              >
                                Save
                              </button>
                              <button
                                type="button"
                                className="btn btn-sm"
                                onClick={() => setEditingSlotTitleIdx(null)}
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                              <span className="exercise-name">
                                {cleanDisplayArrows(slot.finalDisplayName)}
                              </span>
                              {slot.resolution === "CUSTOM_MINT" && (
                                <button
                                  type="button"
                                  className="btn btn-sm btn-ghost"
                                  style={{ padding: "2px 7px", minHeight: 26, fontSize: 11.5 }}
                                  onClick={() => {
                                    setEditingSlotTitleIdx(slot.slotIndex);
                                    setSlotTitleDraft(cleanDisplayArrows(slot.finalDisplayName));
                                  }}
                                >
                                  Rename
                                </button>
                              )}
                            </div>
                          )}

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
                              <span className="tag-pill tag-neutral">Hevy Library</span>
                            )}
                            {slot.resolution === "CUSTOM_MINT" && (
                              <span className="tag-pill tag-brand">
                                Custom Move · {slot.customDraft?.exercise.equipment_category} ·{" "}
                                {slot.customDraft?.exercise.muscle_group}
                              </span>
                            )}
                            {slot.resolution === "NATIVE_FALLBACK" && (
                              <span className="tag-pill tag-warn">Library Fallback</span>
                            )}
                            {slot.complexMultiplier > 1 && (
                              <span className="tag-pill tag-neutral">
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

            <div className="sync-bar">
              <div style={{ fontSize: 13.5, color: "var(--text-secondary)", maxWidth: 520 }}>
                {isConnected
                  ? existingRoutines.length >= HEVY_FREE_TIER_ROUTINE_LIMIT
                    ? `You have ${existingRoutines.length} routines in Hevy. Append these moves onto an existing routine (keeping previous exercises) or replace a slot with 1-Tap Undo.`
                    : "Save as a new routine in Hevy (choose folder or My Routines) or append onto an existing routine."
                  : "Connect your Hevy account to save routines directly to your phone, or run a sandbox preview."}
              </div>

              <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10 }}>
                {isConnected ? (
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={statusNotice?.kind === "loading"}
                    onClick={() => openSyncReviewModal()}
                  >
                    Save to Hevy →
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
                    <a href="/api/hevy/oauth/start" className="btn btn-primary">
                      Connect Hevy →
                    </a>
                  </>
                )}
              </div>
            </div>

            <details className="tech-disclosure">
              <summary>
                <span>Technical &amp; Hevy API Details</span>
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
      {/* TAB 2: ROUTINES (Rename in Hevy · Folders Explained · Append)     */}
      {/* ================================================================= */}
      {activeTab === "routines" && (
        <div className="page-section">
          <section className="surface-card">
            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                justifyContent: "space-between",
                alignItems: "center",
                gap: 12
              }}
            >
              <div>
                <h1 className="section-title">Your Hevy Routines</h1>
                <p className="section-sub">
                  Rename any routine directly in Hevy, append new exercises while keeping previous
                  ones, or replace a slot with automatic Undo backup.
                </p>
              </div>
              {!isConnected && (
                <a href="/api/hevy/oauth/start" className="btn btn-primary">
                  Connect Hevy
                </a>
              )}
            </div>

            {/* Clear Plain-English Guide: Folders vs Routines vs Exercises */}
            <div className="hierarchy-grid">
              <div className="hierarchy-item">
                <strong>1. Folders (Optional Groups)</strong>
                Collapsible sections on Hevy&apos;s Workout tab (e.g., <em>Main Split</em>,{" "}
                <em>Travel</em>). Routines without a folder live in <em>My Routines</em>.
              </div>
              <div className="hierarchy-item">
                <strong>2. Routines (4 Free · Unlimited Pro)</strong>
                A single gym session you tap <em>Start Routine</em> on (e.g., <em>Push</em>,{" "}
                <em>Legs</em>, <em>Flows</em>). Up to 150 total sets per routine.
              </div>
              <div className="hierarchy-item">
                <strong>3. Exercises (7 Custom Free)</strong>
                Individual lifts inside a routine. Matching Hevy&apos;s 400+ official templates
                uses 0 custom slots and keeps your PR charts intact.
              </div>
            </div>

            {isConnected && existingRoutines.length > 0 ? (
              <div className="routine-grid">
                {existingRoutines.map((r) => {
                  const protectedSlot = isProtectedMegaRoutine(r);
                  const folderName =
                    r.folderId != null ? folderById.get(r.folderId) ?? "Folder" : "My Routines";
                  const isRenamingThis = renamingRoutineId === r.id;

                  return (
                    <div key={r.id} className="routine-tile">
                      <div>
                        <div
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                            gap: 8,
                            flexWrap: "wrap"
                          }}
                        >
                          <span className="tag-pill tag-neutral tnum">
                            {folderName} · {r.exerciseCount} ex · {r.totalSets ?? 0}/
                            {HEVY_MAX_SETS_PER_ROUTINE} sets
                          </span>
                          {protectedSlot && (
                            <span
                              className="tag-pill tag-warn"
                              title="Protected against full overwrite"
                            >
                              Protected
                            </span>
                          )}
                        </div>

                        {isRenamingThis ? (
                          <div style={{ display: "flex", gap: 6, marginTop: 10 }}>
                            <input
                              type="text"
                              aria-label="New Routine Title"
                              className="text-input"
                              style={{ minHeight: 34, padding: "5px 10px", fontSize: 14 }}
                              value={routineRenameDraft}
                              onChange={(e) => setRoutineRenameDraft(e.target.value)}
                            />
                            <button
                              type="button"
                              className="btn btn-sm btn-primary"
                              onClick={() => void handleRenameHevyRoutine(r.id)}
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm"
                              onClick={() => setRenamingRoutineId(null)}
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <div
                            style={{
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "space-between",
                              gap: 8,
                              marginTop: 10
                            }}
                          >
                            <div style={{ fontSize: 16.5, fontWeight: 750 }}>{r.title}</div>
                            <button
                              type="button"
                              className="btn btn-sm btn-ghost"
                              onClick={() => {
                                setRenamingRoutineId(r.id);
                                setRoutineRenameDraft(r.title);
                              }}
                            >
                              Rename
                            </button>
                          </div>
                        )}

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
                          + Append Active Routine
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
              <div className="sub-box" style={{ marginTop: 16 }}>
                <div style={{ fontSize: 13.5, color: "var(--text-secondary)" }}>
                  {isConnected
                    ? "No routines found in your Hevy account yet. Build or import a workout on the Build tab!"
                    : "Sign in with Hevy to view, rename, and append into your live routines."}
                </div>
              </div>
            )}
          </section>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 3: GYMS (Add / Rename Gym · Live Camera Scan · Equipment)     */}
      {/* ================================================================= */}
      {activeTab === "gyms" && (
        <div className="page-section">
          {/* Gym Roster + Quick Add ("Office Gym", "Regular Gym", "Temp Hotel Gym") */}
          <section className="surface-card">
            <h1 className="section-title">My Gyms</h1>
            <p className="section-sub">
              Save separate equipment profiles for your <strong>Regular Gym</strong>,{" "}
              <strong>Office Gym</strong>, or <strong>Temp Hotel Gym</strong>. Switching gyms
              instantly adapts weights and swaps missing equipment.
            </p>

            <div className="gym-pills-row">
              {gyms.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  className={`gym-chip ${activeGym.id === g.id ? "active" : ""}`}
                  onClick={() => void handleSelectGym(g.id)}
                >
                  {g.name}
                </button>
              ))}
            </div>

            <div className="sub-box" style={{ marginTop: 14 }}>
              <div style={{ fontSize: 13, fontWeight: 650 }}>
                Add a New Gym (or quick-create a preset)
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                {QUICK_GYM_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.label}
                    type="button"
                    className="btn btn-sm"
                    onClick={() => void handleCreateNamedGym(tpl.label, tpl.basePresetId)}
                  >
                    + {tpl.label}
                  </button>
                ))}
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                <input
                  type="text"
                  aria-label="New Gym Name"
                  className="text-input"
                  style={{ minHeight: 38, fontSize: 13.5 }}
                  placeholder="Custom gym name (e.g. Building B Office Gym, Hilton Austin)…"
                  value={newGymNameInput}
                  onChange={(e) => setNewGymNameInput(e.target.value)}
                />
                <select
                  aria-label="Starting Equipment Template"
                  className="select-control"
                  value={newGymTemplateId}
                  onChange={(e) => setNewGymTemplateId(e.target.value)}
                >
                  <option value="hotel-50lb-10stack">Compact / Office / Hotel (DBs ≤ 50 lb)</option>
                  <option value="commercial-full">Full Commercial Gym</option>
                  <option value="commercial-no-ez-10stack">Neighborhood Gym (10-lb Stacks)</option>
                  <option value="garage-rack">Home / Garage Barbell Rack</option>
                </select>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => void handleCreateNamedGym()}
                >
                  Add Gym
                </button>
              </div>
            </div>
          </section>

          <div className="two-col">
            {/* Live Camera & Video Gym Scanner */}
            <section className="surface-card">
              <span className="tag-pill tag-brand">Camera Scan</span>
              <h2 className="section-title" style={{ marginTop: 8 }}>
                Scan equipment with your camera
              </h2>
              <p className="section-sub">
                Open your phone or laptop camera, pan across the dumbbell rack and cable tower, and
                prepare a tailored routine for that room.
              </p>

              <label style={{ display: "block", fontSize: 13, color: "var(--text-secondary)", marginTop: 12 }}>
                Name for scanned gym
                <input
                  type="text"
                  aria-label="Scanned Gym Name"
                  className="text-input"
                  style={{ width: "100%", marginTop: 5, minHeight: 38 }}
                  placeholder="e.g. Office Gym, Temp Hotel Gym…"
                  value={cameraGymName}
                  onChange={(e) => setCameraGymName(e.target.value)}
                />
              </label>

              <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 12 }}>
                {!cameraOpen ? (
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={statusNotice?.kind === "loading"}
                    onClick={() => void handleStartLiveCamera()}
                  >
                    Open Live Camera
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn"
                    onClick={() => {
                      stopCameraStream();
                      setCameraOpen(false);
                    }}
                  >
                    Close Camera
                  </button>
                )}

                <input
                  ref={gymVideoInputRef}
                  type="file"
                  accept="video/mp4,video/quicktime,video/webm"
                  capture="environment"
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
                  Upload Video (.mp4 / .mov)
                </button>

                <button
                  type="button"
                  className="btn"
                  disabled={statusNotice?.kind === "loading"}
                  onClick={() => void handleRunDemoGymScan()}
                >
                  Sample Hotel Scan
                </button>
              </div>

              {cameraOpen && (
                <div className="camera-box">
                  <video ref={cameraVideoRef} className="camera-video" playsInline muted autoPlay />
                  {capturedFrames.length > 0 && (
                    <div className="frame-strip">
                      {capturedFrames.map((src, idx) => (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          key={idx}
                          src={src}
                          alt={`Captured equipment frame ${idx + 1}`}
                          className="frame-thumb"
                        />
                      ))}
                    </div>
                  )}
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={handleSnapCameraFrame}
                    >
                      Snap Equipment Frame ({capturedFrames.length}/4)
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={isRecordingClip}
                      onClick={handleRecord6sCameraPan}
                    >
                      {isRecordingClip ? "Recording 6s Pan…" : "Record 6s Video Pan"}
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      onClick={() => void handleAnalyzeCapturedFrames()}
                    >
                      Save &amp; Analyze Gym →
                    </button>
                  </div>
                </div>
              )}

              {activeGym.scanNotes.length > 0 && (
                <div className="sub-box" style={{ marginTop: 14 }}>
                  <div style={{ fontSize: 12.5, fontWeight: 700 }}>
                    Notes — {activeGym.name}
                  </div>
                  {activeGym.scanNotes.map((n, i) => (
                    <div key={i} style={{ fontSize: 12.5, color: "var(--text-secondary)" }}>
                      • {n}
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Active Gym Rename, Delete, Plan CTA & Station Toggles */}
            <section className="surface-card">
              <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                {isRenamingGym ? (
                  <form
                    onSubmit={(e) => void handleRenameActiveGym(e)}
                    style={{ display: "flex", gap: 6, flex: 1 }}
                  >
                    <input
                      type="text"
                      aria-label="Rename Active Gym"
                      className="text-input"
                      style={{ minHeight: 36, fontSize: 15, fontWeight: 700 }}
                      value={gymRenameDraft}
                      onChange={(e) => setGymRenameDraft(e.target.value)}
                    />
                    <button type="submit" className="btn btn-sm btn-primary">
                      Save
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => {
                        setIsRenamingGym(false);
                        setGymRenameDraft(activeGym.name);
                      }}
                    >
                      Cancel
                    </button>
                  </form>
                ) : (
                  <>
                    <h2 className="section-title">{activeGym.name}</h2>
                    <div style={{ display: "flex", gap: 6 }}>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => {
                          setGymRenameDraft(activeGym.name);
                          setIsRenamingGym(true);
                        }}
                      >
                        Rename
                      </button>
                      {gyms.length > 1 && (
                        <button
                          type="button"
                          className="btn btn-sm btn-danger"
                          onClick={() => void handleDeleteActiveGym()}
                        >
                          Delete
                        </button>
                      )}
                    </div>
                  </>
                )}
              </div>

              <div style={{ marginTop: 10 }}>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => {
                    setActiveTab("import");
                    setBuildMode("gym_plan");
                    void handleGenerateGymPlan(activeGym, planFocus, planDuration);
                  }}
                >
                  Prepare a Routine for {activeGym.name} →
                </button>
              </div>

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

              <div
                style={{
                  fontWeight: 650,
                  fontSize: 13,
                  marginTop: 14,
                  color: "var(--text-secondary)"
                }}
              >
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
      {/* TAB 4: ACTIVITY (Progression Receipts & Undo History)             */}
      {/* ================================================================= */}
      {activeTab === "activity" && (
        <div className="page-section">
          <div className="two-col">
            <section className="surface-card">
              <span className="tag-pill tag-brand">Post-Workout Progression</span>
              <h1 className="section-title" style={{ marginTop: 8 }}>
                Progression Receipts
              </h1>
              <p className="section-sub">
                When you log a workout in Hevy, ReelToRack bridges 10-lb stack jumps with rep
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
                  <div className="sub-box">
                    <div style={{ fontSize: 13, color: "var(--text-secondary)" }}>
                      No completed workout webhooks yet. Complete a routine in Hevy or run a test
                      progression above.
                    </div>
                  </div>
                ) : (
                  sessionState?.webhookReceipts.map((r) => (
                    <div key={r.workoutId} className="exercise-card">
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                        <span className="tag-pill tag-ok">Routine Updated</span>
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
              <span className="tag-pill tag-neutral">Backups</span>
              <h2 className="section-title" style={{ marginTop: 8 }}>
                Undo History
              </h2>
              <p className="section-sub">
                Every routine rename, append, slot replacement, and progression update saves a
                snapshot first so you can restore the previous state in one tap.
              </p>

              <div className="exercise-list">
                {mergedSnapshots.length === 0 ? (
                  <div className="sub-box">
                    <div style={{ fontSize: 13, color: "var(--text-secondary)" }}>
                      Backups appear here automatically whenever you rename, append, or update a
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
      {/* SAVE TO HEVY MODAL (Folder Picker + Routine Rename + "All" Guard) */}
      {/* ================================================================= */}
      {showSyncModal && (
        <div
          className="modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowSyncModal(false);
          }}
        >
          <div className="modal-sheet" role="dialog" aria-modal="true" aria-label="Save to Hevy">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <h2 style={{ fontSize: 18, fontWeight: 750 }}>Save to Hevy</h2>
              <button
                type="button"
                className="icon-close"
                aria-label="Close save dialog"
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
                  1 session ({existingRoutines.length}/{HEVY_FREE_TIER_ROUTINE_LIMIT} Free cap)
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
              <>
                <label style={{ fontSize: 13, color: "var(--text-secondary)" }}>
                  Routine Name
                  <input
                    type="text"
                    className="text-input"
                    style={{ width: "100%", marginTop: 5 }}
                    value={customRoutineTitle}
                    onChange={(e) => setCustomRoutineTitle(e.target.value)}
                  />
                </label>

                <label style={{ fontSize: 13, color: "var(--text-secondary)" }}>
                  Destination Folder in Hevy
                  <select
                    className="text-input"
                    style={{ width: "100%", marginTop: 5 }}
                    value={folderSelection}
                    onChange={(e) => setFolderSelection(e.target.value)}
                  >
                    <option value="none">My Routines (No Folder)</option>
                    {existingFolders.map((f) => (
                      <option key={f.id} value={String(f.id)}>
                        Folder: {f.title}
                      </option>
                    ))}
                    <option value="new">+ Create New Folder…</option>
                  </select>
                </label>

                {folderSelection === "new" && (
                  <label style={{ fontSize: 13, color: "var(--text-secondary)" }}>
                    New Folder Name
                    <input
                      type="text"
                      className="text-input"
                      style={{ width: "100%", marginTop: 5 }}
                      value={newFolderNameInput}
                      onChange={(e) => setNewFolderNameInput(e.target.value)}
                    />
                  </label>
                )}
              </>
            ) : (
              <>
                <label style={{ fontSize: 13, color: "var(--text-secondary)" }}>
                  {syncModeChoice === "append"
                    ? "Target Routine (all existing exercises stay intact)"
                    : "Routine Slot to Replace (Undo backup saved first)"}
                  <select
                    className="text-input"
                    style={{ width: "100%", marginTop: 5 }}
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

                {syncModeChoice === "replace" && (
                  <label style={{ fontSize: 13, color: "var(--text-secondary)" }}>
                    New Routine Name
                    <input
                      type="text"
                      className="text-input"
                      style={{ width: "100%", marginTop: 5 }}
                      value={customRoutineTitle}
                      onChange={(e) => setCustomRoutineTitle(e.target.value)}
                    />
                  </label>
                )}
              </>
            )}

            <div className="sub-box" style={{ marginTop: 0 }}>
              <div style={{ fontSize: 13, display: "flex", justifyContent: "space-between" }}>
                <span style={{ color: "var(--text-secondary)" }}>Exercises to sync</span>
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
                    : "Save Routine in Hevy →"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* API QUOTA & OPTIONAL BYOK GEMINI KEY MODAL                        */}
      {/* ================================================================= */}
      {showByokModal && (
        <div
          className="modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowByokModal(false);
          }}
        >
          <div
            className="modal-sheet"
            role="dialog"
            aria-modal="true"
            aria-label="API Quota and Gemini Key"
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <h2 style={{ fontSize: 18, fontWeight: 750 }}>Video Quota &amp; API Key</h2>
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
              Cached URLs, gym-planned workouts, and equipment swaps use <strong>0 credits</strong>.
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
            <path d="M12 3v12m0 0 4-4m-4 4-4-4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
          </svg>
          <span>Build</span>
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
