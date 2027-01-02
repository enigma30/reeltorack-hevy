"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AiSource,
  applyDisableHardwareToGym,
  BRAND,
  buildOfflineWorkoutFallback,
  buildPresetGymForUnit,
  buildSavePreflightSummary,
  CompiledRoutinePlan,
  ExtractedMovement,
  extractYoutubeVideoId,
  formatGymStationsChip,
  formatPlainAiSourceLabel,
  getImportStageLabel,
  GYM_PRESETS,
  GymProfile,
  HEVY_FREE_TIER_CUSTOM_EXERCISE_LIMIT,
  HevyEquipmentCategory,
  HEVY_MAX_SETS_PER_ROUTINE,
  inferDefaultUnitSystemFromLocale,
  mapErrorToRecoveryAction,
  QUICK_GYM_PRESET_OPTIONS,
  QuickGymPresetOption,
  recommendGymExerciseAlternatives,
  RecommendedExerciseAlternative,
  RecoveryActionKind,
  repairAiKeyModeOnBoot,
  resolveMovementHardwareDisableOption,
  resolveSetupChecklist,
  scalePrescribedLoadForAlternative,
  shouldRestorePersistedDraft,
  summarizeGymAdaptations,
  swapSlotIndexList,
  swapSlotIndexRecord,
  VideoWorkoutExtract
} from "@reeltorack/shared";

interface ExistingHevyRoutineExerciseSummary {
  index: number;
  templateId: string;
  title: string;
  setCount: number;
  repSummary: string;
  weightKg: number | null;
}

interface ExistingHevyRoutineSummary {
  id: string;
  title: string;
  folderId?: number | null;
  exerciseCount: number;
  totalSets?: number;
  updatedAt: string | null;
  exercises?: ExistingHevyRoutineExerciseSummary[];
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
  serverGeminiConfigured?: boolean;
  freePoolCooldown?: boolean;
  gyms: GymProfile[];
  existingHevyRoutines?: ExistingHevyRoutineSummary[];
  existingHevyFolders?: ExistingHevyFolderSummary[];
}

type TabId = "import" | "routines" | "gym";
type WorkoutSourceMode = "link" | "generate";
type GymPlanFocus = "push" | "pull" | "lower" | "upper" | "full_body" | "conditioning";
type SyncMode = "create" | "append" | "replace";
type AiKeyMode = "mine" | "free_pool" | "off";
type HardwareKey = keyof GymProfile["specificHardware"];

interface LocalPersistedState {
  activeGymId?: string;
  gyms?: GymProfile[];
  gymConfirmedAt?: string | null;
  shareIntentSeen?: boolean;
}

interface PersistedDraftWorkout {
  extract: VideoWorkoutExtract;
  plan: CompiledRoutinePlan;
  aiSource?: AiSource | null;
  workoutTitle: string;
  titleTouched: boolean;
  slotOverrides: Record<number, "CUSTOM_MINT" | "NATIVE_FALLBACK">;
  skipAdaptSlots?: number[];
  customExTitles: Record<number, string>;
  updatedAtMs?: number;
  savedAtIso?: string | null;
}

interface SavedWorkoutReceipt {
  savedAtIso: string;
  routineId: string;
  routineTitle: string;
  syncMode: SyncMode;
}

interface PickedScanPhoto {
  id: string;
  dataUrl: string;
  base64Data: string;
  mimeType: string;
}

interface GymScanPreviewState {
  draftGym: GymProfile;
  detectedConfidences: Record<string, number>;
  foundCount: number;
  missingLabels: string[];
  saveAsNewOpen: boolean;
  newGymTitle: string;
}

const LOCAL_STATE_KEY = "reeltorack_hevy_state_v1";
const DRAFT_STORAGE_KEY = "rtr_active_draft_v1";
const BYOK_SESSION_STORAGE_KEY = "rtr_byok_gemini_key_session";
const BYOK_LOCAL_STORAGE_KEY = "rtr_byok_gemini_key_local";
const BYOK_REMEMBER_KEY = "rtr_byok_remember_v1";
const AI_KEY_MODE_STORAGE_KEY = "rtr_ai_key_mode_v1";
const TIP_DISMISSED_STORAGE_KEY = "rtr_tip_dismissed_v1";
const THEME_STORAGE_KEY = "rtr_theme_pref_v1";

const SAMPLE_YOUTUBE_CHIPS: ReadonlyArray<{
  id: string;
  label: string;
  url: string;
}> = [
  {
    id: "sample-yt-bb-complex",
    label: "DL → Clean → OHP",
    url: "https://www.youtube.com/watch?v=DxghLH1-ajQ"
  },
  {
    id: "sample-yt-hotel-push",
    label: "Hotel DB Push",
    url: "https://www.youtube.com/watch?v=awB4-B9zlqc"
  },
  {
    id: "sample-yt-kb-orbit",
    label: "KB Around the World",
    url: "https://www.youtube.com/watch?v=N4mMVG8S5Kg"
  }
];

const DEFAULT_MY_GYM: GymProfile = {
  ...GYM_PRESETS[0]!,
  id: "my-gym-default",
  name: "My Gym",
  source: "custom"
};

type EquipmentGridEntry =
  | { id: string; confKey: string; label: string; mode: "category"; category: HevyEquipmentCategory }
  | { id: string; confKey: string; label: string; mode: "hardware"; key: HardwareKey };

const EQUIPMENT_GRID_ITEMS: ReadonlyArray<EquipmentGridEntry> = [
  { id: "cat-dumbbell", confKey: "dumbbell", label: "Dumbbells", mode: "category", category: "dumbbell" },
  { id: "cat-kettlebell", confKey: "kettlebell", label: "Kettlebells", mode: "category", category: "kettlebell" },
  { id: "hw-barbell", confKey: "barbell_olympic", label: "Barbell", mode: "hardware", key: "barbell_olympic" },
  { id: "hw-ez", confKey: "ez_curl_bar", label: "EZ-Bar", mode: "hardware", key: "ez_curl_bar" },
  { id: "hw-trap", confKey: "trap_bar", label: "Trap Bar", mode: "hardware", key: "trap_bar" },
  { id: "hw-bench", confKey: "adjustable_bench", label: "Bench", mode: "hardware", key: "adjustable_bench" },
  { id: "hw-cables", confKey: "dual_adjustable_cable", label: "Cables", mode: "hardware", key: "dual_adjustable_cable" },
  { id: "hw-pulldown", confKey: "lat_pulldown_station", label: "Lat Pulldown", mode: "hardware", key: "lat_pulldown_station" },
  { id: "hw-row", confKey: "seated_row_cable", label: "Cable Row", mode: "hardware", key: "seated_row_cable" },
  { id: "hw-smith", confKey: "smith_machine", label: "Smith", mode: "hardware", key: "smith_machine" },
  { id: "hw-legpress", confKey: "leg_press", label: "Leg Press", mode: "hardware", key: "leg_press" },
  { id: "hw-hacksquat", confKey: "hack_or_pendulum_squat", label: "Hack Squat", mode: "hardware", key: "hack_or_pendulum_squat" },
  { id: "hw-legcurl", confKey: "leg_extension_curl", label: "Leg Ext / Curl", mode: "hardware", key: "leg_extension_curl" },
  { id: "hw-pecdeck", confKey: "pec_deck_fly", label: "Pec Deck", mode: "hardware", key: "pec_deck_fly" },
  { id: "hw-pullup", confKey: "pullup_bar", label: "Pull-Up Bar", mode: "hardware", key: "pullup_bar" },
  { id: "hw-dip", confKey: "dip_bars", label: "Dip Bars", mode: "hardware", key: "dip_bars" }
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

function formatMuscleToken(raw: string): string {
  return raw
    .split("_")
    .map((w) => (w ? w[0]!.toUpperCase() + w.slice(1) : ""))
    .join(" ");
}

function formatAiSourceLabel(src: AiSource | null): string | null {
  return formatPlainAiSourceLabel(src);
}

function formatSupersetLabel(group: number | null | undefined): string | null {
  if (group == null || !Number.isFinite(group) || group < 0) return null;
  const idx = Math.max(0, Math.floor(group) - 1);
  const letter = String.fromCharCode(65 + (idx % 26));
  return `Superset ${letter}`;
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

async function resizeImageFileToJpeg(file: File, maxDim = 1280): Promise<PickedScanPhoto> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read image file."));
    reader.onload = () => {
      const srcUrl = String(reader.result ?? "");
      const img = new Image();
      img.onerror = () => reject(new Error("Unsupported image format."));
      img.onload = () => {
        const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("Canvas unavailable."));
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        const dataUrl = canvas.toDataURL("image/jpeg", 0.78);
        const base64Data = dataUrl.replace(/^data:image\/jpeg;base64,/, "");
        resolve({
          id: `ph-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
          dataUrl,
          base64Data,
          mimeType: "image/jpeg"
        });
      };
      img.src = srcUrl;
    };
    reader.readAsDataURL(file);
  });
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
  const [activeTab, setActiveTab] = useState<TabId>("import");
  const [sourceMode, setSourceMode] = useState<WorkoutSourceMode>("link");
  const [tipDismissed, setTipDismissed] = useState(true);

  const [sessionState, setSessionState] = useState<SessionState | null>(null);
  const [sessionLoaded, setSessionLoaded] = useState(false);

  const [gyms, setGyms] = useState<GymProfile[]>([DEFAULT_MY_GYM]);
  const [activeGymId, setActiveGymId] = useState<string>(DEFAULT_MY_GYM.id);
  const activeGym = useMemo(
    () => gyms.find((g) => g.id === activeGymId) ?? gyms[0] ?? DEFAULT_MY_GYM,
    [gyms, activeGymId]
  );

  // Inputs & Social Rescue
  const [urlInput, setUrlInput] = useState("");
  const [showTextBox, setShowTextBox] = useState(false);
  const [textInput, setTextInput] = useState("");
  const [pickedVideoFile, setPickedVideoFile] = useState<File | null>(null);
  const [socialRescue, setSocialRescue] = useState<{
    platform: "instagram_reel" | "tiktok";
    captionHint: string | null;
  } | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const textBoxRef = useRef<HTMLTextAreaElement | null>(null);
  const rackSheetRef = useRef<HTMLElement | null>(null);

  // Generate Mode
  const [focus, setFocus] = useState<GymPlanFocus>("upper");
  const [duration, setDuration] = useState<30 | 45 | 60>(45);

  // Active Compiled Workout
  const [extract, setExtract] = useState<VideoWorkoutExtract | null>(null);
  const [plan, setPlan] = useState<CompiledRoutinePlan | null>(null);
  const [aiSource, setAiSource] = useState<AiSource | null>(null);
  const [workoutTitle, setWorkoutTitle] = useState("");
  const [titleTouched, setTitleTouched] = useState(false);
  const [slotOverrides, setSlotOverrides] = useState<Record<number, "CUSTOM_MINT" | "NATIVE_FALLBACK">>({});
  const [skipAdaptSlots, setSkipAdaptSlots] = useState<number[]>([]);
  const [customExTitles, setCustomExTitles] = useState<Record<number, string>>({});
  const [expandedSlotIdx, setExpandedSlotIdx] = useState<number | null>(null);
  const [swapOpenSlotIdx, setSwapOpenSlotIdx] = useState<number | null>(null);
  const [editingSlotIdx, setEditingSlotIdx] = useState<number | null>(null);
  const [slotNameDraft, setSlotNameDraft] = useState("");
  const [showAddMoveBar, setShowAddMoveBar] = useState(false);
  const [addMoveInput, setAddMoveInput] = useState("");
  const [pinnedTargetRoutineId, setPinnedTargetRoutineId] = useState<string | null>(null);

  // Save to Hevy Modal (2-option default; Replace revealed only when 4-routine cap hit)
  const [showSaveModal, setShowSaveModal] = useState(false);
  const [syncMode, setSyncMode] = useState<SyncMode>("create");
  const [showReplaceOption, setShowReplaceOption] = useState(false);
  const [targetRoutineId, setTargetRoutineId] = useState<string | null>(null);
  const [folderMode, setFolderMode] = useState<"none" | "existing" | "new">("none");
  const [selectedFolderId, setSelectedFolderId] = useState<number | null>(null);
  const [newFolderTitle, setNewFolderTitle] = useState("Workouts");

  // Routines & Folders Management
  const [renamingRoutineId, setRenamingRoutineId] = useState<string | null>(null);
  const [routineNameDraft, setRoutineNameDraft] = useState("");
  const [expandedRoutineId, setExpandedRoutineId] = useState<string | null>(null);
  const [selectedFolderFilter, setSelectedFolderFilter] = useState<number | "all">("all");
  const [showCreateFolderBar, setShowCreateFolderBar] = useState(false);
  const [createFolderDraft, setCreateFolderDraft] = useState("");

  // Gym Add / Rename & Multi-Photo Scan
  const [showAddGym, setShowAddGym] = useState(false);
  const [newGymName, setNewGymName] = useState("");
  const [isRenamingGym, setIsRenamingGym] = useState(false);
  const [gymNameDraft, setGymNameDraft] = useState("");
  const [showGymScanPanel, setShowGymScanPanel] = useState(false);
  const [scanPhotos, setScanPhotos] = useState<PickedScanPhoto[]>([]);
  const [scanPreview, setScanPreview] = useState<GymScanPreviewState | null>(null);
  const gymPhotoInputRef = useRef<HTMLInputElement | null>(null);

  // Settings Sheet & AI Key Strategy (Mine · Shared · Off) + Setup Guide Tab
  const [settingsTab, setSettingsTab] = useState<"prefs" | "guide">("prefs");
  const [showShareInstallSteps, setShowShareInstallSteps] = useState(false);
  const [isMobileBrowser, setIsMobileBrowser] = useState(false);
  const [isStandalonePwa, setIsStandalonePwa] = useState(false);
  const [isOnline, setIsOnline] = useState(true);
  const [gymConfirmedAt, setGymConfirmedAt] = useState<string | null>(null);
  const [shareIntentSeen, setShareIntentSeen] = useState(false);
  const [quickPresetDismissed, setQuickPresetDismissed] = useState(false);
  const [showAdaptationDetails, setShowAdaptationDetails] = useState(false);
  const [savedReceipt, setSavedReceipt] = useState<SavedWorkoutReceipt | null>(null);
  const [keyRepairedHint, setKeyRepairedHint] = useState(false);
  const [tipsReplayedInline, setTipsReplayedInline] = useState(false);

  const [keyMode, setKeyMode] = useState<AiKeyMode>("free_pool");
  const [byokKey, setByokKey] = useState("");
  const [rememberKey, setRememberKey] = useState(false);
  const [keyCheckState, setKeyCheckState] = useState<{
    status: "idle" | "checking" | "ok" | "invalid" | "quota";
    message?: string;
  }>({ status: "idle" });
  const [showSettingsModal, setShowSettingsModal] = useState(false);

  const activeRequestRef = useRef<{
    controller: AbortController;
    abortReason?: "user" | "timeout";
    stageTimers: Array<ReturnType<typeof setTimeout>>;
    timeoutId: ReturnType<typeof setTimeout>;
  } | null>(null);
  const lastRetryActionRef = useRef<(() => void) | null>(null);
  const hasBootedRef = useRef(false);

  // Toast
  const [toast, setToast] = useState<{
    kind: "loading" | "success" | "error";
    text: string;
    canCancel?: boolean;
    recoveryAction?: RecoveryActionKind;
    recoveryLabel?: string;
    secondaryAction?: "paste_text" | "open_ai_settings";
    secondaryLabel?: string;
    undoSnapshot?: StoredSnapshotItem;
    openHevy?: boolean;
    openSettings?: boolean;
  } | null>(null);

  const clearActiveRequestTimers = useCallback(() => {
    const cur = activeRequestRef.current;
    if (!cur) return;
    for (const t of cur.stageTimers) clearTimeout(t);
    clearTimeout(cur.timeoutId);
    activeRequestRef.current = null;
  }, []);

  const cancelActiveRequest = useCallback(() => {
    const cur = activeRequestRef.current;
    if (cur) {
      cur.abortReason = "user";
      for (const t of cur.stageTimers) clearTimeout(t);
      clearTimeout(cur.timeoutId);
      cur.controller.abort();
      activeRequestRef.current = null;
    }
    setToast(null);
  }, []);

  const startStagedRequest = useCallback(
    (kind: "video" | "scan" | "plan", timeoutMs = 95_000) => {
      const prev = activeRequestRef.current;
      if (prev) {
        prev.abortReason = "user";
        for (const t of prev.stageTimers) clearTimeout(t);
        clearTimeout(prev.timeoutId);
        prev.controller.abort();
      }
      const controller = new AbortController();
      const entry = {
        controller,
        abortReason: undefined as "user" | "timeout" | undefined,
        stageTimers: [] as Array<ReturnType<typeof setTimeout>>,
        timeoutId: setTimeout(() => {
          entry.abortReason = "timeout";
          controller.abort();
        }, timeoutMs)
      };
      setToast({
        kind: "loading",
        text: getImportStageLabel(kind, 0),
        canCancel: true
      });
      const delays = kind === "video" ? [2800, 7200] : [2600];
      delays.forEach((ms, idx) => {
        const timer = setTimeout(() => {
          if (activeRequestRef.current === entry && !controller.signal.aborted) {
            setToast({
              kind: "loading",
              text: getImportStageLabel(kind, idx + 1),
              canCancel: true
            });
          }
        }, ms);
        entry.stageTimers.push(timer);
      });
      activeRequestRef.current = entry;
      return entry;
    },
    []
  );

  const showMappedErrorToast = useCallback(
    (params: {
      status?: number;
      reasonCode?: string;
      rawMessage?: string;
      retryFn?: (() => void) | null;
      allowPasteTextFallback?: boolean;
      undoSnapshot?: StoredSnapshotItem;
    }) => {
      lastRetryActionRef.current = params.retryFn ?? null;
      const mapped = mapErrorToRecoveryAction({
        status: params.status,
        reasonCode: params.reasonCode,
        rawMessage: params.rawMessage,
        isOffline: !isOnline,
        canRetry: Boolean(params.retryFn),
        allowPasteTextFallback: params.allowPasteTextFallback
      });
      setToast({
        kind: "error",
        text: mapped.message,
        recoveryAction: mapped.action,
        recoveryLabel: mapped.actionLabel,
        secondaryAction: mapped.secondaryAction,
        secondaryLabel: mapped.secondaryActionLabel,
        undoSnapshot: params.undoSnapshot
      });
    },
    [isOnline]
  );

  const persistGymsLocally = useCallback(
    (
      nextGyms: GymProfile[],
      nextActiveId: string,
      opts?: { confirmedAt?: string | null; shareSeen?: boolean }
    ) => {
      try {
        const rawPrev = window.localStorage.getItem(LOCAL_STATE_KEY);
        const prev = rawPrev ? (JSON.parse(rawPrev) as LocalPersistedState) : {};
        const payload: LocalPersistedState = {
          gyms: nextGyms,
          activeGymId: nextActiveId,
          gymConfirmedAt:
            opts?.confirmedAt !== undefined ? opts.confirmedAt : prev.gymConfirmedAt ?? gymConfirmedAt,
          shareIntentSeen:
            opts?.shareSeen !== undefined ? opts.shareSeen : prev.shareIntentSeen ?? shareIntentSeen
        };
        window.localStorage.setItem(LOCAL_STATE_KEY, JSON.stringify(payload));
      } catch {
        // Ignore storage quota errors
      }
    },
    [gymConfirmedAt, shareIntentSeen]
  );

  const persistDraft = useCallback((draft: PersistedDraftWorkout | null) => {
    try {
      if (!draft) {
        window.sessionStorage.removeItem(DRAFT_STORAGE_KEY);
      } else {
        window.sessionStorage.setItem(
          DRAFT_STORAGE_KEY,
          JSON.stringify({ ...draft, updatedAtMs: draft.updatedAtMs ?? Date.now() })
        );
      }
    } catch {
      // Ignore storage quota errors
    }
  }, []);

  useEffect(() => {
    if (extract && plan && !savedReceipt) {
      persistDraft({
        extract,
        plan,
        aiSource,
        workoutTitle,
        titleTouched,
        slotOverrides,
        skipAdaptSlots,
        customExTitles,
        updatedAtMs: Date.now(),
        savedAtIso: null
      });
    }
  }, [
    extract,
    plan,
    aiSource,
    workoutTitle,
    titleTouched,
    slotOverrides,
    skipAdaptSlots,
    customExTitles,
    savedReceipt,
    persistDraft
  ]);

  const persistKeySettings = useCallback(
    (nextMode: AiKeyMode, nextKey: string, nextRemember: boolean) => {
      try {
        window.localStorage.setItem(AI_KEY_MODE_STORAGE_KEY, nextMode);
        window.localStorage.setItem(BYOK_REMEMBER_KEY, nextRemember ? "1" : "0");
        const trimmed = nextKey.trim();
        if (!trimmed) {
          window.sessionStorage.removeItem(BYOK_SESSION_STORAGE_KEY);
          window.localStorage.removeItem(BYOK_LOCAL_STORAGE_KEY);
        } else if (nextRemember) {
          window.localStorage.setItem(BYOK_LOCAL_STORAGE_KEY, trimmed);
          window.sessionStorage.removeItem(BYOK_SESSION_STORAGE_KEY);
        } else {
          window.sessionStorage.setItem(BYOK_SESSION_STORAGE_KEY, trimmed);
          window.localStorage.removeItem(BYOK_LOCAL_STORAGE_KEY);
        }
      } catch {
        // Ignore storage errors
      }
    },
    []
  );

  const buildHeaders = useCallback(
    (json = true): Record<string, string> => {
      const h: Record<string, string> = {
        "x-gemini-mode": keyMode
      };
      if (json) h["Content-Type"] = "application/json";
      if (keyMode === "mine" && byokKey.trim()) {
        h["x-gemini-key"] = byokKey.trim();
      }
      return h;
    },
    [byokKey, keyMode]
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
    (
      nextExtract: VideoWorkoutExtract,
      nextPlan: CompiledRoutinePlan,
      nextAiSource?: AiSource | null
    ) => {
      const cleanTitle = cleanArrows(nextPlan.hevyPostRoutinePayload.routine.title);
      setExtract(nextExtract);
      setPlan(nextPlan);
      setAiSource(nextAiSource ?? null);
      setSavedReceipt(null);
      setShowAdaptationDetails(false);
      setSocialRescue(null);
      setSlotOverrides({});
      setSkipAdaptSlots([]);
      setCustomExTitles({});
      setExpandedSlotIdx(null);
      setSwapOpenSlotIdx(null);
      setEditingSlotIdx(null);
      setTitleTouched(false);
      setWorkoutTitle(cleanTitle);
      scrollToRackSheet();
    },
    [scrollToRackSheet]
  );

  const handleLoadSampleChip = useCallback(
    async (chip: { id: string; label: string; url: string }, targetGym: GymProfile) => {
      setUrlInput(chip.url);
      setSocialRescue(null);
      if (!isOnline) {
        const offline = buildOfflineWorkoutFallback({ sampleId: chip.id, gym: targetGym });
        applyWorkout(offline.extract, offline.plan, offline.aiSource);
        setToast(null);
        return;
      }
      const reqEntry = startStagedRequest("plan", 20_000);
      try {
        const res = await fetch("/api/video/extract", {
          method: "POST",
          headers: buildHeaders(true),
          signal: reqEntry.controller.signal,
          body: JSON.stringify({
            sampleId: chip.id,
            gymProfile: targetGym,
            useShortNames: true
          })
        });
        const data = (await res.json()) as {
          extract?: VideoWorkoutExtract;
          plan?: CompiledRoutinePlan;
          aiSource?: AiSource;
          error?: string;
        };
        if (!res.ok || !data.extract || !data.plan) {
          const offline = buildOfflineWorkoutFallback({ sampleId: chip.id, gym: targetGym });
          applyWorkout(offline.extract, offline.plan, offline.aiSource);
          setToast(null);
          return;
        }
        applyWorkout(data.extract, data.plan, data.aiSource ?? "sample_cache");
        setToast(null);
      } catch {
        if (reqEntry.abortReason === "user") return;
        const offline = buildOfflineWorkoutFallback({ sampleId: chip.id, gym: targetGym });
        applyWorkout(offline.extract, offline.plan, offline.aiSource);
        setToast(null);
      } finally {
        if (activeRequestRef.current === reqEntry) clearActiveRequestTimers();
      }
    },
    [applyWorkout, buildHeaders, clearActiveRequestTimers, isOnline, startStagedRequest]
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
      if (!isOnline) {
        showMappedErrorToast({
          isOffline: true,
          retryFn: () => void runUrlImport(rawUrl, targetGym)
        } as { rawMessage?: string; retryFn: () => void });
        return;
      }
      setSocialRescue(null);
      const reqEntry = startStagedRequest("video", 95_000);
      try {
        const res = await fetch("/api/video/extract", {
          method: "POST",
          headers: buildHeaders(true),
          signal: reqEntry.controller.signal,
          body: JSON.stringify({
            url: rawUrl.trim(),
            gymProfile: targetGym,
            useShortNames: true
          })
        });
        const data = (await res.json()) as {
          status?: string;
          platform?: "instagram_reel" | "tiktok";
          aiSource?: AiSource;
          fallbackNotice?: string;
          extract?: VideoWorkoutExtract;
          plan?: CompiledRoutinePlan;
          captionHint?: string | null;
          reason?: string;
          reasonCode?: string;
          error?: string;
        };
        if (data.status === "NEEDS_CLIP_UPLOAD") {
          if (data.captionHint?.trim()) {
            setTextInput(data.captionHint.trim());
          }
          setSocialRescue({
            platform: data.platform === "tiktok" ? "tiktok" : "instagram_reel",
            captionHint: data.captionHint ?? null
          });
          setToast(null);
          return;
        }
        if (!res.ok || !data.extract || !data.plan) {
          showMappedErrorToast({
            status: res.status,
            reasonCode: data.reasonCode,
            rawMessage: data.error ?? "Could not import video.",
            retryFn: res.status >= 500 ? () => void runUrlImport(rawUrl, targetGym) : null,
            allowPasteTextFallback: true
          });
          return;
        }
        applyWorkout(data.extract, data.plan, data.aiSource ?? null);
        if (data.fallbackNotice) {
          setToast({
            kind: "success",
            text: data.fallbackNotice,
            openSettings: true
          });
        } else {
          setToast(null);
        }
      } catch {
        if (reqEntry.abortReason === "user") return;
        if (reqEntry.abortReason === "timeout") {
          setShowTextBox(true);
          showMappedErrorToast({
            status: 408,
            rawMessage: "Video took over 95s — paste the description/exercises or tap Retry.",
            retryFn: () => void runUrlImport(rawUrl, targetGym),
            allowPasteTextFallback: true
          });
          return;
        }
        showMappedErrorToast({
          status: 503,
          rawMessage: "Connection interrupted while importing link.",
          retryFn: () => void runUrlImport(rawUrl, targetGym),
          allowPasteTextFallback: true
        });
      } finally {
        if (activeRequestRef.current === reqEntry) clearActiveRequestTimers();
      }
    },
    [
      applyWorkout,
      buildHeaders,
      clearActiveRequestTimers,
      isOnline,
      showMappedErrorToast,
      startStagedRequest
    ]
  );

  useEffect(() => {
    const updateOnline = () => setIsOnline(window.navigator.onLine !== false);
    updateOnline();
    window.addEventListener("online", updateOnline);
    window.addEventListener("offline", updateOnline);
    return () => {
      window.removeEventListener("online", updateOnline);
      window.removeEventListener("offline", updateOnline);
    };
  }, []);

  useEffect(() => {
    if (hasBootedRef.current) return;
    hasBootedRef.current = true;
    const savedTheme = window.localStorage.getItem(THEME_STORAGE_KEY);
    const initialTheme: "light" | "dark" =
      savedTheme === "dark" || savedTheme === "light"
        ? savedTheme
        : window.matchMedia?.("(prefers-color-scheme: dark)").matches
          ? "dark"
          : "light";
    setTheme(initialTheme);
    document.documentElement.setAttribute("data-theme", initialTheme);
    setIsMobileBrowser(/\b(Android|iPhone|iPad|iPod)\b/i.test(window.navigator.userAgent));
    const standalone =
      Boolean(window.matchMedia?.("(display-mode: standalone)").matches) ||
      Boolean((window.navigator as { standalone?: boolean }).standalone);
    setIsStandalonePwa(standalone);

    const dismissed = window.localStorage.getItem(TIP_DISMISSED_STORAGE_KEY) === "1";
    setTipDismissed(dismissed);

    const savedRemember = window.localStorage.getItem(BYOK_REMEMBER_KEY) === "1";
    setRememberKey(savedRemember);
    const savedKey =
      window.localStorage.getItem(BYOK_LOCAL_STORAGE_KEY) ||
      window.sessionStorage.getItem(BYOK_SESSION_STORAGE_KEY) ||
      "";
    if (savedKey) setByokKey(savedKey);

    const savedMode = window.localStorage.getItem(AI_KEY_MODE_STORAGE_KEY);
    const repaired = repairAiKeyModeOnBoot(savedMode, savedKey);
    setKeyMode(repaired.mode);
    if (repaired.repairedFromEmptyMine) {
      setKeyRepairedHint(true);
      try {
        window.localStorage.setItem(AI_KEY_MODE_STORAGE_KEY, "free_pool");
      } catch {
        // Ignore storage error
      }
    }

    const params = new URLSearchParams(window.location.search);
    const hevyParam = params.get("hevy");
    const vParam = params.get("v")?.trim() ?? "";
    const sharedUrl =
      params.get("sharedUrl") ||
      (/^[A-Za-z0-9_-]{11}$/.test(vParam) ? `https://www.youtube.com/watch?v=${vParam}` : null);
    const sharedText = params.get("sharedText");
    const sharedDraftId = params.get("draft");
    const shareError = params.get("shareError");

    let restoredDraft = false;
    try {
      const draftRaw = window.sessionStorage.getItem(DRAFT_STORAGE_KEY);
      if (draftRaw) {
        const parsedDraft = JSON.parse(draftRaw) as PersistedDraftWorkout;
        if (
          shouldRestorePersistedDraft({
            draft: parsedDraft,
            isReturningFromOAuth: hevyParam === "connected"
          })
        ) {
          setExtract(parsedDraft.extract);
          setPlan(parsedDraft.plan);
          setAiSource(parsedDraft.aiSource ?? null);
          setWorkoutTitle(
            parsedDraft.workoutTitle ||
              cleanArrows(parsedDraft.plan.hevyPostRoutinePayload.routine.title)
          );
          setTitleTouched(Boolean(parsedDraft.titleTouched));
          setSlotOverrides(parsedDraft.slotOverrides ?? {});
          setSkipAdaptSlots(Array.isArray(parsedDraft.skipAdaptSlots) ? parsedDraft.skipAdaptSlots : []);
          setCustomExTitles(parsedDraft.customExTitles ?? {});
          restoredDraft = true;
        } else {
          window.sessionStorage.removeItem(DRAFT_STORAGE_KEY);
        }
      }
    } catch {
      // Ignore malformed draft
    }

    const localeUnit = inferDefaultUnitSystemFromLocale(window.navigator.language);
    const localeDefaultGym = convertGymUnitSystem(DEFAULT_MY_GYM, localeUnit);

    let localGyms: GymProfile[] | null = null;
    let localActiveId: string | null = null;
    let loadedConfirmedAt: string | null = null;
    let loadedShareSeen = false;
    try {
      const raw = window.localStorage.getItem(LOCAL_STATE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as LocalPersistedState & { customGyms?: GymProfile[] };
        const candidate = parsed.gyms ?? parsed.customGyms;
        if (Array.isArray(candidate) && candidate.length > 0) {
          localGyms = sanitizeGymList(candidate);
        }
        if (parsed.activeGymId) localActiveId = parsed.activeGymId;
        if (parsed.gymConfirmedAt) loadedConfirmedAt = parsed.gymConfirmedAt;
        if (parsed.shareIntentSeen) loadedShareSeen = true;
      }
    } catch {
      // Ignore malformed storage
    }

    if (sharedUrl || sharedText || sharedDraftId) {
      loadedShareSeen = true;
    }
    setGymConfirmedAt(loadedConfirmedAt);
    setShareIntentSeen(loadedShareSeen);

    if (sharedUrl) setUrlInput(sharedUrl);
    if (sharedText) {
      setTextInput(sharedText);
      setShowTextBox(true);
    }

    void (async () => {
      const sess = await refreshSession();
      const serverGyms = !localGyms && sess?.gyms
        ? sess.gyms.map((g) =>
            g.id === "my-gym-default" && !loadedConfirmedAt
              ? convertGymUnitSystem(g, localeUnit)
              : g
          )
        : sess?.gyms ?? [];
      const merged = sanitizeGymList([...(localGyms ?? []), ...serverGyms]);
      const finalGyms = merged.length > 0 ? merged : [localeDefaultGym];
      setGyms(finalGyms);
      const chosen =
        finalGyms.find((g) => g.id === localActiveId) ?? finalGyms[0] ?? localeDefaultGym;
      setActiveGymId(chosen.id);
      persistGymsLocally(finalGyms, chosen.id, {
        confirmedAt: loadedConfirmedAt,
        shareSeen: loadedShareSeen
      });

      if (hevyParam === "connected") {
        if (sess?.connected) {
          setToast({
            kind: "success",
            text: `Connected as @${sess.username ?? "hevy"}`
          });
          if (restoredDraft) {
            setSyncMode("create");
            setShowReplaceOption(false);
            setShowSaveModal(true);
          }
        }
        const url = new URL(window.location.href);
        url.searchParams.delete("hevy");
        window.history.replaceState({}, "", url.pathname + url.search);
      } else if (hevyParam) {
        setToast({ kind: "error", text: `Hevy connection error (${hevyParam})` });
      }

      if (sharedDraftId) {
        const url = new URL(window.location.href);
        url.searchParams.delete("draft");
        window.history.replaceState({}, "", url.pathname + url.search);
        setToast({ kind: "loading", text: "Loading shared video workout..." });
        try {
          const res = await fetch(`/api/drafts/${encodeURIComponent(sharedDraftId)}`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ gymProfile: chosen })
          });
          const data = (await res.json()) as {
            extract?: VideoWorkoutExtract;
            plan?: CompiledRoutinePlan;
            aiSource?: AiSource;
            error?: string;
          };
          if (res.ok && data.extract && data.plan) {
            applyWorkout(data.extract, data.plan, data.aiSource ?? "free_pool");
            setToast(null);
          } else {
            setToast({ kind: "error", text: data.error ?? "Shared video draft expired." });
          }
        } catch {
          setToast({ kind: "error", text: "Could not load shared draft." });
        }
      } else if (sharedUrl && isValidVideoUrl(sharedUrl)) {
        const url = new URL(window.location.href);
        url.searchParams.delete("sharedUrl");
        url.searchParams.delete("v");
        window.history.replaceState({}, "", url.pathname + url.search);
        await runUrlImport(sharedUrl, chosen);
      } else if (sharedText && sharedText.trim().length >= 6) {
        const url = new URL(window.location.href);
        url.searchParams.delete("sharedText");
        window.history.replaceState({}, "", url.pathname + url.search);
        try {
          const res = await fetch("/api/video/extract", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              textPrompt: sharedText.trim(),
              gymProfile: chosen,
              useShortNames: true
            })
          });
          const data = (await res.json()) as {
            extract?: VideoWorkoutExtract;
            plan?: CompiledRoutinePlan;
            aiSource?: AiSource;
          };
          if (res.ok && data.extract && data.plan) {
            applyWorkout(data.extract, data.plan, data.aiSource ?? "parsed_text");
            setShowTextBox(false);
          }
        } catch {
          // Keep prefilled text box open
        }
      } else if (shareError) {
        const url = new URL(window.location.href);
        url.searchParams.delete("shareError");
        window.history.replaceState({}, "", url.pathname + url.search);
        setToast({
          kind: "error",
          text: "Shared video requires an AI key — add a free key in Settings (⚙).",
          openSettings: true
        });
      }
    })();
  }, [applyWorkout, persistGymsLocally, refreshSession, runUrlImport]);

  const toggleTheme = () => {
    const next = theme === "light" ? "dark" : "light";
    setTheme(next);
    document.documentElement.setAttribute("data-theme", next);
    window.localStorage.setItem(THEME_STORAGE_KEY, next);
  };

  const dismissTip = () => {
    setTipDismissed(true);
    try {
      window.localStorage.setItem(TIP_DISMISSED_STORAGE_KEY, "1");
    } catch {
      // Ignore
    }
  };

  const replayTips = (closeModal = false) => {
    setTipDismissed(false);
    setQuickPresetDismissed(false);
    setTipsReplayedInline(true);
    try {
      window.localStorage.removeItem(TIP_DISMISSED_STORAGE_KEY);
    } catch {
      // Ignore
    }
    if (closeModal) {
      setActiveTab("import");
      setSourceMode("link");
      setShowSettingsModal(false);
      setToast({ kind: "success", text: "Tips & sample reels visible on Import" });
    }
  };

  const handleCheckKey = async () => {
    const trimmed = byokKey.trim();
    if (!trimmed) {
      setKeyCheckState({ status: "invalid", message: "Paste your AIza... key first." });
      return;
    }
    setKeyCheckState({ status: "checking" });
    try {
      const res = await fetch("/api/gemini/validate-key", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ apiKey: trimmed })
      });
      const data = (await res.json()) as {
        ok?: boolean;
        status?: "ok" | "invalid" | "quota";
        message?: string;
      };
      if (data.ok || data.status === "ok") {
        setKeyMode("mine");
        persistKeySettings("mine", trimmed, rememberKey);
        setKeyCheckState({ status: "ok", message: "✓ Key works" });
      } else if (data.status === "quota") {
        setKeyCheckState({ status: "quota", message: data.message ?? "Quota limit reached" });
      } else {
        setKeyCheckState({ status: "invalid", message: data.message ?? "Invalid key" });
      }
    } catch {
      setKeyCheckState({ status: "invalid", message: "Network error checking key." });
    }
  };

  const recompileForGym = useCallback(
    async (
      targetExtract: VideoWorkoutExtract | null,
      targetGym: GymProfile,
      overrides: Record<number, "CUSTOM_MINT" | "NATIVE_FALLBACK">,
      titles: Record<number, string>,
      skipSlots: number[] = skipAdaptSlots,
      keepEditedTitle = titleTouched,
      currentTitle = workoutTitle
    ) => {
      if (!targetExtract) return;
      const applyOfflineRecompile = () => {
        const offline = buildOfflineWorkoutFallback({
          existingExtract: targetExtract,
          gym: targetGym,
          customRoutineTitle: keepEditedTitle ? currentTitle : undefined,
          customExerciseTitles: titles,
          skipGymAdaptationSlots: skipSlots
        });
        setExtract(offline.extract);
        setPlan(offline.plan);
        if (!keepEditedTitle) {
          setWorkoutTitle(cleanArrows(offline.plan.hevyPostRoutinePayload.routine.title));
        }
      };
      if (!isOnline) {
        applyOfflineRecompile();
        return;
      }
      try {
        const res = await fetch("/api/routines/compile", {
          method: "POST",
          headers: buildHeaders(true),
          body: JSON.stringify({
            extract: targetExtract,
            gymProfile: targetGym,
            slotResolutionOverrides: overrides,
            skipGymAdaptationSlots: skipSlots,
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
        } else {
          applyOfflineRecompile();
        }
      } catch {
        applyOfflineRecompile();
      }
    },
    [buildHeaders, isOnline, skipAdaptSlots, titleTouched, workoutTitle]
  );

  // Inline Workout Preview Mutators (Sets, Reps/Duration, Weight, Remove, Add)
  const handleMutateMovement = async (
    slotIdx: number,
    mutator: (m: ExtractedMovement) => ExtractedMovement
  ) => {
    if (!extract) return;
    setSavedReceipt(null);
    const nextMovements = extract.movements.map((m, idx) =>
      idx === slotIdx ? mutator(m) : m
    );
    const nextExtract: VideoWorkoutExtract = { ...extract, movements: nextMovements };
    await recompileForGym(nextExtract, activeGym, slotOverrides, customExTitles);
  };

  const handleRemoveSlot = async (slotIdx: number) => {
    if (!extract || extract.movements.length <= 1) return;
    setSavedReceipt(null);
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
    const nextSkip = skipAdaptSlots
      .filter((k) => k !== slotIdx)
      .map((k) => (k > slotIdx ? k - 1 : k));
    setSlotOverrides(nextOverrides);
    setSkipAdaptSlots(nextSkip);
    setCustomExTitles(nextTitles);
    setExpandedSlotIdx(null);
    setSwapOpenSlotIdx(null);
    setEditingSlotIdx(null);
    const nextExtract: VideoWorkoutExtract = { ...extract, movements: nextMovements };
    await recompileForGym(nextExtract, activeGym, nextOverrides, nextTitles, nextSkip);
  };

  const handleMoveSlot = async (slotIdx: number, direction: -1 | 1) => {
    if (!extract) return;
    const targetIdx = slotIdx + direction;
    if (targetIdx < 0 || targetIdx >= extract.movements.length) return;
    setSavedReceipt(null);
    const nextMovements = [...extract.movements];
    const a = nextMovements[slotIdx]!;
    const b = nextMovements[targetIdx]!;
    nextMovements[slotIdx] = { ...b, orderIndex: slotIdx };
    nextMovements[targetIdx] = { ...a, orderIndex: targetIdx };
    const nextOverrides = swapSlotIndexRecord(slotOverrides, slotIdx, targetIdx);
    const nextTitles = swapSlotIndexRecord(customExTitles, slotIdx, targetIdx);
    const nextSkip = swapSlotIndexList(skipAdaptSlots, slotIdx, targetIdx);
    setSlotOverrides(nextOverrides);
    setCustomExTitles(nextTitles);
    setSkipAdaptSlots(nextSkip);
    setExpandedSlotIdx(targetIdx);
    setSwapOpenSlotIdx(null);
    setEditingSlotIdx(null);
    const nextExtract: VideoWorkoutExtract = { ...extract, movements: nextMovements };
    await recompileForGym(nextExtract, activeGym, nextOverrides, nextTitles, nextSkip);
  };

  const handleSelectAlternative = async (
    slotIdx: number,
    alt: RecommendedExerciseAlternative
  ) => {
    if (!extract) return;
    setSavedReceipt(null);
    const nextMovements = extract.movements.map((m, idx) => {
      if (idx !== slotIdx) return m;
      const isDur = alt.exerciseType === "duration";
      return {
        ...m,
        rawName: alt.title,
        canonicalAliases: [alt.title.toLowerCase()],
        requiredEquipmentCategory: alt.equipmentCategory,
        specificHardwareTag: alt.specificHardwareTag,
        exerciseType: alt.exerciseType,
        isChainedComplex: Boolean(alt.isChainedComplex),
        durationSeconds: isDur ? (m.durationSeconds ?? 60) : null,
        repRange: isDur ? null : (m.repRange ?? { start: 8, end: 12 }),
        prescribedLoad: scalePrescribedLoadForAlternative({
          previousLoad: m.prescribedLoad,
          previousEquipmentCategory: m.requiredEquipmentCategory,
          nextAlternative: alt,
          gym: activeGym
        })
      };
    });
    const nextOverrides = { ...slotOverrides };
    delete nextOverrides[slotIdx];
    const nextTitles = { ...customExTitles };
    delete nextTitles[slotIdx];
    const nextSkip = skipAdaptSlots.filter((i) => i !== slotIdx);
    setSlotOverrides(nextOverrides);
    setCustomExTitles(nextTitles);
    setSkipAdaptSlots(nextSkip);
    setSwapOpenSlotIdx(null);
    const nextExtract: VideoWorkoutExtract = { ...extract, movements: nextMovements };
    await recompileForGym(nextExtract, activeGym, nextOverrides, nextTitles, nextSkip);
  };

  const handleAppendMovementLine = async () => {
    if (!extract || !addMoveInput.trim()) return;
    setSavedReceipt(null);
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
    if (keyMode === "off" && !textInput.trim()) {
      setToast({
        kind: "error",
        text: "Video file analysis needs AI access — enable Shared (free) or add your key in Settings (⚙).",
        openSettings: true
      });
      return;
    }
    const reqEntry = startStagedRequest("video", 95_000);
    try {
      const form = new FormData();
      form.append("file", pickedVideoFile);
      form.append("gymProfile", JSON.stringify(activeGym));
      if (textInput.trim()) form.append("captionHint", textInput.trim());
      if (socialRescue) form.append("sourcePlatform", socialRescue.platform);

      const res = await fetch("/api/video/extract", {
        method: "POST",
        headers: buildHeaders(false),
        signal: reqEntry.controller.signal,
        body: form
      });
      const data = (await res.json()) as {
        extract?: VideoWorkoutExtract;
        plan?: CompiledRoutinePlan;
        aiSource?: AiSource;
        reasonCode?: string;
        error?: string;
      };
      if (!res.ok || !data.extract || !data.plan) {
        showMappedErrorToast({
          status: res.status,
          reasonCode: data.reasonCode,
          rawMessage: data.error ?? "Could not extract video.",
          retryFn: res.status >= 500 ? () => void handleExtractVideoFile() : null,
          allowPasteTextFallback: true
        });
        return;
      }
      applyWorkout(data.extract, data.plan, data.aiSource ?? null);
      setPickedVideoFile(null);
      setToast(null);
    } catch {
      if (reqEntry.abortReason === "user") return;
      showMappedErrorToast({
        status: reqEntry.abortReason === "timeout" ? 408 : 503,
        rawMessage:
          reqEntry.abortReason === "timeout"
            ? "Video analysis timed out — try a shorter clip or paste the caption."
            : "Video upload interrupted.",
        retryFn: () => void handleExtractVideoFile(),
        allowPasteTextFallback: true
      });
    } finally {
      if (activeRequestRef.current === reqEntry) clearActiveRequestTimers();
    }
  };

  const handleImportText = async () => {
    if (!textInput.trim()) return;
    const reqEntry = startStagedRequest("plan", 30_000);
    try {
      const res = await fetch("/api/video/extract", {
        method: "POST",
        headers: buildHeaders(true),
        signal: reqEntry.controller.signal,
        body: JSON.stringify({
          textPrompt: textInput.trim(),
          gymProfile: activeGym,
          useShortNames: true
        })
      });
      const data = (await res.json()) as {
        extract?: VideoWorkoutExtract;
        plan?: CompiledRoutinePlan;
        aiSource?: AiSource;
        error?: string;
      };
      if (!res.ok || !data.extract || !data.plan) {
        showMappedErrorToast({
          status: res.status,
          rawMessage: data.error ?? "Could not parse exercises."
        });
        return;
      }
      applyWorkout(data.extract, data.plan, data.aiSource ?? "parsed_text");
      setShowTextBox(false);
      setToast(null);
    } catch {
      if (reqEntry.abortReason === "user") return;
      showMappedErrorToast({
        status: 503,
        rawMessage: "Connection error parsing text.",
        retryFn: () => void handleImportText()
      });
    } finally {
      if (activeRequestRef.current === reqEntry) clearActiveRequestTimers();
    }
  };

  const handleGenerateWorkout = async () => {
    if (!isOnline) {
      const offline = buildOfflineWorkoutFallback({
        focus,
        durationMinutes: duration,
        gym: activeGym
      });
      applyWorkout(offline.extract, offline.plan, offline.aiSource);
      setToast(null);
      return;
    }
    const reqEntry = startStagedRequest("plan", 30_000);
    try {
      const res = await fetch("/api/routines/plan", {
        method: "POST",
        headers: buildHeaders(true),
        signal: reqEntry.controller.signal,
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
        aiSource?: AiSource;
        error?: string;
      };
      if (!res.ok || !data.extract || !data.plan) {
        const offline = buildOfflineWorkoutFallback({
          focus,
          durationMinutes: duration,
          gym: activeGym
        });
        applyWorkout(offline.extract, offline.plan, offline.aiSource);
        setToast(null);
        return;
      }
      applyWorkout(data.extract, data.plan, data.aiSource ?? "parsed_text");
      setToast(null);
    } catch {
      if (reqEntry.abortReason === "user") return;
      const offline = buildOfflineWorkoutFallback({
        focus,
        durationMinutes: duration,
        gym: activeGym
      });
      applyWorkout(offline.extract, offline.plan, offline.aiSource);
      setToast(null);
    } finally {
      if (activeRequestRef.current === reqEntry) clearActiveRequestTimers();
    }
  };

  const handleSaveToHevy = async () => {
    if (!extract || !plan) return;
    if ((syncMode === "append" || syncMode === "replace") && !targetRoutineId) {
      setToast({ kind: "error", text: "Choose a target routine." });
      return;
    }
    setShowSaveModal(false);
    const pendingCustoms = plan.newCustomMintCount;
    setToast({
      kind: "loading",
      text:
        pendingCustoms > 0
          ? `Creating ${pendingCustoms} exercise${pendingCustoms === 1 ? "" : "s"} · Saving routine...`
          : "Saving routine to Hevy..."
    });
    try {
      const title = workoutTitle.trim() || plan.hevyPostRoutinePayload.routine.title;
      const res = await fetch("/api/hevy/routines/sync", {
        method: "POST",
        headers: buildHeaders(true),
        body: JSON.stringify({
          extract,
          gymProfile: activeGym,
          slotResolutionOverrides: slotOverrides,
          skipGymAdaptationSlots: skipAdaptSlots,
          syncMode,
          targetRoutineId: syncMode === "create" ? null : targetRoutineId,
          useShortNames: true,
          customRoutineTitle: title,
          customExerciseTitles: customExTitles,
          requireLiveAuth: Boolean(sessionState?.connected),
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
        routineId?: string;
        routineTitle?: string;
        reasonCode?: string;
        existingRoutines?: ExistingHevyRoutineSummary[];
        backupSnapshot?: StoredSnapshotItem;
        message?: string;
        error?: string;
      };
      if (res.status === 401 || data.reasonCode === "HEVY_AUTH_EXPIRED") {
        persistDraft({
          extract,
          plan,
          aiSource,
          workoutTitle: title,
          titleTouched,
          slotOverrides,
          skipAdaptSlots,
          customExTitles,
          updatedAtMs: Date.now(),
          savedAtIso: null
        });
        showMappedErrorToast({
          status: 401,
          reasonCode: "HEVY_AUTH_EXPIRED",
          rawMessage: data.error
        });
        return;
      }
      if (
        (res.status === 409 || res.status === 403) &&
        (data.reasonCode === "ROUTINE_LIMIT_EXCEEDED" ||
          data.reasonCode === "HEVY_ROUTINE_LIMIT_REACHED")
      ) {
        const list = data.existingRoutines ?? sessionState?.existingHevyRoutines ?? [];
        const firstEditable = list.find((r) => !isProtectedRoutine(r));
        setShowReplaceOption(true);
        setSyncMode("append");
        setTargetRoutineId(firstEditable?.id ?? list[0]?.id ?? null);
        setShowSaveModal(true);
        setToast({
          kind: "error",
          text: "Hevy Free limit (4 routines) reached — add to an existing routine or replace one."
        });
        return;
      }
      if (!res.ok) {
        showMappedErrorToast({
          status: res.status,
          reasonCode: data.reasonCode,
          rawMessage: data.error ?? "Failed to save routine.",
          retryFn: () => void handleSaveToHevy()
        });
        return;
      }
      const savedAtIso = new Date().toISOString();
      setSavedReceipt({
        savedAtIso,
        routineId: data.routineId ?? "saved",
        routineTitle: data.routineTitle ?? title,
        syncMode
      });
      setPinnedTargetRoutineId(null);
      persistDraft(null);
      await refreshSession();
      setToast({
        kind: "success",
        text: data.message ?? `Saved "${title}" to Hevy`,
        undoSnapshot: data.backupSnapshot,
        openHevy: true
      });
    } catch {
      showMappedErrorToast({
        status: 503,
        rawMessage: "Connection error saving to Hevy.",
        retryFn: () => void handleSaveToHevy()
      });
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
      const data = (await res.json()) as {
        summary?: string;
        reasonCode?: string;
        error?: string;
      };
      if (!res.ok) {
        showMappedErrorToast({
          status: res.status,
          reasonCode: data.reasonCode,
          rawMessage: data.error ?? "Restore failed.",
          retryFn: () => void handleUndo(snap)
        });
        return;
      }
      setSavedReceipt(null);
      await refreshSession();
      setToast({ kind: "success", text: cleanArrows(data.summary ?? "Restored previous routine.") });
    } catch {
      showMappedErrorToast({
        status: 503,
        rawMessage: "Connection error restoring backup.",
        retryFn: () => void handleUndo(snap)
      });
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
        reasonCode?: string;
        message?: string;
        error?: string;
      };
      if (!res.ok) {
        showMappedErrorToast({
          status: res.status,
          reasonCode: data.reasonCode,
          rawMessage: data.error ?? "Rename failed.",
          retryFn: () => void handleRenameRoutine(routineId)
        });
        return;
      }
      await refreshSession();
      setToast({
        kind: "success",
        text: data.message ?? `Renamed to "${clean}"`,
        undoSnapshot: data.backupSnapshot
      });
    } catch {
      showMappedErrorToast({
        status: 503,
        rawMessage: "Connection error renaming routine.",
        retryFn: () => void handleRenameRoutine(routineId)
      });
    }
  };

  const handleCreateFolder = async () => {
    const clean = createFolderDraft.trim();
    if (!clean) return;
    setToast({ kind: "loading", text: "Creating folder..." });
    try {
      const res = await fetch("/api/hevy/folders", {
        method: "POST",
        headers: buildHeaders(true),
        body: JSON.stringify({ title: clean })
      });
      const data = (await res.json()) as {
        folderId?: number;
        reasonCode?: string;
        message?: string;
        error?: string;
      };
      if (!res.ok) {
        showMappedErrorToast({
          status: res.status,
          reasonCode: data.reasonCode,
          rawMessage: data.error ?? "Could not create folder."
        });
        return;
      }
      setCreateFolderDraft("");
      setShowCreateFolderBar(false);
      await refreshSession();
      if (typeof data.folderId === "number") {
        setSelectedFolderFilter(data.folderId);
      }
      setToast({ kind: "success", text: data.message ?? `Created folder "${clean}"` });
    } catch {
      showMappedErrorToast({
        status: 503,
        rawMessage: "Connection error creating folder.",
        retryFn: () => void handleCreateFolder()
      });
    }
  };

  const handleRemoveRoutineExercise = async (routineId: string, exerciseIdx: number) => {
    setToast({ kind: "loading", text: "Updating routine..." });
    try {
      const res = await fetch("/api/hevy/routines/edit", {
        method: "POST",
        headers: buildHeaders(true),
        body: JSON.stringify({ routineId, removeExerciseIndex: exerciseIdx })
      });
      const data = (await res.json()) as {
        backupSnapshot?: StoredSnapshotItem;
        reasonCode?: string;
        message?: string;
        error?: string;
      };
      if (!res.ok) {
        showMappedErrorToast({
          status: res.status,
          reasonCode: data.reasonCode,
          rawMessage: data.error ?? "Could not update routine."
        });
        return;
      }
      await refreshSession();
      setToast({
        kind: "success",
        text: data.message ?? "Updated routine in Hevy",
        undoSnapshot: data.backupSnapshot
      });
    } catch {
      showMappedErrorToast({
        status: 503,
        rawMessage: "Connection error updating routine.",
        retryFn: () => void handleRemoveRoutineExercise(routineId, exerciseIdx)
      });
    }
  };

  const handleReorderRoutineExercise = async (
    routineId: string,
    fromIdx: number,
    toIdx: number
  ) => {
    setToast({ kind: "loading", text: "Reordering routine..." });
    try {
      const res = await fetch("/api/hevy/routines/edit", {
        method: "POST",
        headers: buildHeaders(true),
        body: JSON.stringify({ routineId, moveFromIndex: fromIdx, moveToIndex: toIdx })
      });
      const data = (await res.json()) as {
        backupSnapshot?: StoredSnapshotItem;
        reasonCode?: string;
        message?: string;
        error?: string;
      };
      if (!res.ok) {
        showMappedErrorToast({
          status: res.status,
          reasonCode: data.reasonCode,
          rawMessage: data.error ?? "Could not reorder routine."
        });
        return;
      }
      await refreshSession();
      setToast({
        kind: "success",
        text: data.message ?? "Reordered routine in Hevy",
        undoSnapshot: data.backupSnapshot
      });
    } catch {
      showMappedErrorToast({
        status: 503,
        rawMessage: "Connection error reordering routine.",
        retryFn: () => void handleReorderRoutineExercise(routineId, fromIdx, toIdx)
      });
    }
  };

  const handleAdaptExistingRoutine = async (routineId: string) => {
    setToast({ kind: "loading", text: `Adapting routine for ${activeGym.name}...` });
    try {
      const res = await fetch("/api/hevy/routines/adapt", {
        method: "POST",
        headers: buildHeaders(true),
        body: JSON.stringify({ routineId, gymProfile: activeGym })
      });
      const data = (await res.json()) as {
        extract?: VideoWorkoutExtract;
        plan?: CompiledRoutinePlan;
        aiSource?: AiSource;
        reasonCode?: string;
        error?: string;
      };
      if (!res.ok || !data.extract || !data.plan) {
        showMappedErrorToast({
          status: res.status,
          reasonCode: data.reasonCode,
          rawMessage: data.error ?? "Could not adapt routine."
        });
        return;
      }
      setActiveTab("import");
      applyWorkout(data.extract, data.plan, data.aiSource ?? "parsed_text");
      setToast({
        kind: "success",
        text: `Adapted for ${activeGym.name} — review swaps & Save to Hevy.`
      });
    } catch {
      showMappedErrorToast({
        status: 503,
        rawMessage: "Connection error adapting routine.",
        retryFn: () => void handleAdaptExistingRoutine(routineId)
      });
    }
  };

  // Gym Helpers (Deduplicated by Name)
  const saveGymUpdate = async (updated: GymProfile, markConfirmed = true) => {
    const confirmedIso = markConfirmed ? gymConfirmedAt ?? new Date().toISOString() : gymConfirmedAt;
    if (markConfirmed && !gymConfirmedAt) {
      setGymConfirmedAt(confirmedIso);
    }
    setSavedReceipt(null);
    const next = gyms.some((g) => g.id === updated.id)
      ? gyms.map((g) => (g.id === updated.id ? updated : g))
      : [...gyms, updated];
    setGyms(next);
    setActiveGymId(updated.id);
    persistGymsLocally(next, updated.id, { confirmedAt: confirmedIso });
    await recompileForGym(extract, updated, slotOverrides, customExTitles);
    fetch("/api/gyms/scan", {
      method: "POST",
      headers: buildHeaders(true),
      body: JSON.stringify({ saveCustomGym: updated })
    }).catch(() => undefined);
  };

  const handleApplyQuickPreset = async (opt: QuickGymPresetOption) => {
    const existing = gyms.find((g) => g.name.trim().toLowerCase() === opt.gymName.toLowerCase());
    if (existing) {
      const converted = convertGymUnitSystem(existing, activeGym.unitSystem);
      await saveGymUpdate(converted, true);
      return;
    }
    // If the user still only has the initial "My Gym", update it in-place to keep their roster clean
    const reuseDefault = gyms.length === 1 && gyms[0]?.id === "my-gym-default";
    const built = buildPresetGymForUnit(
      opt.id,
      activeGym.unitSystem,
      reuseDefault ? "my-gym-default" : `gym-${opt.id}`
    );
    await saveGymUpdate(built, true);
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

  // Multi-Photo Gym Equipment Scanner (1–6 photos, preview diff before save)
  const handlePickGymPhotos = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const slotsLeft = Math.max(0, 6 - scanPhotos.length);
    if (slotsLeft === 0) {
      setToast({ kind: "error", text: "Up to 6 photos per scan." });
      return;
    }
    const chosen = Array.from(files).slice(0, slotsLeft);
    try {
      const resized = await Promise.all(chosen.map((f) => resizeImageFileToJpeg(f, 768)));
      setScanPhotos((prev) => [...prev, ...resized].slice(0, 6));
    } catch {
      setToast({ kind: "error", text: "Could not read one of the selected images." });
    }
  };

  const handleAnalyzeGymPhotos = async () => {
    if (scanPhotos.length === 0) return;
    if (keyMode === "off") {
      setToast({
        kind: "error",
        text: "Scan needs AI access — enable Shared (free) or add your key in Settings (⚙).",
        openSettings: true
      });
      return;
    }
    const reqEntry = startStagedRequest("scan", 95_000);
    try {
      const res = await fetch("/api/gyms/scan", {
        method: "POST",
        headers: buildHeaders(true),
        signal: reqEntry.controller.signal,
        body: JSON.stringify({
          photos: scanPhotos.map((p) => ({
            base64Data: p.base64Data,
            mimeType: p.mimeType
          })),
          gymName: activeGym.name,
          unitSystem: activeGym.unitSystem,
          previewOnly: true
        })
      });
      const data = (await res.json()) as {
        gym?: GymProfile;
        detectedConfidences?: Record<string, number>;
        foundCount?: number;
        missingLabels?: string[];
        reasonCode?: string;
        error?: string;
      };
      if (!res.ok || !data.gym) {
        showMappedErrorToast({
          status: res.status,
          reasonCode: data.reasonCode,
          rawMessage: data.error ?? "No gym equipment found — try a wider shot.",
          retryFn: res.status >= 500 ? () => void handleAnalyzeGymPhotos() : null
        });
        return;
      }
      setScanPreview({
        draftGym: {
          ...data.gym,
          id: activeGym.id,
          name: activeGym.name
        },
        detectedConfidences: data.detectedConfidences ?? {},
        foundCount: data.foundCount ?? 0,
        missingLabels: data.missingLabels ?? [],
        saveAsNewOpen: false,
        newGymTitle: "Scanned Gym"
      });
      setScanPhotos([]);
      setShowGymScanPanel(false);
      setToast(null);
    } catch {
      if (reqEntry.abortReason === "user") return;
      showMappedErrorToast({
        status: reqEntry.abortReason === "timeout" ? 408 : 503,
        rawMessage:
          reqEntry.abortReason === "timeout"
            ? "Photo scan timed out — try 2–3 clearer photos or toggle stations below."
            : "Connection interrupted while scanning photos.",
        retryFn: () => void handleAnalyzeGymPhotos()
      });
    } finally {
      if (activeRequestRef.current === reqEntry) clearActiveRequestTimers();
    }
  };

  const handleCommitScannedGym = async (asNew: boolean) => {
    if (!scanPreview) return;
    if (asNew) {
      const cleanName = scanPreview.newGymTitle.trim();
      if (!cleanName) return;
      const dup = gyms.some((g) => g.name.trim().toLowerCase() === cleanName.toLowerCase());
      if (dup) {
        setToast({ kind: "error", text: "A gym with that name already exists." });
        return;
      }
      const created: GymProfile = {
        ...scanPreview.draftGym,
        id: `gym-${Date.now().toString(36)}`,
        name: cleanName.slice(0, 48),
        source: "video_scan"
      };
      setScanPreview(null);
      await saveGymUpdate(created);
      setToast({ kind: "success", text: `Saved "${created.name}"` });
    } else {
      const updated: GymProfile = {
        ...scanPreview.draftGym,
        id: activeGym.id,
        name: activeGym.name
      };
      setScanPreview(null);
      await saveGymUpdate(updated);
      setToast({ kind: "success", text: `Updated "${updated.name}"` });
    }
  };

  const isConnected = Boolean(sessionState?.connected);
  const routines = sessionState?.existingHevyRoutines ?? [];
  const folders = sessionState?.existingHevyFolders ?? [];
  const folderMap = useMemo(() => new Map(folders.map((f) => [f.id, f.title])), [folders]);
  const pinnedTargetRoutine = useMemo(
    () =>
      pinnedTargetRoutineId
        ? routines.find((r) => r.id === pinnedTargetRoutineId && !isProtectedRoutine(r)) ?? null
        : null,
    [pinnedTargetRoutineId, routines]
  );
  const filteredRoutines = useMemo(
    () =>
      selectedFolderFilter === "all"
        ? routines
        : routines.filter((r) => r.folderId === selectedFolderFilter),
    [routines, selectedFolderFilter]
  );
  const displayedGym = scanPreview ? scanPreview.draftGym : activeGym;
  const missingItems = useMemo(
    () => EQUIPMENT_GRID_ITEMS.filter((i) => !isEquipmentItemEnabled(displayedGym, i)),
    [displayedGym]
  );
  const missingCount = missingItems.length;
  const activeEnabledStations = useMemo(
    () => EQUIPMENT_GRID_ITEMS.filter((i) => isEquipmentItemEnabled(activeGym, i)).length,
    [activeGym]
  );
  const activeGymChipText = useMemo(
    () => formatGymStationsChip(activeGym.name, activeEnabledStations, 16),
    [activeEnabledStations, activeGym.name]
  );
  const adaptationSummary = useMemo(
    () => (plan ? summarizeGymAdaptations(plan) : null),
    [plan]
  );
  const setupChecklist = useMemo(
    () =>
      resolveSetupChecklist({
        isConnected,
        gymConfirmedAt,
        keyMode,
        hasPersonalKey: Boolean(byokKey.trim()),
        keyCheckStatus: keyCheckState.status,
        serverGeminiConfigured: sessionState?.serverGeminiConfigured,
        freePoolCooldown: sessionState?.freePoolCooldown,
        isStandalonePwa,
        hasReceivedShareIntent: shareIntentSeen
      }),
    [
      byokKey,
      gymConfirmedAt,
      isConnected,
      isStandalonePwa,
      keyCheckState.status,
      keyMode,
      sessionState?.freePoolCooldown,
      sessionState?.serverGeminiConfigured,
      shareIntentSeen
    ]
  );
  const savePreflight = useMemo(() => {
    if (!plan) return null;
    const totalSets = plan.hevyPostRoutinePayload.routine.exercises.reduce(
      (sum, ex) => sum + ex.sets.length,
      0
    );
    const chosenTarget = routines.find((r) => r.id === targetRoutineId) ?? null;
    return buildSavePreflightSummary({
      title: workoutTitle.trim() || plan.hevyPostRoutinePayload.routine.title,
      moveCount: plan.slots.length,
      setCount: totalSets,
      newCustomCount: plan.newCustomMintCount,
      existingCustomCount: plan.existingCustomCount,
      syncMode,
      existingRoutineCount: routines.length,
      targetRoutine: chosenTarget
        ? {
            title: chosenTarget.title,
            exerciseCount: chosenTarget.exerciseCount,
            totalSets: chosenTarget.totalSets
          }
        : null,
      alreadySaved: Boolean(savedReceipt)
    });
  }, [plan, routines, savedReceipt, syncMode, targetRoutineId, workoutTitle]);
  const dbCapChoices = displayedGym.unitSystem === "kg" ? DB_CAPS_KG : DB_CAPS_LB;
  const cableStepChoices = displayedGym.unitSystem === "kg" ? CABLE_STEPS_KG : CABLE_STEPS_LB;
  const aiSourceBadge = formatAiSourceLabel(aiSource);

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
            className={`desktop-tab ${activeTab === "import" ? "active" : ""}`}
            onClick={() => setActiveTab("import")}
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <circle cx="12" cy="12" r="9" />
              <path d="M12 8v8M8 12h8" />
            </svg>
            <span>Import</span>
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
              title="Settings & Setup Guide"
              onClick={() => {
                setSettingsTab("prefs");
                setShowSettingsModal(true);
              }}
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

      {/* Offline Status Strip */}
      {!isOnline && (
        <div role="status" className="offline-strip">
          <span>Offline — sample workouts &amp; Build Plan still work locally.</span>
        </div>
      )}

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
            {toast.kind === "loading" && toast.canCancel && (
              <button
                type="button"
                className="pill-chip"
                style={{ height: 30, fontSize: 12 }}
                onClick={cancelActiveRequest}
              >
                Cancel
              </button>
            )}
            {toast.recoveryAction === "reconnect_hevy" && (
              <a
                href="/api/hevy/oauth/start"
                className="pill-chip primary"
                style={{ height: 30, fontSize: 12 }}
              >
                {toast.recoveryLabel ?? "Reconnect Hevy"}
              </a>
            )}
            {toast.recoveryAction === "retry" && lastRetryActionRef.current && (
              <button
                type="button"
                className="pill-chip primary"
                style={{ height: 30, fontSize: 12 }}
                onClick={() => {
                  const fn = lastRetryActionRef.current;
                  if (fn) fn();
                }}
              >
                {toast.recoveryLabel ?? "Retry"}
              </button>
            )}
            {(toast.openSettings || toast.recoveryAction === "open_ai_settings") && (
              <button
                type="button"
                className="pill-chip"
                style={{ height: 30, fontSize: 12 }}
                onClick={() => {
                  setSettingsTab("prefs");
                  if (!byokKey.trim()) setKeyMode("mine");
                  setShowSettingsModal(true);
                }}
              >
                {toast.recoveryLabel ?? "AI access ⚙"}
              </button>
            )}
            {(toast.recoveryAction === "paste_text" || toast.secondaryAction === "paste_text") && (
              <button
                type="button"
                className="pill-chip"
                style={{ height: 30, fontSize: 12 }}
                onClick={() => {
                  setActiveTab("import");
                  setSourceMode("link");
                  setShowTextBox(true);
                  setToast(null);
                  setTimeout(() => textBoxRef.current?.focus(), 40);
                }}
              >
                {toast.secondaryLabel ?? "Paste text"}
              </button>
            )}
            {toast.undoSnapshot && (
              <button
                type="button"
                className="pill-chip"
                style={{ height: 30, fontSize: 12 }}
                onClick={() => void handleUndo(toast.undoSnapshot!)}
              >
                Undo
              </button>
            )}
            {toast.openHevy &&
              (isMobileBrowser ? (
                <a href="hevy://" className="pill-chip primary" style={{ height: 30, fontSize: 12 }}>
                  Open Hevy
                </a>
              ) : (
                <a
                  href="https://hevy.com"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="pill-chip primary"
                  style={{ height: 30, fontSize: 12 }}
                >
                  Open Hevy ↗
                </a>
              ))}
            {toast.kind !== "loading" && (
              <button
                type="button"
                className="circle-btn"
                style={{ width: 28, height: 28, border: 0 }}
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
        {/* TAB 1: IMPORT                                                   */}
        {/* =============================================================== */}
        {activeTab === "import" && (
          <>
            {!tipDismissed && (
              <div className="tip-strip">
                <span>Paste or share a reel → adapt to your gym → Save to Hevy.</span>
                <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
                  <button
                    type="button"
                    className="pill-chip"
                    style={{ height: 26, padding: "0 9px", fontSize: 12 }}
                    onClick={() => {
                      setSettingsTab("guide");
                      setShowSettingsModal(true);
                    }}
                  >
                    Setup guide
                  </button>
                  <button
                    type="button"
                    className="circle-btn"
                    style={{ width: 26, height: 26, border: 0 }}
                    aria-label="Dismiss tip"
                    onClick={dismissTip}
                  >
                    ×
                  </button>
                </div>
              </div>
            )}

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
                  {pinnedTargetRoutine && (
                    <div
                      className="tip-strip"
                      style={{ marginBottom: 8, borderColor: "var(--accent)" }}
                    >
                      <span>
                        Adding exercises to <strong>{pinnedTargetRoutine.title}</strong>
                      </span>
                      <button
                        type="button"
                        className="circle-btn"
                        style={{ width: 24, height: 24, border: 0 }}
                        aria-label="Clear target routine"
                        onClick={() => setPinnedTargetRoutineId(null)}
                      >
                        ×
                      </button>
                    </div>
                  )}

                  <form className="link-bar" onSubmit={(e) => void handleImportUrl(e)} noValidate>
                    <input
                      type="url"
                      className="input-box"
                      placeholder="YouTube, Shorts, IG Reel, or TikTok link"
                      value={urlInput}
                      onChange={(e) => {
                        setUrlInput(e.target.value);
                        if (socialRescue) setSocialRescue(null);
                      }}
                    />
                    <button
                      type="submit"
                      className="compact-btn"
                      disabled={toast?.kind === "loading" || !isOnline}
                      title={!isOnline ? "Reconnect to import online links" : undefined}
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
                      onClick={() => {
                        if (keyMode === "off" && !textInput.trim()) {
                          setToast({
                            kind: "error",
                            text: "Video file import needs AI access — enable Shared (free) or add your key in ⚙.",
                            openSettings: true
                          });
                          return;
                        }
                        videoInputRef.current?.click();
                      }}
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
                      <span>{activeGymChipText}</span>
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

                  {/* Instagram / TikTok 2-Button Rescue Strip */}
                  {socialRescue && (
                    <div className="rescue-strip">
                      <span style={{ fontWeight: 550 }}>
                        {socialRescue.platform === "tiktok" ? "TikTok" : "Instagram"} hides this
                        video from web apps.
                      </span>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                        <button
                          type="button"
                          className="pill-chip primary"
                          style={{ height: 32 }}
                          onClick={() => videoInputRef.current?.click()}
                        >
                          Pick saved video
                        </button>
                        <button
                          type="button"
                          className="pill-chip"
                          style={{ height: 32 }}
                          onClick={() => {
                            setShowTextBox(true);
                            setTimeout(() => textBoxRef.current?.focus(), 40);
                          }}
                        >
                          Paste caption
                        </button>
                      </div>
                    </div>
                  )}

                  {showTextBox && (
                    <div style={{ marginTop: 10, display: "flex", flexDirection: "column", gap: 8 }}>
                      <textarea
                        ref={textBoxRef}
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

                  {/* 3 Pre-Parsed Real Public YouTube Sample Chips */}
                  {!plan && (
                    <div className="sample-strip">
                      <span className="sample-label">Try:</span>
                      {SAMPLE_YOUTUBE_CHIPS.map((chip) => (
                        <button
                          key={chip.id}
                          type="button"
                          className="sample-chip"
                          onClick={() => void handleLoadSampleChip(chip, activeGym)}
                        >
                          <span style={{ color: "var(--accent)", fontSize: 10 }}>▶</span>
                          <span>{chip.label}</span>
                        </button>
                      ))}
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
                      <span>{activeGymChipText}</span>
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

            {/* Compiled Numbered Workout Preview */}
            {plan && extract && (
              <section ref={rackSheetRef} className="card">
                {/* 1-Time Inline Gym Preset Picker on First Import / Sample */}
                {!gymConfirmedAt && !quickPresetDismissed && (
                  <div className="quick-preset-strip">
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                      <span style={{ fontSize: 12.5, fontWeight: 700, color: "var(--text-primary)" }}>
                        Where do you train? Pick once to adapt equipment:
                      </span>
                      <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
                        {(["lb", "kg"] as const).map((u) => (
                          <button
                            key={u}
                            type="button"
                            className={`pill-chip ${activeGym.unitSystem === u ? "active" : ""}`}
                            style={{ height: 26, padding: "0 8px", fontSize: 11.5 }}
                            onClick={() =>
                              void saveGymUpdate(convertGymUnitSystem(activeGym, u), false)
                            }
                          >
                            {u}
                          </button>
                        ))}
                        <button
                          type="button"
                          className="circle-btn"
                          style={{ width: 26, height: 26, border: 0 }}
                          aria-label="Dismiss gym presets"
                          onClick={() => setQuickPresetDismissed(true)}
                        >
                          ×
                        </button>
                      </div>
                    </div>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                      {QUICK_GYM_PRESET_OPTIONS.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          className={`pill-chip ${
                            activeGym.name.toLowerCase() === opt.gymName.toLowerCase()
                              ? "active"
                              : ""
                          }`}
                          style={{ height: 34 }}
                          onClick={() => void handleApplyQuickPreset(opt)}
                        >
                          <span>{opt.chipLabel}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {savedReceipt && (
                  <div className="saved-state-banner">
                    <span>✓ Saved to Hevy · &ldquo;{savedReceipt.routineTitle}&rdquo;</span>
                  </div>
                )}

                <div className="workout-title-row">
                  <input
                    type="text"
                    aria-label="Workout Title"
                    className="workout-title-input"
                    value={workoutTitle}
                    onChange={(e) => {
                      setTitleTouched(true);
                      setSavedReceipt(null);
                      setWorkoutTitle(e.target.value);
                    }}
                  />

                  <select
                    aria-label="Active gym for Workout preview"
                    className="gym-select-pill"
                    value={activeGym.id}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      if (nextId === "__edit_gym__") {
                        setActiveTab("gym");
                        return;
                      }
                      const chosen = gyms.find((g) => g.id === nextId);
                      if (chosen) {
                        setSavedReceipt(null);
                        const confirmedIso = gymConfirmedAt ?? new Date().toISOString();
                        setGymConfirmedAt(confirmedIso);
                        setActiveGymId(chosen.id);
                        persistGymsLocally(gyms, chosen.id, { confirmedAt: confirmedIso });
                        void recompileForGym(extract, chosen, slotOverrides, customExTitles);
                      }
                    }}
                  >
                    {gyms.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name}
                      </option>
                    ))}
                    <option value="__edit_gym__">+ Manage gyms…</option>
                  </select>

                  {extractYoutubeVideoId(extract.sourceUrl) && (
                    <button
                      type="button"
                      className="pill-chip"
                      style={{ height: 32, padding: "0 10px" }}
                      title="Copy shareable workout preview link"
                      onClick={() => {
                        const vid = extractYoutubeVideoId(extract.sourceUrl);
                        if (!vid) return;
                        const shareLink = `${window.location.origin}/?v=${vid}`;
                        navigator.clipboard
                          ?.writeText(shareLink)
                          .then(() =>
                            setToast({
                              kind: "success",
                              text: "Copied shareable workout preview link"
                            })
                          )
                          .catch(() =>
                            setToast({ kind: "success", text: shareLink })
                          );
                      }}
                    >
                      Share
                    </button>
                  )}

                  <button
                    type="button"
                    className="circle-btn"
                    aria-label="Clear workout"
                    title="Clear"
                    onClick={() => {
                      setPlan(null);
                      setExtract(null);
                      setAiSource(null);
                      setSavedReceipt(null);
                      setShowAdaptationDetails(false);
                      persistDraft(null);
                    }}
                  >
                    ×
                  </button>
                </div>

                <div className="count-subtitle">
                  Workout preview · {plan.slots.length}{" "}
                  {plan.slots.length === 1 ? "move" : "moves"}
                  {aiSourceBadge ? ` · ${aiSourceBadge}` : ""}
                </div>

                {adaptationSummary && adaptationSummary.changeCount > 0 && (
                  <>
                    <button
                      type="button"
                      className="adaptation-summary-bar"
                      onClick={() => setShowAdaptationDetails((v) => !v)}
                    >
                      <span>⇄ {adaptationSummary.headline}</span>
                      <span>{showAdaptationDetails ? "▴" : "▾"}</span>
                    </button>
                    {showAdaptationDetails && (
                      <div className="adaptation-details-list">
                        {adaptationSummary.changes.map((c) => (
                          <div key={c.slotIndex}>
                            <strong>{c.slotNumber}</strong> · {c.fromName} →{" "}
                            <strong style={{ color: "var(--text-primary)" }}>{c.toName}</strong>
                          </div>
                        ))}
                      </div>
                    )}
                  </>
                )}

                <div className="exercise-rows">
                  {plan.slots.map((slot) => {
                    const ex = plan.hevyPostRoutinePayload.routine.exercises[slot.slotIndex];
                    const mov = extract.movements[slot.slotIndex];
                    const sets = ex?.sets.filter((s) => s.type !== "warmup") ?? [];
                    const first = sets[0];
                    const volLabel = formatSetVolumeLabel(sets.length, first);
                    const wt = formatWeight(first?.weight_kg, activeGym.unitSystem);
                    const expanded = expandedSlotIdx === slot.slotIndex;
                    const stepUnit =
                      slot.hardwareStepInGymUnit || (activeGym.unitSystem === "kg" ? 2.5 : 5);
                    const supersetLabel = formatSupersetLabel(slot.supersetGroup);
                    const usedCustomSlots = Math.min(
                      HEVY_FREE_TIER_CUSTOM_EXERCISE_LIMIT,
                      plan.existingCustomCount + plan.newCustomMintCount
                    );

                    return (
                      <div
                        key={slot.slotIndex}
                        className={`exercise-row ${supersetLabel ? "superset-row" : ""}`}
                      >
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
                              {slot.formattedTimestamp && (
                                <span className="mini-badge">🎥 {slot.formattedTimestamp}</span>
                              )}
                              {supersetLabel && (
                                <span className="superset-tag">{supersetLabel}</span>
                              )}
                              {slot.gymSwapApplied && (
                                <span className="mini-badge adapted">⇄ Adapted</span>
                              )}
                              {slot.resolution === "CUSTOM_MINT" && (
                                <span className="mini-badge custom">✦ New</span>
                              )}
                              {slot.reusesExistingCustom && (
                                <span className="mini-badge custom">✓ Custom</span>
                              )}
                              {slot.lowConfidenceReview && (
                                <span
                                  className="mini-badge low-conf"
                                  title="Estimated sets or equipment — tap to review"
                                >
                                  ?
                                </span>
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
                            {/* Custom Exercise Preview Card */}
                            {(slot.resolution === "CUSTOM_MINT" ||
                              slot.reusesExistingCustom ||
                              (slot.resolution === "NATIVE_FALLBACK" && slot.customDraft)) && (
                              <div className="custom-ex-card">
                                <div
                                  style={{
                                    fontSize: 11.5,
                                    fontWeight: 700,
                                    color:
                                      slot.resolution === "NATIVE_FALLBACK"
                                        ? "var(--warn)"
                                        : "var(--accent-text)"
                                  }}
                                >
                                  {slot.resolution === "CUSTOM_MINT"
                                    ? "✦ New Hevy exercise"
                                    : slot.reusesExistingCustom
                                      ? "✓ Reuses your Hevy exercise"
                                      : `⇄ Closest Hevy exercise: ${slot.finalDisplayName}`}
                                </div>
                                <div style={{ fontSize: 13.5, fontWeight: 700, color: "var(--text-primary)" }}>
                                  {cleanArrows(
                                    slot.customDraft?.exercise.title ?? slot.finalDisplayName
                                  )}
                                </div>
                                <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                                  {[
                                    formatMuscleToken(
                                      slot.customDraft?.exercise.equipment_category ??
                                        mov.requiredEquipmentCategory
                                    ),
                                    formatMuscleToken(
                                      slot.customDraft?.exercise.muscle_group ?? mov.primaryMuscle
                                    ),
                                    ...(
                                      slot.customDraft?.exercise.other_muscles ??
                                      mov.secondaryMuscles
                                    )
                                      .slice(0, 3)
                                      .map(formatMuscleToken)
                                  ].join(" · ")}
                                </div>
                                {slot.isChainedComplex &&
                                  slot.complexPhases &&
                                  slot.complexPhases.length > 0 && (
                                    <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                                      Phases:{" "}
                                      {slot.complexPhases
                                        .map((p) =>
                                          p.isStrengthBottleneck
                                            ? `${p.phaseName} (pace)`
                                            : p.phaseName
                                        )
                                        .join(" → ")}
                                    </div>
                                  )}
                                <div style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
                                  Custom slots: {usedCustomSlots} of{" "}
                                  {HEVY_FREE_TIER_CUSTOM_EXERCISE_LIMIT} used
                                </div>
                              </div>
                            )}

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
                                    setSavedReceipt(null);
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
                                <button
                                  type="button"
                                  className={`pill-chip ${swapOpenSlotIdx === slot.slotIndex ? "active" : ""}`}
                                  onClick={() =>
                                    setSwapOpenSlotIdx(
                                      swapOpenSlotIdx === slot.slotIndex ? null : slot.slotIndex
                                    )
                                  }
                                >
                                  {swapOpenSlotIdx === slot.slotIndex ? "Hide swaps" : "⇄ Swap"}
                                </button>
                                {(slot.gymSwapApplied || skipAdaptSlots.includes(slot.slotIndex)) && (
                                  <button
                                    type="button"
                                    className="pill-chip"
                                    onClick={() => {
                                      const isSkipped = skipAdaptSlots.includes(slot.slotIndex);
                                      const nextSkip = isSkipped
                                        ? skipAdaptSlots.filter((i) => i !== slot.slotIndex)
                                        : [...skipAdaptSlots, slot.slotIndex];
                                      setSavedReceipt(null);
                                      setSkipAdaptSlots(nextSkip);
                                      void recompileForGym(
                                        extract,
                                        activeGym,
                                        slotOverrides,
                                        customExTitles,
                                        nextSkip
                                      );
                                    }}
                                  >
                                    {skipAdaptSlots.includes(slot.slotIndex)
                                      ? "Adapt to gym"
                                      : "Keep original"}
                                  </button>
                                )}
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
                                      setSavedReceipt(null);
                                      setSlotOverrides(next);
                                      void recompileForGym(extract, activeGym, next, customExTitles);
                                    }}
                                  >
                                    Use native ({slot.fallbackNativeTemplate.title})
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
                                      setSavedReceipt(null);
                                      setSlotOverrides(next);
                                      void recompileForGym(extract, activeGym, next, customExTitles);
                                    }}
                                  >
                                    Use custom
                                  </button>
                                )}
                                {plan.slots.length > 1 && (
                                  <>
                                    {slot.slotIndex > 0 && (
                                      <button
                                        type="button"
                                        className="pill-chip"
                                        aria-label="Move exercise up"
                                        onClick={() => void handleMoveSlot(slot.slotIndex, -1)}
                                      >
                                        ↑ Up
                                      </button>
                                    )}
                                    {slot.slotIndex < plan.slots.length - 1 && (
                                      <button
                                        type="button"
                                        className="pill-chip"
                                        aria-label="Move exercise down"
                                        onClick={() => void handleMoveSlot(slot.slotIndex, 1)}
                                      >
                                        ↓ Down
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      className="pill-chip danger"
                                      onClick={() => void handleRemoveSlot(slot.slotIndex)}
                                    >
                                      Remove
                                    </button>
                                  </>
                                )}
                              </div>
                            )}

                            {swapOpenSlotIdx === slot.slotIndex && (() => {
                              const alts = recommendGymExerciseAlternatives({
                                movement: mov,
                                currentDisplayName: slot.finalDisplayName,
                                gym: activeGym,
                                limit: 4
                              });
                              const disableOpt = resolveMovementHardwareDisableOption({
                                movement: mov,
                                currentDisplayName: slot.finalDisplayName,
                                wasAdapted: Boolean(slot.gymSwapApplied),
                                gym: activeGym
                              });
                              return (
                                <div className="custom-ex-card" style={{ marginTop: 4 }}>
                                  <div style={{ fontSize: 11.5, fontWeight: 700, color: "var(--text-muted)" }}>
                                    Alternatives for {activeGym.name} ($0 · instant)
                                  </div>
                                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                                    {alts.map((alt) => (
                                      <button
                                        key={alt.title}
                                        type="button"
                                        className="pill-chip"
                                        style={{ height: 32 }}
                                        onClick={() =>
                                          void handleSelectAlternative(slot.slotIndex, alt)
                                        }
                                      >
                                        <span>{alt.title}</span>
                                      </button>
                                    ))}
                                    {disableOpt && (
                                      <button
                                        type="button"
                                        className="pill-chip"
                                        style={{
                                          height: 32,
                                          borderColor: "var(--warn)",
                                          color: "var(--warn)"
                                        }}
                                        onClick={() => {
                                          setSwapOpenSlotIdx(null);
                                          void saveGymUpdate(
                                            applyDisableHardwareToGym(
                                              activeGym,
                                              disableOpt.hardwareKey
                                            ),
                                            true
                                          );
                                        }}
                                      >
                                        ✕ {disableOpt.buttonLabel}
                                      </button>
                                    )}
                                  </div>
                                </div>
                              );
                            })()}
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
                  {savedReceipt ? (
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                      <button
                        type="button"
                        className="primary-pill-btn"
                        style={{ flex: 1, minWidth: 170 }}
                        onClick={() => {
                          setPlan(null);
                          setExtract(null);
                          setAiSource(null);
                          setSavedReceipt(null);
                          setUrlInput("");
                          setShowAdaptationDetails(false);
                          persistDraft(null);
                        }}
                      >
                        Start new import
                      </button>
                      <button
                        type="button"
                        className="pill-chip"
                        style={{ minHeight: 46, padding: "0 14px" }}
                        onClick={() => {
                          setSyncMode("create");
                          setShowReplaceOption(false);
                          setTargetRoutineId(null);
                          setShowSaveModal(true);
                        }}
                      >
                        Save again as copy…
                      </button>
                    </div>
                  ) : isConnected ? (
                    <button
                      type="button"
                      className="primary-pill-btn"
                      disabled={!isOnline}
                      onClick={() => {
                        if (pinnedTargetRoutine) {
                          setSyncMode("append");
                          setShowReplaceOption(false);
                          setTargetRoutineId(pinnedTargetRoutine.id);
                        } else {
                          setSyncMode("create");
                          setShowReplaceOption(false);
                          setTargetRoutineId(null);
                        }
                        setShowSaveModal(true);
                      }}
                    >
                      {pinnedTargetRoutine
                        ? `Add to "${pinnedTargetRoutine.title}"`
                        : "Save to Hevy"}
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
                <div>Connect Hevy to view, rename, organize folders, or add reels into routines.</div>
                <a href="/api/hevy/oauth/start" className="primary-pill-btn" style={{ maxWidth: 240 }}>
                  Connect Hevy
                </a>
              </div>
            ) : (
              <>
                {/* Folder Filter & Create Folder Bar */}
                <div className="filter-pills" style={{ marginTop: 4, marginBottom: 8 }}>
                  <button
                    type="button"
                    className={`pill-chip ${selectedFolderFilter === "all" ? "active" : ""}`}
                    onClick={() => setSelectedFolderFilter("all")}
                  >
                    All ({routines.length})
                  </button>
                  {folders.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      className={`pill-chip ${selectedFolderFilter === f.id ? "active" : ""}`}
                      onClick={() => setSelectedFolderFilter(f.id)}
                    >
                      {f.title}
                    </button>
                  ))}
                  <button
                    type="button"
                    className={`pill-chip ${showCreateFolderBar ? "active" : ""}`}
                    onClick={() => setShowCreateFolderBar((v) => !v)}
                  >
                    + Folder
                  </button>
                </div>

                {showCreateFolderBar && (
                  <div style={{ display: "flex", gap: 6, marginBottom: 10 }}>
                    <input
                      type="text"
                      className="input-box"
                      style={{ height: 38 }}
                      placeholder="New Hevy folder name (e.g. Main Split, Travel)"
                      value={createFolderDraft}
                      onChange={(e) => setCreateFolderDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          void handleCreateFolder();
                        }
                      }}
                    />
                    <button
                      type="button"
                      className="pill-chip primary"
                      onClick={() => void handleCreateFolder()}
                    >
                      Create
                    </button>
                    <button
                      type="button"
                      className="circle-btn"
                      onClick={() => {
                        setShowCreateFolderBar(false);
                        setCreateFolderDraft("");
                      }}
                    >
                      ×
                    </button>
                  </div>
                )}

                {filteredRoutines.length === 0 ? (
                  <div className="quiet-empty">
                    <div>
                      {routines.length === 0
                        ? "No routines in Hevy yet."
                        : "No routines in this folder yet."}
                    </div>
                    <button
                      type="button"
                      className="pill-chip primary"
                      onClick={() => setActiveTab("import")}
                    >
                      Import a workout
                    </button>
                  </div>
                ) : (
                  <div className="exercise-rows">
                    {filteredRoutines.map((r) => {
                      const locked = isProtectedRoutine(r);
                      const folder = r.folderId ? folderMap.get(r.folderId) : null;
                      const expanded = expandedRoutineId === r.id;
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
                            <>
                              <div
                                className="exercise-main"
                                onClick={() =>
                                  setExpandedRoutineId(expanded ? null : r.id)
                                }
                              >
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

                                <div
                                  style={{ display: "flex", gap: 6, alignItems: "center" }}
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  {!locked && (
                                    <button
                                      type="button"
                                      className="pill-chip"
                                      title={`Adapt "${r.title}" to ${activeGym.name}`}
                                      onClick={() => void handleAdaptExistingRoutine(r.id)}
                                    >
                                      ⇄ Adapt
                                    </button>
                                  )}
                                  {!locked && (
                                    <button
                                      type="button"
                                      className={`pill-chip ${plan ? "active" : ""}`}
                                      title={
                                        plan
                                          ? "Add current workout exercises"
                                          : "Import a reel into this routine"
                                      }
                                      onClick={() => {
                                        if (plan) {
                                          setSyncMode("append");
                                          setTargetRoutineId(r.id);
                                          setShowSaveModal(true);
                                        } else {
                                          setPinnedTargetRoutineId(r.id);
                                          setSourceMode("link");
                                          setActiveTab("import");
                                        }
                                      }}
                                    >
                                      {plan ? "+ Add" : "+ Add reel"}
                                    </button>
                                  )}
                                  {!locked && (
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
                                  )}
                                </div>
                              </div>

                              {expanded && r.exercises && r.exercises.length > 0 && (
                                <div className="ex-drawer">
                                  {r.exercises.map((ex) => {
                                    const wt = formatWeight(ex.weightKg, activeGym.unitSystem);
                                    return (
                                      <div
                                        key={`${r.id}-${ex.index}`}
                                        style={{
                                          display: "flex",
                                          alignItems: "center",
                                          justifyContent: "space-between",
                                          gap: 8,
                                          fontSize: 12.5
                                        }}
                                      >
                                        <div style={{ minWidth: 0 }}>
                                          <strong>
                                            {String(ex.index + 1).padStart(2, "0")}
                                          </strong>{" "}
                                          · {ex.title}{" "}
                                          <span style={{ color: "var(--text-muted)" }}>
                                            ({ex.repSummary}
                                            {wt ? ` · ${wt}` : ""})
                                          </span>
                                        </div>
                                        {!locked && r.exerciseCount > 1 && (
                                          <div style={{ display: "flex", gap: 4, flexShrink: 0 }}>
                                            {ex.index > 0 && (
                                              <button
                                                type="button"
                                                className="pill-chip"
                                                aria-label="Move up"
                                                style={{ height: 26, padding: "0 7px", fontSize: 11.5 }}
                                                onClick={() =>
                                                  void handleReorderRoutineExercise(
                                                    r.id,
                                                    ex.index,
                                                    ex.index - 1
                                                  )
                                                }
                                              >
                                                ↑
                                              </button>
                                            )}
                                            {ex.index < r.exerciseCount - 1 && (
                                              <button
                                                type="button"
                                                className="pill-chip"
                                                aria-label="Move down"
                                                style={{ height: 26, padding: "0 7px", fontSize: 11.5 }}
                                                onClick={() =>
                                                  void handleReorderRoutineExercise(
                                                    r.id,
                                                    ex.index,
                                                    ex.index + 1
                                                  )
                                                }
                                              >
                                                ↓
                                              </button>
                                            )}
                                            <button
                                              type="button"
                                              className="pill-chip danger"
                                              style={{ height: 26, padding: "0 8px", fontSize: 11.5 }}
                                              onClick={() =>
                                                void handleRemoveRoutineExercise(r.id, ex.index)
                                              }
                                            >
                                              Remove
                                            </button>
                                          </div>
                                        )}
                                      </div>
                                    );
                                  })}
                                </div>
                              )}
                            </>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </section>
        )}

        {/* =============================================================== */}
        {/* TAB 3: GYM (Multi-Photo Scanner + 16-Tile Visual Grid)          */}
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
                    setScanPreview(null);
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
              <div className="scan-panel">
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

            {/* Scan Gym Action + Missing Equipment Summary */}
            <div className="filter-pills" style={{ marginTop: 12 }}>
              <input
                ref={gymPhotoInputRef}
                type="file"
                accept="image/*"
                multiple
                style={{ display: "none" }}
                onChange={(e) => {
                  void handlePickGymPhotos(e.target.files);
                  e.target.value = "";
                }}
              />
              {keyMode === "off" ? (
                <button
                  type="button"
                  className="pill-chip"
                  onClick={() => {
                    setSettingsTab("prefs");
                    setShowSettingsModal(true);
                  }}
                >
                  Scan needs AI access ⚙
                </button>
              ) : (
                <button
                  type="button"
                  className={`pill-chip ${showGymScanPanel ? "active" : ""}`}
                  onClick={() => {
                    setShowGymScanPanel((v) => !v);
                    if (!showGymScanPanel && scanPhotos.length === 0) {
                      gymPhotoInputRef.current?.click();
                    }
                  }}
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
                    <circle cx="12" cy="13" r="4" />
                  </svg>
                  <span>Scan gym</span>
                </button>
              )}

              <span style={{ fontSize: 12.5, color: "var(--text-secondary)" }}>
                {missingCount === 0
                  ? "All 16 stations available"
                  : `Missing: ${missingItems
                      .slice(0, 4)
                      .map((i) => i.label)
                      .join(", ")}${missingCount > 4 ? ` +${missingCount - 4}` : ""}`}
              </span>
            </div>

            {showGymScanPanel && (
              <div className="scan-panel">
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <div>
                    <div style={{ fontSize: 13, fontWeight: 650 }}>
                      Gym photos ({scanPhotos.length}/6)
                    </div>
                    <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
                      Snap wide shots of your dumbbell rack, benches, and machines. Photos aren&apos;t stored.
                    </div>
                  </div>
                  <button
                    type="button"
                    className="circle-btn"
                    style={{ width: 28, height: 28 }}
                    onClick={() => setShowGymScanPanel(false)}
                  >
                    ×
                  </button>
                </div>

                <div className="photo-thumb-row">
                  {scanPhotos.map((ph) => (
                    <div key={ph.id} className="photo-thumb">
                      <img src={ph.dataUrl} alt="Gym preview" />
                      <button
                        type="button"
                        className="photo-thumb-remove"
                        aria-label="Remove photo"
                        onClick={() =>
                          setScanPhotos((prev) => prev.filter((item) => item.id !== ph.id))
                        }
                      >
                        ×
                      </button>
                    </div>
                  ))}
                  {scanPhotos.length < 6 && (
                    <button
                      type="button"
                      className="pill-chip"
                      onClick={() => gymPhotoInputRef.current?.click()}
                    >
                      + Add photos
                    </button>
                  )}
                </div>

                {scanPhotos.length > 0 && (
                  <div style={{ display: "flex", gap: 8 }}>
                    <button
                      type="button"
                      className="pill-chip primary"
                      disabled={toast?.kind === "loading"}
                      onClick={() => void handleAnalyzeGymPhotos()}
                    >
                      Analyze
                    </button>
                    <button
                      type="button"
                      className="pill-chip"
                      onClick={() => setScanPhotos([])}
                    >
                      Clear
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Scan Review Diff Bar (Nothing saved until user confirms!) */}
            {scanPreview && (
              <div className="scan-panel" style={{ borderColor: "var(--accent)" }}>
                <div style={{ fontSize: 13, fontWeight: 650 }}>
                  Found {16 - missingCount} ·{" "}
                  {missingCount === 0
                    ? "All equipment detected"
                    : `Missing: ${missingItems
                        .slice(0, 5)
                        .map((i) => i.label)
                        .join(", ")}${missingCount > 5 ? ` +${missingCount - 5}` : ""}`}
                </div>

                {scanPreview.saveAsNewOpen ? (
                  <div style={{ display: "flex", gap: 6 }}>
                    <input
                      type="text"
                      className="input-box"
                      style={{ height: 36 }}
                      placeholder="New gym name"
                      value={scanPreview.newGymTitle}
                      onChange={(e) =>
                        setScanPreview({ ...scanPreview, newGymTitle: e.target.value })
                      }
                    />
                    <button
                      type="button"
                      className="pill-chip primary"
                      onClick={() => void handleCommitScannedGym(true)}
                    >
                      Save
                    </button>
                    <button
                      type="button"
                      className="circle-btn"
                      onClick={() => setScanPreview({ ...scanPreview, saveAsNewOpen: false })}
                    >
                      ×
                    </button>
                  </div>
                ) : (
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                    <button
                      type="button"
                      className="pill-chip primary"
                      onClick={() => void handleCommitScannedGym(false)}
                    >
                      Save to {activeGym.name}
                    </button>
                    <button
                      type="button"
                      className="pill-chip"
                      onClick={() => setScanPreview({ ...scanPreview, saveAsNewOpen: true })}
                    >
                      Save as new gym…
                    </button>
                    <button
                      type="button"
                      className="pill-chip"
                      onClick={() => setScanPreview(null)}
                    >
                      Discard
                    </button>
                  </div>
                )}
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
                    displayedGym.availableCategories.includes("dumbbell") &&
                    displayedGym.increments.dumbbellMax === cap
                      ? "active"
                      : ""
                  }`}
                  style={{ height: 30, padding: "0 10px" }}
                  onClick={() => {
                    const updated: GymProfile = {
                      ...displayedGym,
                      availableCategories: Array.from(
                        new Set([...displayedGym.availableCategories, "dumbbell"])
                      ),
                      increments: { ...displayedGym.increments, dumbbellMax: cap }
                    };
                    if (scanPreview) {
                      setScanPreview({ ...scanPreview, draftGym: updated });
                    } else {
                      void saveGymUpdate(updated);
                    }
                  }}
                >
                  {cap} {displayedGym.unitSystem}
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
                  className={`pill-chip tnum ${displayedGym.increments.cableStackStep === step ? "active" : ""}`}
                  style={{ height: 30, padding: "0 10px" }}
                  onClick={() => {
                    const updated: GymProfile = {
                      ...displayedGym,
                      increments: { ...displayedGym.increments, cableStackStep: step }
                    };
                    if (scanPreview) {
                      setScanPreview({ ...scanPreview, draftGym: updated });
                    } else {
                      void saveGymUpdate(updated);
                    }
                  }}
                >
                  {step} {displayedGym.unitSystem}
                </button>
              ))}
            </div>

            {/* 1-Time Quick Gym Type Picker when visiting Gym tab before confirming */}
            {!gymConfirmedAt && (
              <div className="quick-preset-strip" style={{ marginTop: 10 }}>
                <div style={{ fontSize: 12.5, fontWeight: 700 }}>
                  Start from a gym preset (or customize below):
                </div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                  {QUICK_GYM_PRESET_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      className={`pill-chip ${
                        activeGym.name.toLowerCase() === opt.gymName.toLowerCase() ? "active" : ""
                      }`}
                      style={{ height: 32 }}
                      onClick={() => void handleApplyQuickPreset(opt)}
                    >
                      {opt.chipLabel}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* 16-Tile Visual Equipment Grid */}
            <div
              style={{
                fontSize: 12,
                fontWeight: 700,
                color: "var(--text-muted)",
                marginTop: 16
              }}
            >
              EQUIPMENT · TAP TO MARK UNAVAILABLE OR NOT YOUR STYLE
            </div>
            <div className="equip-grid">
              {EQUIPMENT_GRID_ITEMS.map((item) => {
                const on = isEquipmentItemEnabled(displayedGym, item);
                const detectedConf = scanPreview?.detectedConfidences[item.confKey];
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={`equip-tile ${!on ? "missing" : ""}`}
                    onClick={() => {
                      const toggled = toggleEquipmentItem(displayedGym, item);
                      if (scanPreview) {
                        setScanPreview({ ...scanPreview, draftGym: toggled });
                      } else {
                        void saveGymUpdate(toggled);
                      }
                    }}
                  >
                    <ExerciseTileIcon name={item.label} />
                    <span style={{ fontSize: 13.5, fontWeight: 650 }}>{item.label}</span>
                    {detectedConf != null && (
                      <span
                        className={`detected-dot ${detectedConf < 0.72 ? "uncertain" : ""}`}
                        title={detectedConf < 0.72 ? "Low-confidence detection" : "Detected in photo"}
                      />
                    )}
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
          className={`mobile-nav-btn ${activeTab === "import" ? "active" : ""}`}
          onClick={() => setActiveTab("import")}
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <circle cx="12" cy="12" r="9" />
            <path d="M12 8v8M8 12h8" />
          </svg>
          <span>Import</span>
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

      {/* Simplified 2-Option Save to Hevy Sheet (Replace shown only on 4-routine cap) */}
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

            {savePreflight && (
              <div className="save-summary-box">
                <div style={{ fontWeight: 700, color: "var(--text-primary)" }}>
                  {savePreflight.headline}
                </div>
                <div style={{ color: "var(--text-secondary)" }}>
                  {savePreflight.customLine}
                </div>
                {savePreflight.capWarningLine && (
                  <div
                    style={{
                      color: savePreflight.exceedsSetCap ? "var(--err)" : "var(--warn)",
                      fontWeight: 600
                    }}
                  >
                    {savePreflight.capWarningLine}
                  </div>
                )}
                {savePreflight.duplicateWarningLine && (
                  <div style={{ color: "var(--warn)", fontWeight: 600 }}>
                    {savePreflight.duplicateWarningLine}
                  </div>
                )}
              </div>
            )}

            <div className="filter-pills" style={{ marginTop: 0 }}>
              <button
                type="button"
                className={`pill-chip ${syncMode === "create" ? "active" : ""}`}
                onClick={() => setSyncMode("create")}
              >
                New routine
              </button>
              <button
                type="button"
                className={`pill-chip ${syncMode === "append" ? "active" : ""}`}
                onClick={() => {
                  setSyncMode("append");
                  if (!targetRoutineId) {
                    const firstEditable = routines.find((r) => !isProtectedRoutine(r));
                    setTargetRoutineId(firstEditable?.id ?? null);
                  }
                }}
              >
                Add to routine
              </button>
              {showReplaceOption && (
                <button
                  type="button"
                  className={`pill-chip ${syncMode === "replace" ? "active" : ""}`}
                  onClick={() => setSyncMode("replace")}
                >
                  Replace
                </button>
              )}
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
                {!showReplaceOption && routines.length >= 4 && (
                  <button
                    type="button"
                    style={{
                      border: 0,
                      background: "transparent",
                      color: "var(--text-muted)",
                      fontSize: 12,
                      textAlign: "left",
                      cursor: "pointer",
                      paddingTop: 2,
                      textDecoration: "underline"
                    }}
                    onClick={() => {
                      const firstEditable = routines.find((r) => !isProtectedRoutine(r));
                      setShowReplaceOption(true);
                      setSyncMode("replace");
                      setTargetRoutineId(firstEditable?.id ?? routines[0]?.id ?? null);
                    }}
                  >
                    At 4-routine free limit? Replace an existing routine
                  </button>
                )}
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 6, maxHeight: 200, overflowY: "auto" }}>
                {routines.length === 0 ? (
                  <div style={{ fontSize: 13, color: "var(--text-muted)" }}>
                    No existing routines found — choose New routine.
                  </div>
                ) : (
                  routines.map((r) => {
                    const locked = isProtectedRoutine(r);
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
                  })
                )}
                {!showReplaceOption && routines.length >= 4 && (
                  <button
                    type="button"
                    style={{
                      border: 0,
                      background: "transparent",
                      color: "var(--text-muted)",
                      fontSize: 12,
                      textAlign: "left",
                      cursor: "pointer",
                      paddingTop: 4,
                      textDecoration: "underline"
                    }}
                    onClick={() => {
                      setShowReplaceOption(true);
                      setSyncMode("replace");
                    }}
                  >
                    At 4-routine free limit? Replace an existing routine
                  </button>
                )}
              </div>
            )}

            <button
              type="button"
              className="primary-pill-btn"
              disabled={Boolean(savePreflight?.exceedsSetCap) || !isOnline}
              onClick={() => void handleSaveToHevy()}
            >
              {savedReceipt ? "Confirm & Save Copy" : "Confirm & Save"}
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

            <div className="mode-switch" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={settingsTab === "prefs"}
                className={`mode-btn ${settingsTab === "prefs" ? "active" : ""}`}
                style={{ height: 38, fontSize: 13 }}
                onClick={() => setSettingsTab("prefs")}
              >
                Preferences
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={settingsTab === "guide"}
                className={`mode-btn ${settingsTab === "guide" ? "active" : ""}`}
                style={{ height: 38, fontSize: 13 }}
                onClick={() => setSettingsTab("guide")}
              >
                Setup &amp; Guide
              </button>
            </div>

            {settingsTab === "guide" ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 9 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 12, color: "var(--text-muted)", fontWeight: 650 }}>
                  <span>Setup checklist</span>
                  <span>{setupChecklist.progressLabel}</span>
                </div>

                {/* Step 1: Connect Hevy */}
                <div className="setup-step-card">
                  <div className={`setup-step-num ${setupChecklist.step1Connected ? "done" : ""}`}>
                    {setupChecklist.step1Connected ? "✓" : "1"}
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                      <span style={{ fontSize: 13.5, fontWeight: 700 }}>Connect Hevy</span>
                      {setupChecklist.step1Connected ? (
                        <span style={{ fontSize: 12, fontWeight: 650, color: "var(--ok)" }}>
                          @{sessionState?.username ?? "connected"}
                        </span>
                      ) : (
                        <a
                          href="/api/hevy/oauth/start"
                          className="pill-chip primary setup-action-chip"
                        >
                          Connect
                        </a>
                      )}
                    </div>
                    <div className="settings-sub">
                      Creates custom exercises &amp; saves routines to Hevy. You train &amp; log sets in the Hevy app.
                    </div>
                  </div>
                </div>

                {/* Step 2: Configure Your Gym */}
                <div className="setup-step-card">
                  <div className={`setup-step-num ${setupChecklist.step2GymConfirmed ? "done" : ""}`}>
                    {setupChecklist.step2GymConfirmed ? "✓" : "2"}
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                      <span style={{ fontSize: 13.5, fontWeight: 700 }}>Set Up Your Gym</span>
                      <button
                        type="button"
                        className="pill-chip setup-action-chip"
                        onClick={() => {
                          setShowSettingsModal(false);
                          setActiveTab("gym");
                        }}
                      >
                        Open Gym
                      </button>
                    </div>
                    <div className="settings-sub">
                      Active: {activeGymChipText} ({activeGym.unitSystem}). Scan up to 6 photos or toggle missing gear once so every reel auto-adapts.
                    </div>
                  </div>
                </div>

                {/* Step 3: AI access */}
                <div className="setup-step-card">
                  <div className={`setup-step-num ${setupChecklist.step3AiReady ? "done" : ""}`}>
                    {setupChecklist.step3AiReady ? "✓" : "3"}
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                      <span style={{ fontSize: 13.5, fontWeight: 700 }}>AI access</span>
                      <button
                        type="button"
                        className="pill-chip setup-action-chip"
                        onClick={() => {
                          setSettingsTab("prefs");
                          if (!byokKey.trim()) setKeyMode("mine");
                        }}
                      >
                        {keyMode === "mine" && byokKey.trim() ? "Manage key" : "Add free key"}
                      </button>
                    </div>
                    <div className="settings-sub">
                      {keyMode === "mine" && byokKey.trim()
                        ? "Using your personal Google AI Studio key (stored only on this device)."
                        : keyMode === "off"
                          ? "Text-only mode ($0). Switch to Shared (free) or add a free Google AI Studio key for video & photo scans."
                          : "Runs out of the box on Shared (free) — or add your free Google AI Studio key in 15s for unlimited scans."}
                    </div>
                  </div>
                </div>

                {/* Step 4: Phone Share Sheet */}
                <div className="setup-step-card">
                  <div className={`setup-step-num ${setupChecklist.step4ShareReady ? "done" : ""}`}>
                    {setupChecklist.step4ShareReady ? "✓" : "4"}
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                      <span style={{ fontSize: 13.5, fontWeight: 700 }}>Share From YouTube &amp; IG</span>
                      <button
                        type="button"
                        className="pill-chip setup-action-chip"
                        onClick={() => setShowShareInstallSteps((v) => !v)}
                      >
                        {showShareInstallSteps ? "Hide" : "How to"}
                      </button>
                    </div>
                    <div className="settings-sub">
                      {setupChecklist.step4ShareReady
                        ? "Installed for 1-tap Share → ReelToRack."
                        : "Install to your phone home screen for 1-tap Share → ReelToRack."}
                    </div>
                    {showShareInstallSteps && (
                      <div style={{ marginTop: 6, fontSize: 12, color: "var(--text-secondary)", display: "flex", flexDirection: "column", gap: 4 }}>
                        <div>
                          <strong>Android:</strong> Chrome ⋮ → <em>Install app</em> (or install the Android app), then share links or saved <code>.mp4</code> reels straight to ReelToRack.
                        </div>
                        <div>
                          <strong>iPhone:</strong> Safari Share → <em>Add to Home Screen</em>, then copy any workout link and tap <em>Paste</em>.
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Quick Tips Summary */}
                <div className="save-summary-box">
                  <div style={{ fontWeight: 700, color: "var(--text-primary)" }}>
                    Supported inputs
                  </div>
                  <div style={{ color: "var(--text-secondary)" }}>
                    • <strong>YouTube / Shorts:</strong> Paste link directly (extracts moves, sets, supersets &amp; 🎥 timestamps).
                  </div>
                  <div style={{ color: "var(--text-secondary)" }}>
                    • <strong>Instagram / TikTok:</strong> Paste link, pick saved <code>.mp4</code> video, or paste the caption.
                  </div>
                  <div style={{ color: "var(--text-secondary)" }}>
                    • <strong>Custom &amp; Complexes:</strong> Auto-creates missing Hevy exercises (guarded at Free tier&apos;s 7-custom &amp; 4-routine caps, with 1-tap Undo).
                  </div>
                </div>

                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <button
                    type="button"
                    className="pill-chip setup-action-chip"
                    onClick={() => replayTips(true)}
                  >
                    Try sample reels
                  </button>
                  <a
                    href="/privacy"
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{ fontSize: 12, color: "var(--text-muted)", textDecoration: "underline" }}
                  >
                    Privacy
                  </a>
                </div>
              </div>
            ) : (
              <>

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

            {/* AI access: Mine · Shared (free) · Off */}
            <div
              style={{
                borderTop: "1px solid var(--border-subtle)",
                paddingTop: 11,
                display: "flex",
                flexDirection: "column",
                gap: 8
              }}
            >
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                <div className="settings-label">AI access</div>
                <div style={{ display: "flex", gap: 5 }}>
                  {(
                    [
                      ["mine", "My key"],
                      ["free_pool", "Shared (free)"],
                      ["off", "Off"]
                    ] as const
                  ).map(([m, label]) => (
                    <button
                      key={m}
                      type="button"
                      className={`pill-chip ${keyMode === m ? "active" : ""}`}
                      style={{ height: 34, padding: "0 10px" }}
                      onClick={() => {
                        setKeyMode(m);
                        setKeyRepairedHint(false);
                        persistKeySettings(m, byokKey, rememberKey);
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {keyRepairedHint && keyMode === "free_pool" && (
                <div className="settings-sub" style={{ color: "var(--accent-text)" }}>
                  Switched to Shared (free) because no personal key was saved on this device.
                </div>
              )}

              {keyMode === "mine" && (
                <>
                  <div style={{ display: "flex", gap: 6 }}>
                    <input
                      type="password"
                      className="input-box"
                      style={{ height: 38 }}
                      placeholder="AIza..."
                      value={byokKey}
                      onChange={(e) => {
                        const cleaned = e.target.value.replace(/["'\s]+/g, "");
                        setByokKey(cleaned);
                        setKeyCheckState({ status: "idle" });
                        persistKeySettings("mine", cleaned, rememberKey);
                      }}
                    />
                    <button
                      type="button"
                      className="pill-chip primary"
                      style={{ height: 38 }}
                      disabled={keyCheckState.status === "checking"}
                      onClick={() => void handleCheckKey()}
                    >
                      {keyCheckState.status === "checking" ? "..." : "Check"}
                    </button>
                    {byokKey.trim() && (
                      <button
                        type="button"
                        className="pill-chip"
                        style={{ height: 38 }}
                        onClick={() => {
                          setByokKey("");
                          setKeyCheckState({ status: "idle" });
                          persistKeySettings("free_pool", "", rememberKey);
                          setKeyMode("free_pool");
                        }}
                      >
                        Clear
                      </button>
                    )}
                  </div>

                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: 12 }}>
                    <label style={{ display: "inline-flex", alignItems: "center", gap: 6, cursor: "pointer", color: "var(--text-secondary)" }}>
                      <input
                        type="checkbox"
                        checked={rememberKey}
                        onChange={(e) => {
                          const nextRem = e.target.checked;
                          setRememberKey(nextRem);
                          persistKeySettings(keyMode, byokKey, nextRem);
                        }}
                      />
                      <span>Remember on this device</span>
                    </label>
                    <a
                      href="https://aistudio.google.com/apikey"
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{ color: "var(--accent)", fontWeight: 600 }}
                    >
                      Get a free key ↗
                    </a>
                  </div>

                  {keyCheckState.status !== "idle" && keyCheckState.message && (
                    <div
                      style={{
                        fontSize: 12,
                        fontWeight: 600,
                        color:
                          keyCheckState.status === "ok"
                            ? "var(--ok)"
                            : keyCheckState.status === "quota"
                              ? "var(--warn)"
                              : "var(--err)"
                      }}
                    >
                      {keyCheckState.message}
                    </div>
                  )}
                  <div className="settings-sub">
                    1. Open Google AI Studio ↗ · 2. Create free API key (no billing needed) · 3. Paste &amp; tap Check.
                  </div>
                </>
              )}

              {keyMode === "free_pool" && (
                <div className="settings-sub">
                  Uses Shared (free) Gemini access ·{" "}
                  <a
                    href="https://aistudio.google.com/apikey"
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{ color: "var(--accent)" }}
                  >
                    Get your own free key ↗
                  </a>
                </div>
              )}

              {keyMode === "off" && (
                <div className="settings-sub">
                  Text &amp; caption parser only ($0, no AI calls).
                </div>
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

            {/* Weight Units */}
            <div className="settings-row">
              <div className="settings-label">Units</div>
              <div style={{ display: "flex", gap: 6 }}>
                {(["lb", "kg"] as const).map((u) => (
                  <button
                    key={u}
                    type="button"
                    className={`pill-chip ${activeGym.unitSystem === u ? "active" : ""}`}
                    onClick={() => void saveGymUpdate(convertGymUnitSystem(activeGym, u), true)}
                  >
                    {u}
                  </button>
                ))}
              </div>
            </div>

            {/* Tips & Setup Guide */}
            <div className="settings-row">
              <div>
                <div className="settings-label">Onboarding</div>
                {tipsReplayedInline && (
                  <div className="settings-sub" style={{ color: "var(--ok)" }}>
                    ✓ Tips restored on Import
                  </div>
                )}
              </div>
              <div style={{ display: "flex", gap: 6 }}>
                <button
                  type="button"
                  className="pill-chip"
                  onClick={() => setSettingsTab("guide")}
                >
                  Setup guide
                </button>
                <button
                  type="button"
                  className="pill-chip"
                  onClick={() => replayTips(false)}
                >
                  Replay tips
                </button>
              </div>
            </div>

            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: "var(--text-muted)" }}>
              <span>Active gym: {activeGymChipText}</span>
              <a
                href="/privacy"
                target="_blank"
                rel="noopener noreferrer"
                style={{ textDecoration: "underline" }}
              >
                Privacy
              </a>
            </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
