"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BRAND,
  CompiledRoutinePlan,
  ExtractedMovement,
  GYM_PRESETS,
  GymProfile,
  HevyEquipmentCategory,
  HEVY_MAX_SETS_PER_ROUTINE,
  VideoWorkoutExtract
} from "@reeltorack/shared";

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
  username: string | null;
  gyms: GymProfile[];
  existingHevyRoutines?: ExistingHevyRoutineSummary[];
  existingHevyFolders?: ExistingHevyFolderSummary[];
}

type TabId = "workout" | "routines" | "gym";
type WorkoutSourceMode = "link" | "generate";
type GymPlanFocus = "push" | "pull" | "lower" | "upper" | "full_body" | "conditioning";
type SyncMode = "create" | "append" | "replace";
type HardwareKey = keyof GymProfile["specificHardware"];

interface LocalPersistedState {
  activeGymId?: string;
  gyms?: GymProfile[];
}

interface PersistedDraftWorkout {
  extract: VideoWorkoutExtract;
  plan: CompiledRoutinePlan;
  workoutTitle: string;
  titleTouched: boolean;
  slotOverrides: Record<number, "CUSTOM_MINT" | "NATIVE_FALLBACK">;
  customExTitles: Record<number, string>;
}

const LOCAL_STATE_KEY = "reeltorack_hevy_state_v1";
const DRAFT_STORAGE_KEY = "rtr_active_draft_v1";
const BYOK_STORAGE_KEY = "rtr_byok_gemini_key_session";
const THEME_STORAGE_KEY = "rtr_theme_pref_v1";

const DEFAULT_MY_GYM: GymProfile = {
  ...GYM_PRESETS[0]!,
  id: "my-gym-default",
  name: "My Gym",
  source: "custom"
};

type EquipmentGridEntry =
  | { id: string; label: string; mode: "category"; category: HevyEquipmentCategory }
  | { id: string; label: string; mode: "hardware"; key: HardwareKey };

const EQUIPMENT_GRID_ITEMS: ReadonlyArray<EquipmentGridEntry> = [
  { id: "cat-dumbbell", label: "Dumbbells", mode: "category", category: "dumbbell" },
  { id: "cat-kettlebell", label: "Kettlebells", mode: "category", category: "kettlebell" },
  { id: "hw-barbell", label: "Barbell", mode: "hardware", key: "barbell_olympic" },
  { id: "hw-ez", label: "EZ-Bar", mode: "hardware", key: "ez_curl_bar" },
  { id: "hw-trap", label: "Trap Bar", mode: "hardware", key: "trap_bar" },
  { id: "hw-bench", label: "Bench", mode: "hardware", key: "adjustable_bench" },
  { id: "hw-cables", label: "Cables", mode: "hardware", key: "dual_adjustable_cable" },
  { id: "hw-pulldown", label: "Lat Pulldown", mode: "hardware", key: "lat_pulldown_station" },
  { id: "hw-row", label: "Cable Row", mode: "hardware", key: "seated_row_cable" },
  { id: "hw-smith", label: "Smith", mode: "hardware", key: "smith_machine" },
  { id: "hw-legpress", label: "Leg Press", mode: "hardware", key: "leg_press" },
  { id: "hw-hacksquat", label: "Hack Squat", mode: "hardware", key: "hack_or_pendulum_squat" },
  { id: "hw-legcurl", label: "Leg Ext / Curl", mode: "hardware", key: "leg_extension_curl" },
  { id: "hw-pecdeck", label: "Pec Deck", mode: "hardware", key: "pec_deck_fly" },
  { id: "hw-pullup", label: "Pull-Up Bar", mode: "hardware", key: "pullup_bar" },
  { id: "hw-dip", label: "Dip Bars", mode: "hardware", key: "dip_bars" }
];

const DB_CAPS_LB = [35, 50, 60, 75, 100, 120] as const;
const DB_CAPS_KG = [15, 20, 25, 30, 40, 50] as const;
const CABLE_STEPS_LB = [5, 10, 15] as const;
const CABLE_STEPS_KG = [2.5, 5, 7.5] as const;

const MUSCLE_TILES: ReadonlyArray<{ id: GymPlanFocus; label: string }> = [
  { id: "push", label: "Push" },
  { id: "pull", label: "Pull" },
  { id: "lower", label: "Legs" },
  { id: "upper", label: "Upper" },
  { id: "full_body", label: "Full Body" },
  { id: "conditioning", label: "Core & Flow" }
];

const SUPPORTED_VIDEO_HOSTS = ["youtube.com", "youtu.be", "instagram.com", "tiktok.com"];

function isValidVideoUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw.trim());
    const host = parsed.hostname.toLowerCase();
    return SUPPORTED_VIDEO_HOSTS.some((d) => host === d || host.endsWith(`.${d}`));
  } catch {
    return false;
  }
}

function cleanArrows(text: string): string {
  return text.replace(/\s*->\s*/g, " → ");
}

function isProtectedRoutine(r: ExistingHevyRoutineSummary): boolean {
  return r.title.trim().toLowerCase() === "all" || r.exerciseCount >= 25;
}

function isEquipmentItemEnabled(gym: GymProfile, item: EquipmentGridEntry): boolean {
  if (item.mode === "category") {
    if (item.category === "dumbbell") {
      return gym.availableCategories.includes("dumbbell") && gym.increments.dumbbellMax > 0;
    }
    return gym.availableCategories.includes(item.category);
  }
  return Boolean(gym.specificHardware[item.key]);
}

function toggleEquipmentItem(gym: GymProfile, item: EquipmentGridEntry): GymProfile {
  if (item.mode === "category") {
    const enabled = isEquipmentItemEnabled(gym, item);
    const nextCats = enabled
      ? gym.availableCategories.filter((c) => c !== item.category)
      : Array.from(new Set([...gym.availableCategories, item.category]));
    const defaultMax = gym.unitSystem === "kg" ? 40 : 100;
    return {
      ...gym,
      availableCategories: nextCats,
      increments:
        item.category === "dumbbell" && !enabled && gym.increments.dumbbellMax <= 0
          ? { ...gym.increments, dumbbellMax: defaultMax }
          : gym.increments
    };
  }
  return {
    ...gym,
    specificHardware: {
      ...gym.specificHardware,
      [item.key]: !gym.specificHardware[item.key]
    }
  };
}

function snapClosest(val: number, choices: readonly number[]): number {
  let best = choices[0]!;
  let bestDiff = Math.abs(val - best);
  for (const c of choices) {
    const d = Math.abs(val - c);
    if (d < bestDiff) {
      best = c;
      bestDiff = d;
    }
  }
  return best;
}

function convertGymUnitSystem(gym: GymProfile, nextUnit: "lb" | "kg"): GymProfile {
  if (gym.unitSystem === nextUnit) return gym;
  const factor = nextUnit === "kg" ? 0.45359237 : 2.20462262;
  const targetDbCaps = nextUnit === "kg" ? DB_CAPS_KG : DB_CAPS_LB;
  const targetCableSteps = nextUnit === "kg" ? CABLE_STEPS_KG : CABLE_STEPS_LB;
  const nextDbMax =
    gym.increments.dumbbellMax <= 0
      ? 0
      : snapClosest(gym.increments.dumbbellMax * factor, targetDbCaps);
  const nextCableStep = snapClosest(gym.increments.cableStackStep * factor, targetCableSteps);
  const baseStep = nextUnit === "kg" ? 2.5 : 5;
  return {
    ...gym,
    unitSystem: nextUnit,
    increments: {
      ...gym.increments,
      dumbbellMax: nextDbMax,
      dumbbellStep: baseStep,
      cableStackStep: nextCableStep,
      barbellMinPlatePair: baseStep,
      machineStackStep: nextCableStep
    }
  };
}

function sanitizeGymList(list: GymProfile[]): GymProfile[] {
  const seen = new Set<string>();
  const out: GymProfile[] = [];
  for (const g of list) {
    const norm = g.name.trim().toLowerCase();
    if (
      !norm ||
      g.id === "scanned-marriott-hotel" ||
      norm.includes("camera scanned") ||
      norm.includes("marriott")
    ) {
      continue;
    }
    if (seen.has(norm)) continue;
    seen.add(norm);
    out.push(g);
  }
  return out.length > 0 ? out : [DEFAULT_MY_GYM];
}

function formatWeight(kg: number | null | undefined, unit: "lb" | "kg"): string | null {
  if (kg == null || !Number.isFinite(kg) || kg <= 0) return null;
  return unit === "kg" ? `${Math.round(kg * 2) / 2} kg` : `${Math.round(kg * 2.20462262)} lb`;
}

function formatSetVolumeLabel(
  setsCount: number,
  firstSet:
    | {
        reps?: number | null;
        duration_seconds?: number | null;
        rep_range?: { start?: number | null; end?: number | null } | null;
      }
    | undefined
): string {
  if (!firstSet) return `${setsCount} × 10`;
  if (firstSet.duration_seconds && firstSet.duration_seconds > 0) {
    return `${setsCount} × ${firstSet.duration_seconds}s`;
  }
  if (firstSet.rep_range) {
    const s = firstSet.rep_range.start ?? firstSet.reps ?? 8;
    const e = firstSet.rep_range.end ?? s;
    return s === e ? `${setsCount} × ${s}` : `${setsCount} × ${s}–${e}`;
  }
  return `${setsCount} × ${firstSet.reps ?? 10}`;
}

function SplitGlyph({ focus }: { focus: GymPlanFocus }) {
  if (focus === "push") {
    return (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M12 19V5m0 0-5 5m5-5 5 5M5 21h14" />
      </svg>
    );
  }
  if (focus === "pull") {
    return (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M12 5v14m0 0-5-5m5 5 5-5M5 3h14" />
      </svg>
    );
  }
  if (focus === "lower") {
    return (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M4 9h16M7 6v6M17 6v6M9 12l-2 8M15 12l2 8" />
      </svg>
    );
  }
  if (focus === "upper") {
    return (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <rect x="4" y="4" width="16" height="7" rx="2" />
        <path d="M8 15h8M10 19h4" />
      </svg>
    );
  }
  if (focus === "full_body") {
    return (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M6.5 6.5v11M17.5 6.5v11M3 9v6M21 9v6M6.5 12h11" />
      </svg>
    );
  }
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M17 3h4v4M7 21H3v-4M21 3l-7 7M3 21l7-7" />
    </svg>
  );
}

function ExerciseTileIcon({ name, isComplex }: { name: string; isComplex?: boolean }) {
  const lower = name.toLowerCase();
  if (isComplex || lower.includes("→") || lower.includes("complex")) {
    return (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M17 3h4v4M7 21H3v-4M21 3l-7 7M3 21l7-7" />
      </svg>
    );
  }
  if (lower.includes("kettlebell")) {
    return (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M9 7V5a3 3 0 0 1 6 0v2" />
        <circle cx="12" cy="14" r="6" />
      </svg>
    );
  }
  if (lower.includes("cable") || lower.includes("pulldown") || lower.includes("pushdown") || lower.includes("fly") || lower.includes("pec")) {
    return (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M6 3v18M18 3v18M6 6h12M9 12h6M12 6v12" />
      </svg>
    );
  }
  if (lower.includes("squat") || lower.includes("leg") || lower.includes("lunge") || lower.includes("calf")) {
    return (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M4 10h16M7 7v6M17 7v6M9 13l-2 7M15 13l2 7" />
      </svg>
    );
  }
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M6.5 6.5v11M17.5 6.5v11M3 9v6M21 9v6M6.5 12h11" />
    </svg>
  );
}

export function ReelToRackStudio() {
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [activeTab, setActiveTab] = useState<TabId>("workout");
  const [sourceMode, setSourceMode] = useState<WorkoutSourceMode>("link");

  const [sessionState, setSessionState] = useState<SessionState | null>(null);
  const [sessionLoaded, setSessionLoaded] = useState(false);

  const [gyms, setGyms] = useState<GymProfile[]>([DEFAULT_MY_GYM]);
  const [activeGymId, setActiveGymId] = useState<string>(DEFAULT_MY_GYM.id);
  const activeGym = useMemo(
    () => gyms.find((g) => g.id === activeGymId) ?? gyms[0] ?? DEFAULT_MY_GYM,
    [gyms, activeGymId]
  );

  // Inputs
  const [urlInput, setUrlInput] = useState("");
  const [showTextBox, setShowTextBox] = useState(false);
  const [textInput, setTextInput] = useState("");
  const [pickedVideoFile, setPickedVideoFile] = useState<File | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const rackSheetRef = useRef<HTMLElement | null>(null);

  // Generate Mode
  const [focus, setFocus] = useState<GymPlanFocus>("upper");
  const [duration, setDuration] = useState<30 | 45 | 60>(45);

  // Active Compiled Workout (Starts EMPTY unless restored from pre-OAuth draft)
  const [extract, setExtract] = useState<VideoWorkoutExtract | null>(null);
  const [plan, setPlan] = useState<CompiledRoutinePlan | null>(null);
  const [workoutTitle, setWorkoutTitle] = useState("");
  const [titleTouched, setTitleTouched] = useState(false);
  const [slotOverrides, setSlotOverrides] = useState<Record<number, "CUSTOM_MINT" | "NATIVE_FALLBACK">>({});
  const [customExTitles, setCustomExTitles] = useState<Record<number, string>>({});
  const [expandedSlotIdx, setExpandedSlotIdx] = useState<number | null>(null);
  const [editingSlotIdx, setEditingSlotIdx] = useState<number | null>(null);
  const [slotNameDraft, setSlotNameDraft] = useState("");
  const [showAddMoveBar, setShowAddMoveBar] = useState(false);
  const [addMoveInput, setAddMoveInput] = useState("");

  // Save to Hevy Modal
  const [showSaveModal, setShowSaveModal] = useState(false);
  const [syncMode, setSyncMode] = useState<SyncMode>("create");
  const [targetRoutineId, setTargetRoutineId] = useState<string | null>(null);
  const [folderMode, setFolderMode] = useState<"none" | "existing" | "new">("none");
  const [selectedFolderId, setSelectedFolderId] = useState<number | null>(null);
  const [newFolderTitle, setNewFolderTitle] = useState("Workouts");

  // Routines Rename
  const [renamingRoutineId, setRenamingRoutineId] = useState<string | null>(null);
  const [routineNameDraft, setRoutineNameDraft] = useState("");

  // Gym Add / Rename
  const [showAddGym, setShowAddGym] = useState(false);
  const [newGymName, setNewGymName] = useState("");
  const [isRenamingGym, setIsRenamingGym] = useState(false);
  const [gymNameDraft, setGymNameDraft] = useState("");

  // Consolidated Settings Sheet (Hevy Account, Theme, Units, Optional Gemini Key)
  const [byokKey, setByokKey] = useState("");
  const [showSettingsModal, setShowSettingsModal] = useState(false);

  // Toast
  const [toast, setToast] = useState<{
    kind: "loading" | "success" | "error";
    text: string;
    undoSnapshot?: StoredSnapshotItem;
    openHevy?: boolean;
  } | null>(null);

  const persistGymsLocally = useCallback((nextGyms: GymProfile[], nextActiveId: string) => {
    try {
      const payload: LocalPersistedState = { gyms: nextGyms, activeGymId: nextActiveId };
      window.localStorage.setItem(LOCAL_STATE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage quota errors
    }
  }, []);

  const persistDraft = useCallback((draft: PersistedDraftWorkout | null) => {
    try {
      if (!draft) {
        window.sessionStorage.removeItem(DRAFT_STORAGE_KEY);
      } else {
        window.sessionStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(draft));
      }
    } catch {
      // Ignore storage quota errors
    }
  }, []);

  useEffect(() => {
    if (extract && plan) {
      persistDraft({
        extract,
        plan,
        workoutTitle,
        titleTouched,
        slotOverrides,
        customExTitles
      });
    }
  }, [extract, plan, workoutTitle, titleTouched, slotOverrides, customExTitles, persistDraft]);

  const buildHeaders = useCallback(
    (json = true): Record<string, string> => {
      const h: Record<string, string> = {};
      if (json) h["Content-Type"] = "application/json";
      if (byokKey.trim()) h["x-gemini-key"] = byokKey.trim();
      return h;
    },
    [byokKey]
  );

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
      return data;
    } catch {
      setSessionLoaded(true);
      return null;
    }
  }, []);

  const scrollToRackSheet = useCallback(() => {
    setTimeout(() => {
      rackSheetRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }, 80);
  }, []);

  const applyWorkout = useCallback(
    (nextExtract: VideoWorkoutExtract, nextPlan: CompiledRoutinePlan) => {
      const cleanTitle = cleanArrows(nextPlan.hevyPostRoutinePayload.routine.title);
      setExtract(nextExtract);
      setPlan(nextPlan);
      setSlotOverrides({});
      setCustomExTitles({});
      setExpandedSlotIdx(null);
      setEditingSlotIdx(null);
      setTitleTouched(false);
      setWorkoutTitle(cleanTitle);
      scrollToRackSheet();
    },
    [scrollToRackSheet]
  );

  const runUrlImport = useCallback(
    async (rawUrl: string, targetGym: GymProfile) => {
      if (!isValidVideoUrl(rawUrl)) {
        setToast({
          kind: "error",
          text: "Enter a YouTube, Shorts, Instagram Reel, or TikTok link."
        });
        return;
      }
      setToast({ kind: "loading", text: "Importing workout..." });
      try {
        const res = await fetch("/api/video/extract", {
          method: "POST",
          headers: buildHeaders(true),
          body: JSON.stringify({
            url: rawUrl.trim(),
            gymProfile: targetGym,
            useShortNames: true
          })
        });
        const data = (await res.json()) as {
          status?: string;
          extract?: VideoWorkoutExtract;
          plan?: CompiledRoutinePlan;
          captionHint?: string | null;
          reason?: string;
          error?: string;
        };
        if (data.status === "NEEDS_CLIP_UPLOAD") {
          setShowTextBox(true);
          if (data.captionHint?.trim()) {
            setTextInput(data.captionHint.trim());
          }
          setToast({
            kind: "error",
            text:
              data.reason ??
              "Social post requires login — paste the Reel caption below or pick the saved .mp4 file."
          });
          return;
        }
        if (!res.ok || !data.extract || !data.plan) {
          setToast({ kind: "error", text: data.error ?? "Could not import video." });
          return;
        }
        applyWorkout(data.extract, data.plan);
        setToast(null);
      } catch {
        setToast({ kind: "error", text: "Network error importing link." });
      }
    },
    [applyWorkout, buildHeaders]
  );

  useEffect(() => {
    const savedTheme = window.localStorage.getItem(THEME_STORAGE_KEY);
    const initialTheme: "light" | "dark" =
      savedTheme === "dark" || savedTheme === "light"
        ? savedTheme
        : window.matchMedia?.("(prefers-color-scheme: dark)").matches
          ? "dark"
          : "light";
    setTheme(initialTheme);
    document.documentElement.setAttribute("data-theme", initialTheme);

    const savedKey = window.sessionStorage.getItem(BYOK_STORAGE_KEY);
    if (savedKey) setByokKey(savedKey);

    let restoredDraft = false;
    try {
      const draftRaw = window.sessionStorage.getItem(DRAFT_STORAGE_KEY);
      if (draftRaw) {
        const parsedDraft = JSON.parse(draftRaw) as PersistedDraftWorkout;
        if (parsedDraft?.extract && parsedDraft?.plan) {
          setExtract(parsedDraft.extract);
          setPlan(parsedDraft.plan);
          setWorkoutTitle(parsedDraft.workoutTitle || cleanArrows(parsedDraft.plan.hevyPostRoutinePayload.routine.title));
          setTitleTouched(Boolean(parsedDraft.titleTouched));
          setSlotOverrides(parsedDraft.slotOverrides ?? {});
          setCustomExTitles(parsedDraft.customExTitles ?? {});
          restoredDraft = true;
        }
      }
    } catch {
      // Ignore malformed draft
    }

    let localGyms: GymProfile[] | null = null;
    let localActiveId: string | null = null;
    try {
      const raw = window.localStorage.getItem(LOCAL_STATE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as LocalPersistedState & { customGyms?: GymProfile[] };
        const candidate = parsed.gyms ?? parsed.customGyms;
        if (Array.isArray(candidate) && candidate.length > 0) {
          localGyms = sanitizeGymList(candidate);
        }
        if (parsed.activeGymId) localActiveId = parsed.activeGymId;
      }
    } catch {
      // Ignore malformed storage
    }

    const params = new URLSearchParams(window.location.search);
    const hevyParam = params.get("hevy");
    const sharedUrl = params.get("sharedUrl");
    if (sharedUrl) setUrlInput(sharedUrl);

    void (async () => {
      const sess = await refreshSession();
      const merged = sanitizeGymList([...(localGyms ?? []), ...(sess?.gyms ?? [])]);
      setGyms(merged);
      const chosen = merged.find((g) => g.id === localActiveId) ?? merged[0] ?? DEFAULT_MY_GYM;
      setActiveGymId(chosen.id);
      persistGymsLocally(merged, chosen.id);

      if (hevyParam === "connected") {
        if (sess?.connected) {
          setToast({
            kind: "success",
            text: `Connected as @${sess.username ?? "hevy"}`
          });
          if (restoredDraft) {
            setSyncMode("create");
            setShowSaveModal(true);
          }
        }
        const url = new URL(window.location.href);
        url.searchParams.delete("hevy");
        window.history.replaceState({}, "", url.pathname + url.search);
      } else if (hevyParam) {
        setToast({ kind: "error", text: `Hevy connection error (${hevyParam})` });
      }

      if (sharedUrl && isValidVideoUrl(sharedUrl)) {
        const url = new URL(window.location.href);
        url.searchParams.delete("sharedUrl");
        window.history.replaceState({}, "", url.pathname + url.search);
        await runUrlImport(sharedUrl, chosen);
      }
    })();
  }, [persistGymsLocally, refreshSession, runUrlImport]);

  const toggleTheme = () => {
    const next = theme === "light" ? "dark" : "light";
    setTheme(next);
    document.documentElement.setAttribute("data-theme", next);
    window.localStorage.setItem(THEME_STORAGE_KEY, next);
  };

  const recompileForGym = useCallback(
    async (
      targetExtract: VideoWorkoutExtract | null,
      targetGym: GymProfile,
      overrides: Record<number, "CUSTOM_MINT" | "NATIVE_FALLBACK">,
      titles: Record<number, string>,
      keepEditedTitle = titleTouched,
      currentTitle = workoutTitle
    ) => {
      if (!targetExtract) return;
      try {
        const res = await fetch("/api/routines/compile", {
          method: "POST",
          headers: buildHeaders(true),
          body: JSON.stringify({
            extract: targetExtract,
            gymProfile: targetGym,
            slotResolutionOverrides: overrides,
            useShortNames: true,
            customRoutineTitle: keepEditedTitle ? currentTitle : undefined,
            customExerciseTitles: titles
          })
        });
        const data = (await res.json()) as { plan?: CompiledRoutinePlan };
        if (res.ok && data.plan) {
          setExtract(targetExtract);
          setPlan(data.plan);
          if (!keepEditedTitle) {
            setWorkoutTitle(cleanArrows(data.plan.hevyPostRoutinePayload.routine.title));
          }
        }
      } catch {
        // Keep current plan
      }
    },
    [buildHeaders, titleTouched, workoutTitle]
  );

  // Inline Rack Sheet Mutators (Sets, Reps/Duration, Weight, Remove, Add)
  const handleMutateMovement = async (
    slotIdx: number,
    mutator: (m: ExtractedMovement) => ExtractedMovement
  ) => {
    if (!extract) return;
    const nextMovements = extract.movements.map((m, idx) =>
      idx === slotIdx ? mutator(m) : m
    );
    const nextExtract: VideoWorkoutExtract = { ...extract, movements: nextMovements };
    await recompileForGym(nextExtract, activeGym, slotOverrides, customExTitles);
  };

  const handleRemoveSlot = async (slotIdx: number) => {
    if (!extract || extract.movements.length <= 1) return;
    const nextMovements = extract.movements
      .filter((_, idx) => idx !== slotIdx)
      .map((m, idx) => ({ ...m, orderIndex: idx }));
    const nextOverrides: Record<number, "CUSTOM_MINT" | "NATIVE_FALLBACK"> = {};
    const nextTitles: Record<number, string> = {};
    for (const [kStr, val] of Object.entries(slotOverrides)) {
      const k = Number(kStr);
      if (k < slotIdx) nextOverrides[k] = val;
      else if (k > slotIdx) nextOverrides[k - 1] = val;
    }
    for (const [kStr, val] of Object.entries(customExTitles)) {
      const k = Number(kStr);
      if (k < slotIdx) nextTitles[k] = val;
      else if (k > slotIdx) nextTitles[k - 1] = val;
    }
    setSlotOverrides(nextOverrides);
    setCustomExTitles(nextTitles);
    setExpandedSlotIdx(null);
    setEditingSlotIdx(null);
    const nextExtract: VideoWorkoutExtract = { ...extract, movements: nextMovements };
    await recompileForGym(nextExtract, activeGym, nextOverrides, nextTitles);
  };

  const handleAppendMovementLine = async () => {
    if (!extract || !addMoveInput.trim()) return;
    setToast({ kind: "loading", text: "Adding movement..." });
    try {
      const res = await fetch("/api/video/extract", {
        method: "POST",
        headers: buildHeaders(true),
        body: JSON.stringify({
          textPrompt: addMoveInput.trim(),
          gymProfile: activeGym,
          useShortNames: true
        })
      });
      const data = (await res.json()) as { extract?: VideoWorkoutExtract; error?: string };
      if (!res.ok || !data.extract?.movements?.length) {
        setToast({ kind: "error", text: data.error ?? "Could not recognize exercise." });
        return;
      }
      const combined = [...extract.movements, ...data.extract.movements]
        .slice(0, 15)
        .map((m, idx) => ({ ...m, orderIndex: idx }));
      const nextExtract: VideoWorkoutExtract = { ...extract, movements: combined };
      setAddMoveInput("");
      setShowAddMoveBar(false);
      await recompileForGym(nextExtract, activeGym, slotOverrides, customExTitles);
      setToast(null);
    } catch {
      setToast({ kind: "error", text: "Network error." });
    }
  };

  const handlePasteFromClipboard = async () => {
    try {
      const clip = await navigator.clipboard.readText();
      if (!clip.trim()) {
        setToast({ kind: "error", text: "Clipboard is empty." });
        return;
      }
      const trimmed = clip.trim();
      if (isValidVideoUrl(trimmed)) {
        setUrlInput(trimmed);
        await runUrlImport(trimmed, activeGym);
      } else {
        setTextInput(trimmed);
        setShowTextBox(true);
      }
    } catch {
      setToast({ kind: "error", text: "Clipboard permission blocked — paste directly into the box." });
    }
  };

  const handleImportUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    await runUrlImport(urlInput, activeGym);
  };

  const handleExtractVideoFile = async () => {
    if (!pickedVideoFile) return;
    setToast({ kind: "loading", text: `Analyzing ${pickedVideoFile.name}...` });
    try {
      const form = new FormData();
      form.append("file", pickedVideoFile);
      form.append("gymProfile", JSON.stringify(activeGym));
      if (textInput.trim()) form.append("captionHint", textInput.trim());

      const res = await fetch("/api/video/extract", {
        method: "POST",
        headers: buildHeaders(false),
        body: form
      });
      const data = (await res.json()) as {
        extract?: VideoWorkoutExtract;
        plan?: CompiledRoutinePlan;
        error?: string;
      };
      if (!res.ok || !data.extract || !data.plan) {
        setToast({ kind: "error", text: data.error ?? "Could not extract video." });
        return;
      }
      applyWorkout(data.extract, data.plan);
      setPickedVideoFile(null);
      setToast(null);
    } catch {
      setToast({ kind: "error", text: "Video upload failed." });
    }
  };

  const handleImportText = async () => {
    if (!textInput.trim()) return;
    setToast({ kind: "loading", text: "Building workout..." });
    try {
      const res = await fetch("/api/video/extract", {
        method: "POST",
        headers: buildHeaders(true),
        body: JSON.stringify({
          textPrompt: textInput.trim(),
          gymProfile: activeGym,
          useShortNames: true
        })
      });
      const data = (await res.json()) as {
        extract?: VideoWorkoutExtract;
        plan?: CompiledRoutinePlan;
        error?: string;
      };
      if (!res.ok || !data.extract || !data.plan) {
        setToast({ kind: "error", text: data.error ?? "Could not parse exercises." });
        return;
      }
      applyWorkout(data.extract, data.plan);
      setShowTextBox(false);
      setToast(null);
    } catch {
      setToast({ kind: "error", text: "Network error." });
    }
  };

  const handleGenerateWorkout = async () => {
    setToast({ kind: "loading", text: "Generating workout..." });
    try {
      const res = await fetch("/api/routines/plan", {
        method: "POST",
        headers: buildHeaders(true),
        body: JSON.stringify({
          gymProfile: activeGym,
          focus,
          durationMinutes: duration,
          useShortNames: true
        })
      });
      const data = (await res.json()) as {
        extract?: VideoWorkoutExtract;
        plan?: CompiledRoutinePlan;
        error?: string;
      };
      if (!res.ok || !data.extract || !data.plan) {
        setToast({ kind: "error", text: data.error ?? "Could not generate workout." });
        return;
      }
      applyWorkout(data.extract, data.plan);
      setToast(null);
    } catch {
      setToast({ kind: "error", text: "Network error." });
    }
  };

  const handleSaveToHevy = async () => {
    if (!extract || !plan) return;
    if ((syncMode === "append" || syncMode === "replace") && !targetRoutineId) {
      setToast({ kind: "error", text: "Choose a target routine." });
      return;
    }
    setShowSaveModal(false);
    setToast({ kind: "loading", text: "Saving to Hevy..." });
    try {
      const title = workoutTitle.trim() || plan.hevyPostRoutinePayload.routine.title;
      const res = await fetch("/api/hevy/routines/sync", {
        method: "POST",
        headers: buildHeaders(true),
        body: JSON.stringify({
          extract,
          gymProfile: activeGym,
          slotResolutionOverrides: slotOverrides,
          syncMode,
          targetRoutineId: syncMode === "create" ? null : targetRoutineId,
          useShortNames: true,
          customRoutineTitle: title,
          customExerciseTitles: customExTitles,
          folderChoice:
            syncMode === "create"
              ? {
                  mode: folderMode,
                  folderId: folderMode === "existing" ? selectedFolderId : null,
                  newFolderTitle: folderMode === "new" ? newFolderTitle.trim() || "Workouts" : null
                }
              : undefined
        })
      });
      const data = (await res.json()) as {
        reasonCode?: string;
        existingRoutines?: ExistingHevyRoutineSummary[];
        backupSnapshot?: StoredSnapshotItem;
        message?: string;
        error?: string;
      };
      if (res.status === 403 && data.reasonCode === "HEVY_ROUTINE_LIMIT_REACHED") {
        const list = data.existingRoutines ?? sessionState?.existingHevyRoutines ?? [];
        const firstEditable = list.find((r) => !isProtectedRoutine(r));
        setSyncMode("append");
        setTargetRoutineId(firstEditable?.id ?? list[0]?.id ?? null);
        setShowSaveModal(true);
        setToast({
          kind: "error",
          text: "Hevy Free limit (4 routines) reached — add to or replace an existing routine."
        });
        return;
      }
      if (!res.ok) {
        setToast({ kind: "error", text: data.error ?? "Failed to save routine." });
        return;
      }
      await refreshSession();
      setToast({
        kind: "success",
        text: data.message ?? `Saved "${title}" to Hevy`,
        undoSnapshot: data.backupSnapshot,
        openHevy: true
      });
    } catch {
      setToast({ kind: "error", text: "Network error saving to Hevy." });
    }
  };

  const handleUndo = async (snap: StoredSnapshotItem) => {
    setToast({ kind: "loading", text: "Restoring previous routine..." });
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
      const data = (await res.json()) as { summary?: string; error?: string };
      if (!res.ok) {
        setToast({ kind: "error", text: data.error ?? "Restore failed." });
        return;
      }
      await refreshSession();
      setToast({ kind: "success", text: cleanArrows(data.summary ?? "Restored previous routine.") });
    } catch {
      setToast({ kind: "error", text: "Network error." });
    }
  };

  const handleRenameRoutine = async (routineId: string) => {
    const clean = routineNameDraft.trim();
    if (!clean) return;
    setRenamingRoutineId(null);
    setToast({ kind: "loading", text: "Renaming..." });
    try {
      const res = await fetch("/api/hevy/routines/rename", {
        method: "POST",
        headers: buildHeaders(true),
        body: JSON.stringify({ routineId, newTitle: clean })
      });
      const data = (await res.json()) as {
        backupSnapshot?: StoredSnapshotItem;
        message?: string;
        error?: string;
      };
      if (!res.ok) {
        setToast({ kind: "error", text: data.error ?? "Rename failed." });
        return;
      }
      await refreshSession();
      setToast({
        kind: "success",
        text: data.message ?? `Renamed to "${clean}"`,
        undoSnapshot: data.backupSnapshot
      });
    } catch {
      setToast({ kind: "error", text: "Network error." });
    }
  };

  // Gym Helpers (Deduplicated by Name)
  const saveGymUpdate = async (updated: GymProfile) => {
    const next = gyms.some((g) => g.id === updated.id)
      ? gyms.map((g) => (g.id === updated.id ? updated : g))
      : [...gyms, updated];
    setGyms(next);
    setActiveGymId(updated.id);
    persistGymsLocally(next, updated.id);
    await recompileForGym(extract, updated, slotOverrides, customExTitles);
    fetch("/api/gyms/scan", {
      method: "POST",
      headers: buildHeaders(true),
      body: JSON.stringify({ saveCustomGym: updated })
    }).catch(() => undefined);
  };

  const handleAddOrSelectGym = async (rawName: string, presetId = "commercial-full") => {
    const clean = rawName.trim();
    if (!clean) return;
    const existing = gyms.find((g) => g.name.trim().toLowerCase() === clean.toLowerCase());
    if (existing) {
      setActiveGymId(existing.id);
      persistGymsLocally(gyms, existing.id);
      setShowAddGym(false);
      setNewGymName("");
      await recompileForGym(extract, existing, slotOverrides, customExTitles);
      return;
    }
    const base = GYM_PRESETS.find((p) => p.id === presetId) ?? DEFAULT_MY_GYM;
    const created: GymProfile = convertGymUnitSystem(
      {
        ...base,
        id: `gym-${Date.now().toString(36)}`,
        name: clean.slice(0, 48),
        source: "custom"
      },
      activeGym.unitSystem
    );
    setShowAddGym(false);
    setNewGymName("");
    await saveGymUpdate(created);
  };

  const handleDeleteActiveGym = async () => {
    if (gyms.length <= 1) return;
    const remaining = gyms.filter((g) => g.id !== activeGym.id);
    const nextActive = remaining[0] ?? DEFAULT_MY_GYM;
    setGyms(remaining);
    setActiveGymId(nextActive.id);
    persistGymsLocally(remaining, nextActive.id);
    await recompileForGym(extract, nextActive, slotOverrides, customExTitles);
  };

  const isConnected = Boolean(sessionState?.connected);
  const routines = sessionState?.existingHevyRoutines ?? [];
  const folders = sessionState?.existingHevyFolders ?? [];
  const folderMap = useMemo(() => new Map(folders.map((f) => [f.id, f.title])), [folders]);
  const missingCount = useMemo(
    () => EQUIPMENT_GRID_ITEMS.filter((i) => !isEquipmentItemEnabled(activeGym, i)).length,
    [activeGym]
  );
  const dbCapChoices = activeGym.unitSystem === "kg" ? DB_CAPS_KG : DB_CAPS_LB;
  const cableStepChoices = activeGym.unitSystem === "kg" ? CABLE_STEPS_KG : CABLE_STEPS_LB;

  return (
    <div className="app-shell">
      {/* Minimal Top Bar */}
      <header className="top-bar">
        <div className="brand-row">
          <div className="brand-mark">R2R</div>
          <span className="brand-name">{BRAND.name}</span>
        </div>

        <nav className="desktop-tabs" aria-label="Main">
          <button
            type="button"
            className={`desktop-tab ${activeTab === "workout" ? "active" : ""}`}
            onClick={() => setActiveTab("workout")}
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <circle cx="12" cy="12" r="9" />
              <path d="M12 8v8M8 12h8" />
            </svg>
            <span>Workout</span>
          </button>
          <button
            type="button"
            className={`desktop-tab ${activeTab === "routines" ? "active" : ""}`}
            onClick={() => setActiveTab("routines")}
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <rect x="3" y="4" width="18" height="6" rx="1.5" />
              <rect x="3" y="14" width="18" height="6" rx="1.5" />
            </svg>
            <span>Routines</span>
          </button>
          <button
            type="button"
            className={`desktop-tab ${activeTab === "gym" ? "active" : ""}`}
            onClick={() => setActiveTab("gym")}
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M6.5 6.5v11M17.5 6.5v11M3 9v6M21 9v6M6.5 12h11" />
            </svg>
            <span>Gym</span>
          </button>
        </nav>

        <div className="top-actions">
          <div className="settings-btn-wrap">
            <button
              type="button"
              className="circle-btn"
              aria-label="Settings"
              title="Settings & Account"
              onClick={() => setShowSettingsModal(true)}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="12" cy="12" r="3" />
                <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
              </svg>
            </button>
            {sessionLoaded && isConnected && <span className="settings-connected-dot" />}
          </div>
        </div>
      </header>

      {/* Single Minimal Toast */}
      {toast && (
        <div
          role="status"
          className={`toast-bar ${toast.kind === "success" ? "success" : toast.kind === "error" ? "error" : ""}`}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
            {toast.kind === "loading" && <span className="spinner" />}
            <span>{toast.text}</span>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
            {toast.undoSnapshot && (
              <button
                type="button"
                className="pill-chip"
                style={{ height: 28, fontSize: 12 }}
                onClick={() => void handleUndo(toast.undoSnapshot!)}
              >
                Undo
              </button>
            )}
            {toast.openHevy && (
              <a href="hevy://" className="pill-chip primary" style={{ height: 28, fontSize: 12 }}>
                Open Hevy
              </a>
            )}
            {toast.kind !== "loading" && (
              <button
                type="button"
                className="circle-btn"
                style={{ width: 26, height: 26, border: 0 }}
                aria-label="Dismiss"
                onClick={() => setToast(null)}
              >
                ×
              </button>
            )}
          </div>
        </div>
      )}

      <main className="main-stack">
        {/* =============================================================== */}
        {/* TAB 1: WORKOUT                                                  */}
        {/* =============================================================== */}
        {activeTab === "workout" && (
          <>
            <section className="card">
              <div className="mode-switch" role="tablist">
                <button
                  type="button"
                  role="tab"
                  aria-selected={sourceMode === "link"}
                  className={`mode-btn ${sourceMode === "link" ? "active" : ""}`}
                  onClick={() => setSourceMode("link")}
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
                    <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
                  </svg>
                  <span>Video / Reel</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={sourceMode === "generate"}
                  className={`mode-btn ${sourceMode === "generate" ? "active" : ""}`}
                  onClick={() => setSourceMode("generate")}
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <rect x="3" y="3" width="7" height="7" rx="1.5" />
                    <rect x="14" y="3" width="7" height="7" rx="1.5" />
                    <rect x="3" y="14" width="7" height="7" rx="1.5" />
                    <rect x="14" y="14" width="7" height="7" rx="1.5" />
                  </svg>
                  <span>Build Plan</span>
                </button>
              </div>

              {sourceMode === "link" ? (
                <>
                  <form className="link-bar" onSubmit={(e) => void handleImportUrl(e)} noValidate>
                    <input
                      type="url"
                      className="input-box"
                      placeholder="YouTube, Shorts, IG Reel, or TikTok link"
                      value={urlInput}
                      onChange={(e) => setUrlInput(e.target.value)}
                    />
                    <button
                      type="submit"
                      className="compact-btn"
                      disabled={toast?.kind === "loading"}
                    >
                      Import
                    </button>
                  </form>

                  <div className="filter-pills">
                    <button
                      type="button"
                      className="pill-chip"
                      onClick={() => void handlePasteFromClipboard()}
                    >
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <rect x="9" y="9" width="13" height="13" rx="2" />
                        <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                      </svg>
                      <span>Paste</span>
                    </button>

                    <input
                      ref={videoInputRef}
                      type="file"
                      accept="video/mp4,video/quicktime,video/webm"
                      style={{ display: "none" }}
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) setPickedVideoFile(f);
                      }}
                    />
                    <button
                      type="button"
                      className={`pill-chip ${pickedVideoFile ? "active" : ""}`}
                      onClick={() => videoInputRef.current?.click()}
                    >
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <rect x="2" y="4" width="20" height="16" rx="3" />
                        <polygon points="10 9 15 12 10 15 10 9" />
                      </svg>
                      <span>{pickedVideoFile ? pickedVideoFile.name.slice(0, 20) : "Video file"}</span>
                    </button>

                    <button
                      type="button"
                      className={`pill-chip ${showTextBox ? "active" : ""}`}
                      onClick={() => setShowTextBox((v) => !v)}
                    >
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
                      </svg>
                      <span>Paste text</span>
                    </button>

                    <button
                      type="button"
                      className="pill-chip"
                      onClick={() => setActiveTab("gym")}
                      title="Active gym profile"
                    >
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <path d="M6.5 6.5v11M17.5 6.5v11M3 9v6M21 9v6M6.5 12h11" />
                      </svg>
                      <span>
                        {activeGym.name}
                        {missingCount > 0 ? ` · ${missingCount} off` : ""}
                      </span>
                    </button>

                    {pickedVideoFile && (
                      <>
                        <button
                          type="button"
                          className="pill-chip primary"
                          onClick={() => void handleExtractVideoFile()}
                        >
                          Extract
                        </button>
                        <button
                          type="button"
                          className="circle-btn"
                          aria-label="Remove file"
                          onClick={() => setPickedVideoFile(null)}
                        >
                          ×
                        </button>
                      </>
                    )}
                  </div>

                  {showTextBox && (
                    <div style={{ marginTop: 10, display: "flex", flexDirection: "column", gap: 8 }}>
                      <textarea
                        className="textarea-box"
                        placeholder="e.g. Deadlift -> Hang Clean -> OHP 4x5, Incline DB Press 3x10, Plank 3x60s"
                        value={textInput}
                        onChange={(e) => setTextInput(e.target.value)}
                      />
                      <button
                        type="button"
                        className="compact-btn"
                        style={{ alignSelf: "flex-end", height: 38 }}
                        onClick={() => void handleImportText()}
                      >
                        Build
                      </button>
                    </div>
                  )}
                </>
              ) : (
                <>
                  <div className="filter-pills">
                    {([30, 45, 60] as const).map((mins) => (
                      <button
                        key={mins}
                        type="button"
                        className={`pill-chip tnum ${duration === mins ? "active" : ""}`}
                        onClick={() => setDuration(mins)}
                      >
                        {mins === 60 ? "1 hr" : `${mins} min`}
                      </button>
                    ))}
                    <button
                      type="button"
                      className="pill-chip"
                      onClick={() => setActiveTab("gym")}
                    >
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <path d="M6.5 6.5v11M17.5 6.5v11M3 9v6M21 9v6M6.5 12h11" />
                      </svg>
                      <span>
                        {activeGym.name}
                        {missingCount > 0 ? ` · ${missingCount} off` : ""}
                      </span>
                    </button>
                  </div>

                  <div className="split-grid">
                    {MUSCLE_TILES.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        className={`split-card ${focus === m.id ? "selected" : ""}`}
                        onClick={() => setFocus(m.id)}
                      >
                        <div className="split-icon">
                          <SplitGlyph focus={m.id} />
                        </div>
                        <span className="split-label">{m.label}</span>
                      </button>
                    ))}
                  </div>

                  <div style={{ marginTop: 12 }}>
                    <button
                      type="button"
                      className="primary-pill-btn"
                      disabled={toast?.kind === "loading"}
                      onClick={() => void handleGenerateWorkout()}
                    >
                      Build Routine
                    </button>
                  </div>
                </>
              )}
            </section>

            {/* Compiled Numbered Rack Sheet */}
            {plan && extract && (
              <section ref={rackSheetRef} className="card">
                <div className="workout-title-row">
                  <input
                    type="text"
                    aria-label="Workout Title"
                    className="workout-title-input"
                    value={workoutTitle}
                    onChange={(e) => {
                      setTitleTouched(true);
                      setWorkoutTitle(e.target.value);
                    }}
                  />
                  <button
                    type="button"
                    className="circle-btn"
                    aria-label="Clear workout"
                    title="Clear"
                    onClick={() => {
                      setPlan(null);
                      setExtract(null);
                      persistDraft(null);
                    }}
                  >
                    ×
                  </button>
                </div>

                <div className="count-subtitle">
                  Rack Sheet · {plan.slots.length}{" "}
                  {plan.slots.length === 1 ? "Movement" : "Movements"}
                </div>

                <div className="exercise-rows">
                  {plan.slots.map((slot) => {
                    const ex = plan.hevyPostRoutinePayload.routine.exercises[slot.slotIndex];
                    const mov = extract.movements[slot.slotIndex];
                    const sets = ex?.sets.filter((s) => s.type !== "warmup") ?? [];
                    const first = sets[0];
                    const volLabel = formatSetVolumeLabel(sets.length, first);
                    const wt = formatWeight(first?.weight_kg, activeGym.unitSystem);
                    const expanded = expandedSlotIdx === slot.slotIndex;
                    const stepUnit = slot.hardwareStepInGymUnit || (activeGym.unitSystem === "kg" ? 2.5 : 5);

                    return (
                      <div key={slot.slotIndex} className="exercise-row">
                        <div
                          className="exercise-main"
                          onClick={() => setExpandedSlotIdx(expanded ? null : slot.slotIndex)}
                        >
                          <div className="rack-num">
                            {String(slot.slotIndex + 1).padStart(2, "0")}
                          </div>

                          <div className="ex-body">
                            <div className="ex-name">{cleanArrows(slot.finalDisplayName)}</div>
                            <div className="ex-meta tnum">
                              <span>
                                {volLabel}
                                {wt ? ` · ${wt}` : ""}
                              </span>
                              {slot.gymSwapApplied && (
                                <span className="mini-badge adapted">⇄ Adapted</span>
                              )}
                              {slot.resolution === "CUSTOM_MINT" && (
                                <span className="mini-badge custom">✦ Custom</span>
                              )}
                            </div>
                          </div>

                          <svg
                            width="15"
                            height="15"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="var(--text-muted)"
                            strokeWidth="2"
                            style={{
                              transform: expanded ? "rotate(180deg)" : "none",
                              transition: "transform 0.14s ease"
                            }}
                          >
                            <path d="m6 9 6 6 6-6" />
                          </svg>
                        </div>

                        {expanded && mov && (
                          <div className="ex-drawer">
                            {slot.gymSwapApplied && (
                              <div style={{ color: "var(--warn)", fontWeight: 600 }}>
                                {cleanArrows(slot.gymSwapApplied.reason)}
                              </div>
                            )}
                            {slot.pinnedExerciseNotes && (
                              <div>{cleanArrows(slot.pinnedExerciseNotes)}</div>
                            )}

                            {/* Compact Inline Set / Rep / Load Steppers */}
                            <div className="stepper-row">
                              <div className="stepper-group">
                                <button
                                  type="button"
                                  className="stepper-btn"
                                  aria-label="Decrease sets"
                                  onClick={() =>
                                    void handleMutateMovement(slot.slotIndex, (m) => ({
                                      ...m,
                                      workingSets: Math.max(1, m.workingSets - 1)
                                    }))
                                  }
                                >
                                  −
                                </button>
                                <span className="stepper-val">{mov.workingSets} sets</span>
                                <button
                                  type="button"
                                  className="stepper-btn"
                                  aria-label="Increase sets"
                                  onClick={() =>
                                    void handleMutateMovement(slot.slotIndex, (m) => ({
                                      ...m,
                                      workingSets: Math.min(8, m.workingSets + 1)
                                    }))
                                  }
                                >
                                  +
                                </button>
                              </div>

                              {mov.durationSeconds ? (
                                <div className="stepper-group">
                                  <button
                                    type="button"
                                    className="stepper-btn"
                                    aria-label="Decrease duration"
                                    onClick={() =>
                                      void handleMutateMovement(slot.slotIndex, (m) => ({
                                        ...m,
                                        durationSeconds: Math.max(15, (m.durationSeconds ?? 60) - 15)
                                      }))
                                    }
                                  >
                                    −
                                  </button>
                                  <span className="stepper-val">{mov.durationSeconds}s</span>
                                  <button
                                    type="button"
                                    className="stepper-btn"
                                    aria-label="Increase duration"
                                    onClick={() =>
                                      void handleMutateMovement(slot.slotIndex, (m) => ({
                                        ...m,
                                        durationSeconds: Math.min(300, (m.durationSeconds ?? 60) + 15)
                                      }))
                                    }
                                  >
                                    +
                                  </button>
                                </div>
                              ) : (
                                <div className="stepper-group">
                                  <button
                                    type="button"
                                    className="stepper-btn"
                                    aria-label="Decrease reps"
                                    onClick={() =>
                                      void handleMutateMovement(slot.slotIndex, (m) => {
                                        const s = Math.max(1, (m.repRange?.start ?? 8) - 1);
                                        const e = Math.max(s, (m.repRange?.end ?? s) - 1);
                                        return { ...m, repRange: { start: s, end: e } };
                                      })
                                    }
                                  >
                                    −
                                  </button>
                                  <span className="stepper-val">
                                    {mov.repRange?.start === mov.repRange?.end
                                      ? `${mov.repRange?.start ?? 10} reps`
                                      : `${mov.repRange?.start ?? 8}–${mov.repRange?.end ?? 12} reps`}
                                  </span>
                                  <button
                                    type="button"
                                    className="stepper-btn"
                                    aria-label="Increase reps"
                                    onClick={() =>
                                      void handleMutateMovement(slot.slotIndex, (m) => {
                                        const s = Math.min(50, (m.repRange?.start ?? 8) + 1);
                                        const e = Math.min(50, Math.max(s, (m.repRange?.end ?? 12) + 1));
                                        return { ...m, repRange: { start: s, end: e } };
                                      })
                                    }
                                  >
                                    +
                                  </button>
                                </div>
                              )}

                              {mov.exerciseType !== "duration" && (
                                <div className="stepper-group">
                                  <button
                                    type="button"
                                    className="stepper-btn"
                                    aria-label="Decrease weight"
                                    onClick={() =>
                                      void handleMutateMovement(slot.slotIndex, (m) => {
                                        const cur =
                                          slot.quantizedDisplayLoad?.value ??
                                          m.prescribedLoad?.value ??
                                          0;
                                        const nextVal = Math.max(0, cur - stepUnit);
                                        return {
                                          ...m,
                                          prescribedLoad:
                                            nextVal <= 0
                                              ? null
                                              : { value: nextVal, unit: activeGym.unitSystem }
                                        };
                                      })
                                    }
                                  >
                                    −
                                  </button>
                                  <span className="stepper-val">{wt ?? "BW"}</span>
                                  <button
                                    type="button"
                                    className="stepper-btn"
                                    aria-label="Increase weight"
                                    onClick={() =>
                                      void handleMutateMovement(slot.slotIndex, (m) => {
                                        const cur =
                                          slot.quantizedDisplayLoad?.value ??
                                          m.prescribedLoad?.value ??
                                          0;
                                        const nextVal = cur + stepUnit;
                                        return {
                                          ...m,
                                          exerciseType: "weight_reps",
                                          prescribedLoad: {
                                            value: nextVal,
                                            unit: activeGym.unitSystem
                                          }
                                        };
                                      })
                                    }
                                  >
                                    +
                                  </button>
                                </div>
                              )}
                            </div>

                            {editingSlotIdx === slot.slotIndex ? (
                              <div style={{ display: "flex", gap: 6 }}>
                                <input
                                  type="text"
                                  className="input-box"
                                  style={{ height: 34, fontSize: 13 }}
                                  value={slotNameDraft}
                                  onChange={(e) => setSlotNameDraft(e.target.value)}
                                />
                                <button
                                  type="button"
                                  className="pill-chip primary"
                                  onClick={() => {
                                    const trimmed = slotNameDraft.trim();
                                    if (!trimmed) return;
                                    const dup = plan.slots.some(
                                      (s) =>
                                        s.slotIndex !== slot.slotIndex &&
                                        cleanArrows(s.finalDisplayName).toLowerCase() ===
                                          trimmed.toLowerCase()
                                    );
                                    if (dup) {
                                      setToast({
                                        kind: "error",
                                        text: "An exercise with that name is already in this routine."
                                      });
                                      return;
                                    }
                                    const next = {
                                      ...customExTitles,
                                      [slot.slotIndex]: trimmed
                                    };
                                    setCustomExTitles(next);
                                    setEditingSlotIdx(null);
                                    void recompileForGym(extract, activeGym, slotOverrides, next);
                                  }}
                                >
                                  Save
                                </button>
                                <button
                                  type="button"
                                  className="circle-btn"
                                  aria-label="Cancel rename"
                                  onClick={() => setEditingSlotIdx(null)}
                                >
                                  ×
                                </button>
                              </div>
                            ) : (
                              <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                                {slot.resolution === "CUSTOM_MINT" && (
                                  <button
                                    type="button"
                                    className="pill-chip"
                                    onClick={() => {
                                      setEditingSlotIdx(slot.slotIndex);
                                      setSlotNameDraft(cleanArrows(slot.finalDisplayName));
                                    }}
                                  >
                                    Rename
                                  </button>
                                )}
                                {slot.resolution === "CUSTOM_MINT" && slot.fallbackNativeTemplate && (
                                  <button
                                    type="button"
                                    className="pill-chip"
                                    onClick={() => {
                                      const next: Record<number, "CUSTOM_MINT" | "NATIVE_FALLBACK"> = {
                                        ...slotOverrides,
                                        [slot.slotIndex]: "NATIVE_FALLBACK"
                                      };
                                      setSlotOverrides(next);
                                      void recompileForGym(extract, activeGym, next, customExTitles);
                                    }}
                                  >
                                    Use {slot.fallbackNativeTemplate.title}
                                  </button>
                                )}
                                {slot.resolution === "NATIVE_FALLBACK" && (
                                  <button
                                    type="button"
                                    className="pill-chip"
                                    onClick={() => {
                                      const next: Record<number, "CUSTOM_MINT" | "NATIVE_FALLBACK"> = {
                                        ...slotOverrides,
                                        [slot.slotIndex]: "CUSTOM_MINT"
                                      };
                                      setSlotOverrides(next);
                                      void recompileForGym(extract, activeGym, next, customExTitles);
                                    }}
                                  >
                                    Use Custom Move
                                  </button>
                                )}
                                {plan.slots.length > 1 && (
                                  <button
                                    type="button"
                                    className="pill-chip danger"
                                    onClick={() => void handleRemoveSlot(slot.slotIndex)}
                                  >
                                    Remove
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Quiet + Add Exercise Bar */}
                <div style={{ marginTop: 10 }}>
                  {showAddMoveBar ? (
                    <div style={{ display: "flex", gap: 6 }}>
                      <input
                        type="text"
                        className="input-box"
                        style={{ height: 38 }}
                        placeholder="e.g. Plank 3x60s or Face Pull 3x15"
                        value={addMoveInput}
                        onChange={(e) => setAddMoveInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            void handleAppendMovementLine();
                          }
                        }}
                      />
                      <button
                        type="button"
                        className="pill-chip primary"
                        style={{ height: 38 }}
                        onClick={() => void handleAppendMovementLine()}
                      >
                        Add
                      </button>
                      <button
                        type="button"
                        className="circle-btn"
                        style={{ height: 38, width: 38 }}
                        onClick={() => {
                          setShowAddMoveBar(false);
                          setAddMoveInput("");
                        }}
                      >
                        ×
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="pill-chip"
                      onClick={() => setShowAddMoveBar(true)}
                    >
                      + Add exercise
                    </button>
                  )}
                </div>

                <div style={{ marginTop: 14 }}>
                  {isConnected ? (
                    <button
                      type="button"
                      className="primary-pill-btn"
                      onClick={() => {
                        setSyncMode("create");
                        setTargetRoutineId(null);
                        setShowSaveModal(true);
                      }}
                    >
                      Save to Hevy
                    </button>
                  ) : (
                    <a href="/api/hevy/oauth/start" className="primary-pill-btn">
                      Connect Hevy to Save
                    </a>
                  )}
                </div>
              </section>
            )}
          </>
        )}

        {/* =============================================================== */}
        {/* TAB 2: ROUTINES                                                 */}
        {/* =============================================================== */}
        {activeTab === "routines" && (
          <section className="card">
            <div className="workout-title-row">
              <h1 style={{ fontSize: 20, fontWeight: 750 }}>Routines</h1>
              <div style={{ display: "flex", gap: 6 }}>
                {isConnected && (
                  <>
                    <a href="https://hevy.com" target="_blank" rel="noopener noreferrer" className="pill-chip">
                      Open Hevy
                    </a>
                    <button
                      type="button"
                      className="circle-btn"
                      aria-label="Refresh routines"
                      onClick={() => void refreshSession()}
                    >
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <path d="M21 12a9 9 0 1 1-2.64-6.36M21 3v6h-6" />
                      </svg>
                    </button>
                  </>
                )}
              </div>
            </div>

            {!isConnected ? (
              <div className="quiet-empty">
                <a href="/api/hevy/oauth/start" className="primary-pill-btn" style={{ maxWidth: 240 }}>
                  Connect Hevy
                </a>
              </div>
            ) : routines.length === 0 ? (
              <div className="quiet-empty">No routines in Hevy yet.</div>
            ) : (
              <div className="exercise-rows">
                {routines.map((r) => {
                  const locked = isProtectedRoutine(r);
                  const folder = r.folderId ? folderMap.get(r.folderId) : null;
                  return (
                    <div key={r.id} className="exercise-row">
                      {renamingRoutineId === r.id ? (
                        <div style={{ display: "flex", gap: 6 }}>
                          <input
                            type="text"
                            className="input-box"
                            style={{ height: 38 }}
                            value={routineNameDraft}
                            onChange={(e) => setRoutineNameDraft(e.target.value)}
                          />
                          <button
                            type="button"
                            className="pill-chip primary"
                            onClick={() => void handleRenameRoutine(r.id)}
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            className="circle-btn"
                            onClick={() => setRenamingRoutineId(null)}
                          >
                            ×
                          </button>
                        </div>
                      ) : (
                        <div className="exercise-main" style={{ cursor: "default" }}>
                          <div className="rack-num">
                            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                              <rect x="3" y="4" width="18" height="6" rx="1.5" />
                              <rect x="3" y="14" width="18" height="6" rx="1.5" />
                            </svg>
                          </div>
                          <div className="ex-body">
                            <div className="ex-name">{r.title}</div>
                            <div className="ex-meta tnum">
                              <span>
                                {r.exerciseCount} exercises · {r.totalSets ?? 0}/
                                {HEVY_MAX_SETS_PER_ROUTINE} sets
                              </span>
                              {folder && <span className="mini-badge">{folder}</span>}
                              {locked && <span className="mini-badge adapted">Protected</span>}
                            </div>
                          </div>

                          <div style={{ display: "flex", gap: 6 }}>
                            {plan && (
                              <button
                                type="button"
                                className="pill-chip active"
                                title="Add current workout exercises"
                                onClick={() => {
                                  setSyncMode("append");
                                  setTargetRoutineId(r.id);
                                  setShowSaveModal(true);
                                }}
                              >
                                + Add
                              </button>
                            )}
                            <button
                              type="button"
                              className="circle-btn"
                              aria-label={`Rename ${r.title}`}
                              onClick={() => {
                                setRenamingRoutineId(r.id);
                                setRoutineNameDraft(r.title);
                              }}
                            >
                              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                <path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
                              </svg>
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* =============================================================== */}
        {/* TAB 3: GYM (16-Tile Visual Grid + Unit-Aware DB & Stack Steps)  */}
        {/* =============================================================== */}
        {activeTab === "gym" && (
          <section className="card">
            <div className="workout-title-row">
              {isRenamingGym ? (
                <div style={{ display: "flex", gap: 6, flex: 1 }}>
                  <input
                    type="text"
                    className="input-box"
                    style={{ height: 38 }}
                    value={gymNameDraft}
                    onChange={(e) => setGymNameDraft(e.target.value)}
                  />
                  <button
                    type="button"
                    className="pill-chip primary"
                    onClick={() => {
                      const clean = gymNameDraft.trim();
                      if (!clean) return;
                      const dup = gyms.some(
                        (g) =>
                          g.id !== activeGym.id &&
                          g.name.trim().toLowerCase() === clean.toLowerCase()
                      );
                      if (dup) {
                        setToast({ kind: "error", text: "A gym with that name already exists." });
                        return;
                      }
                      setIsRenamingGym(false);
                      void saveGymUpdate({ ...activeGym, name: clean.slice(0, 48) });
                    }}
                  >
                    Save
                  </button>
                  <button
                    type="button"
                    className="circle-btn"
                    onClick={() => setIsRenamingGym(false)}
                  >
                    ×
                  </button>
                </div>
              ) : (
                <>
                  <h1 style={{ fontSize: 20, fontWeight: 750 }}>{activeGym.name}</h1>
                  <div style={{ display: "flex", gap: 6 }}>
                    <button
                      type="button"
                      className="circle-btn"
                      aria-label="Rename gym"
                      onClick={() => {
                        setGymNameDraft(activeGym.name);
                        setIsRenamingGym(true);
                      }}
                    >
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
                      </svg>
                    </button>
                    {gyms.length > 1 && (
                      <button
                        type="button"
                        className="circle-btn"
                        aria-label="Delete gym"
                        onClick={() => void handleDeleteActiveGym()}
                      >
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                          <path d="M3 6h18M8 6V4h8v2m-9 0 1 14h8l1-14" />
                        </svg>
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>

            <div className="filter-pills" style={{ marginTop: 6 }}>
              {gyms.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  className={`pill-chip ${g.id === activeGym.id ? "active" : ""}`}
                  onClick={() => {
                    setActiveGymId(g.id);
                    persistGymsLocally(gyms, g.id);
                    void recompileForGym(extract, g, slotOverrides, customExTitles);
                  }}
                >
                  {g.name}
                </button>
              ))}
              <button
                type="button"
                className="circle-btn"
                aria-label="Add gym"
                onClick={() => setShowAddGym((v) => !v)}
              >
                +
              </button>
            </div>

            {showAddGym && (
              <div
                style={{
                  marginTop: 10,
                  padding: 12,
                  borderRadius: 14,
                  background: "var(--bg-tile)",
                  display: "flex",
                  flexDirection: "column",
                  gap: 8
                }}
              >
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                  <button
                    type="button"
                    className="pill-chip"
                    onClick={() => void handleAddOrSelectGym("Office Gym", "hotel-50lb-10stack")}
                  >
                    + Office
                  </button>
                  <button
                    type="button"
                    className="pill-chip"
                    onClick={() => void handleAddOrSelectGym("Hotel Gym", "hotel-50lb-10stack")}
                  >
                    + Hotel
                  </button>
                  <button
                    type="button"
                    className="pill-chip"
                    onClick={() => void handleAddOrSelectGym("Home Gym", "garage-rack")}
                  >
                    + Home
                  </button>
                </div>
                <div style={{ display: "flex", gap: 6 }}>
                  <input
                    type="text"
                    className="input-box"
                    style={{ height: 38 }}
                    placeholder="Gym name"
                    value={newGymName}
                    onChange={(e) => setNewGymName(e.target.value)}
                  />
                  <button
                    type="button"
                    className="pill-chip primary"
                    onClick={() => void handleAddOrSelectGym(newGymName)}
                  >
                    Add
                  </button>
                </div>
              </div>
            )}

            {/* Unit-Aware Dumbbell Cap & Cable Stack Step Pills */}
            <div className="filter-pills" style={{ marginTop: 14 }}>
              <span style={{ fontSize: 12, fontWeight: 700, color: "var(--text-muted)" }}>
                MAX DB
              </span>
              {dbCapChoices.map((cap) => (
                <button
                  key={cap}
                  type="button"
                  className={`pill-chip tnum ${
                    activeGym.availableCategories.includes("dumbbell") &&
                    activeGym.increments.dumbbellMax === cap
                      ? "active"
                      : ""
                  }`}
                  style={{ height: 30, padding: "0 10px" }}
                  onClick={() =>
                    void saveGymUpdate({
                      ...activeGym,
                      availableCategories: Array.from(
                        new Set([...activeGym.availableCategories, "dumbbell"])
                      ),
                      increments: { ...activeGym.increments, dumbbellMax: cap }
                    })
                  }
                >
                  {cap} {activeGym.unitSystem}
                </button>
              ))}
            </div>

            <div className="filter-pills" style={{ marginTop: 8 }}>
              <span style={{ fontSize: 12, fontWeight: 700, color: "var(--text-muted)" }}>
                CABLE STEP
              </span>
              {cableStepChoices.map((step) => (
                <button
                  key={step}
                  type="button"
                  className={`pill-chip tnum ${activeGym.increments.cableStackStep === step ? "active" : ""}`}
                  style={{ height: 30, padding: "0 10px" }}
                  onClick={() =>
                    void saveGymUpdate({
                      ...activeGym,
                      increments: { ...activeGym.increments, cableStackStep: step }
                    })
                  }
                >
                  {step} {activeGym.unitSystem}
                </button>
              ))}
            </div>

            {/* 16-Tile Visual Equipment Grid */}
            <div
              style={{
                fontSize: 12,
                fontWeight: 700,
                color: "var(--text-muted)",
                marginTop: 16
              }}
            >
              EQUIPMENT
            </div>
            <div className="equip-grid">
              {EQUIPMENT_GRID_ITEMS.map((item) => {
                const on = isEquipmentItemEnabled(activeGym, item);
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={`equip-tile ${!on ? "missing" : ""}`}
                    onClick={() => void saveGymUpdate(toggleEquipmentItem(activeGym, item))}
                  >
                    <ExerciseTileIcon name={item.label} />
                    <span style={{ fontSize: 13.5, fontWeight: 650 }}>{item.label}</span>
                    <span className="equip-check">{on ? "✓" : "✕"}</span>
                  </button>
                );
              })}
            </div>
          </section>
        )}
      </main>

      {/* Mobile 3-Tab Bottom Navigation */}
      <nav className="mobile-nav" aria-label="Bottom">
        <button
          type="button"
          className={`mobile-nav-btn ${activeTab === "workout" ? "active" : ""}`}
          onClick={() => setActiveTab("workout")}
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <circle cx="12" cy="12" r="9" />
            <path d="M12 8v8M8 12h8" />
          </svg>
          <span>Workout</span>
        </button>
        <button
          type="button"
          className={`mobile-nav-btn ${activeTab === "routines" ? "active" : ""}`}
          onClick={() => setActiveTab("routines")}
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <rect x="3" y="4" width="18" height="6" rx="1.5" />
            <rect x="3" y="14" width="18" height="6" rx="1.5" />
          </svg>
          <span>Routines</span>
        </button>
        <button
          type="button"
          className={`mobile-nav-btn ${activeTab === "gym" ? "active" : ""}`}
          onClick={() => setActiveTab("gym")}
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M6.5 6.5v11M17.5 6.5v11M3 9v6M21 9v6M6.5 12h11" />
          </svg>
          <span>Gym</span>
        </button>
      </nav>

      {/* Minimal Save to Hevy Sheet */}
      {showSaveModal && (
        <div
          className="modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowSaveModal(false);
          }}
        >
          <div className="modal-sheet" role="dialog" aria-modal="true">
            <div className="workout-title-row" style={{ marginBottom: 0 }}>
              <h2 style={{ fontSize: 18, fontWeight: 750 }}>Save to Hevy</h2>
              <button
                type="button"
                className="circle-btn"
                onClick={() => setShowSaveModal(false)}
              >
                ×
              </button>
            </div>

            <div className="filter-pills" style={{ marginTop: 0 }}>
              {(
                [
                  ["create", "New Routine"],
                  ["append", "Add to Existing"],
                  ["replace", "Replace"]
                ] as const
              ).map(([m, label]) => (
                <button
                  key={m}
                  type="button"
                  className={`pill-chip ${syncMode === m ? "active" : ""}`}
                  onClick={() => setSyncMode(m)}
                >
                  {label}
                </button>
              ))}
            </div>

            {syncMode === "create" ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <div className="filter-pills" style={{ marginTop: 0 }}>
                  <button
                    type="button"
                    className={`pill-chip ${folderMode === "none" ? "active" : ""}`}
                    onClick={() => setFolderMode("none")}
                  >
                    My Routines
                  </button>
                  {folders.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      className={`pill-chip ${folderMode === "existing" && selectedFolderId === f.id ? "active" : ""}`}
                      onClick={() => {
                        setFolderMode("existing");
                        setSelectedFolderId(f.id);
                      }}
                    >
                      {f.title}
                    </button>
                  ))}
                  <button
                    type="button"
                    className={`pill-chip ${folderMode === "new" ? "active" : ""}`}
                    onClick={() => setFolderMode("new")}
                  >
                    + Folder
                  </button>
                </div>
                {folderMode === "new" && (
                  <input
                    type="text"
                    className="input-box"
                    style={{ height: 40 }}
                    placeholder="Folder name"
                    value={newFolderTitle}
                    onChange={(e) => setNewFolderTitle(e.target.value)}
                  />
                )}
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 6, maxHeight: 200, overflowY: "auto" }}>
                {routines.map((r) => {
                  const locked = syncMode === "replace" && isProtectedRoutine(r);
                  const chosen = targetRoutineId === r.id;
                  return (
                    <button
                      key={r.id}
                      type="button"
                      disabled={locked}
                      className={`equip-tile ${chosen ? "selected" : ""}`}
                      style={{
                        borderColor: chosen ? "var(--accent)" : undefined,
                        opacity: locked ? 0.45 : 1
                      }}
                      onClick={() => setTargetRoutineId(r.id)}
                    >
                      <span style={{ fontWeight: 650, fontSize: 14 }}>{r.title}</span>
                      <span style={{ marginLeft: "auto", fontSize: 12, color: "var(--text-secondary)" }}>
                        {locked ? "Protected" : `${r.exerciseCount} exercises`}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            <button
              type="button"
              className="primary-pill-btn"
              onClick={() => void handleSaveToHevy()}
            >
              Confirm &amp; Save
            </button>
          </div>
        </div>
      )}

      {/* Consolidated Settings & Onboarding Sheet */}
      {showSettingsModal && (
        <div
          className="modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowSettingsModal(false);
          }}
        >
          <div className="modal-sheet" role="dialog" aria-modal="true" aria-label="Settings">
            <div className="workout-title-row" style={{ marginBottom: 0 }}>
              <h2 style={{ fontSize: 18, fontWeight: 750 }}>Settings</h2>
              <button
                type="button"
                className="circle-btn"
                onClick={() => setShowSettingsModal(false)}
              >
                ×
              </button>
            </div>

            {/* Hevy Account */}
            <div className="settings-row">
              <div>
                <div className="settings-label">Hevy Account</div>
                <div className="settings-sub">
                  {isConnected ? `Connected as @${sessionState?.username ?? "hevy"}` : "Not connected"}
                </div>
              </div>
              {isConnected ? (
                <button
                  type="button"
                  className="pill-chip"
                  onClick={async () => {
                    await fetch("/api/hevy/oauth/disconnect", { method: "POST" });
                    await refreshSession();
                    setToast({ kind: "success", text: "Signed out" });
                  }}
                >
                  Sign out
                </button>
              ) : (
                <a href="/api/hevy/oauth/start" className="pill-chip primary">
                  Connect
                </a>
              )}
            </div>

            {/* Theme */}
            <div className="settings-row">
              <div className="settings-label">Appearance</div>
              <div style={{ display: "flex", gap: 6 }}>
                <button
                  type="button"
                  className={`pill-chip ${theme === "light" ? "active" : ""}`}
                  onClick={() => {
                    if (theme !== "light") toggleTheme();
                  }}
                >
                  Light
                </button>
                <button
                  type="button"
                  className={`pill-chip ${theme === "dark" ? "active" : ""}`}
                  onClick={() => {
                    if (theme !== "dark") toggleTheme();
                  }}
                >
                  Dark
                </button>
              </div>
            </div>

            {/* Weight Units (Converts MAX DB & CABLE STEP cleanly!) */}
            <div className="settings-row">
              <div className="settings-label">Units</div>
              <div style={{ display: "flex", gap: 6 }}>
                {(["lb", "kg"] as const).map((u) => (
                  <button
                    key={u}
                    type="button"
                    className={`pill-chip ${activeGym.unitSystem === u ? "active" : ""}`}
                    onClick={() => void saveGymUpdate(convertGymUnitSystem(activeGym, u))}
                  >
                    {u}
                  </button>
                ))}
              </div>
            </div>

            {/* Optional Gemini API Key */}
            <div style={{ borderTop: "1px solid var(--border-subtle)", paddingTop: 11, display: "flex", flexDirection: "column", gap: 8 }}>
              <div className="settings-label">Gemini API Key (Optional)</div>
              <div style={{ display: "flex", gap: 6 }}>
                <input
                  type="password"
                  className="input-box"
                  style={{ height: 40 }}
                  placeholder="AIzaSy..."
                  value={byokKey}
                  onChange={(e) => setByokKey(e.target.value)}
                />
                {byokKey.trim() && (
                  <button
                    type="button"
                    className="pill-chip"
                    style={{ height: 40 }}
                    onClick={() => {
                      setByokKey("");
                      window.sessionStorage.removeItem(BYOK_STORAGE_KEY);
                      setToast({ kind: "success", text: "Cleared Gemini API key" });
                    }}
                  >
                    Clear
                  </button>
                )}
                <button
                  type="button"
                  className="pill-chip primary"
                  style={{ height: 40 }}
                  onClick={() => {
                    if (byokKey.trim()) {
                      window.sessionStorage.setItem(BYOK_STORAGE_KEY, byokKey.trim());
                      setToast({ kind: "success", text: "Saved Gemini API key" });
                    } else {
                      window.sessionStorage.removeItem(BYOK_STORAGE_KEY);
                    }
                    setShowSettingsModal(false);
                  }}
                >
                  Save
                </button>
              </div>
            </div>

            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: "var(--text-muted)" }}>
              <span>Active gym: {activeGym.name}{missingCount > 0 ? ` (${missingCount} off)` : ""}</span>
              <a
                href="/privacy"
                target="_blank"
                rel="noopener noreferrer"
                style={{ textDecoration: "underline" }}
              >
                Privacy
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
