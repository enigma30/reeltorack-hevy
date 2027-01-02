import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Linking as RNLinking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useColorScheme,
  View
} from "react-native";
import { StatusBar } from "expo-status-bar";
import * as Clipboard from "expo-clipboard";
import * as ImagePicker from "expo-image-picker";
import * as Linking from "expo-linking";
import * as SecureStore from "expo-secure-store";
import * as WebBrowser from "expo-web-browser";
import AsyncStorage from "@react-native-async-storage/async-storage";
import Svg, { Circle, Path, Polygon, Rect } from "react-native-svg";
import { SafeAreaProvider, useSafeAreaInsets } from "react-native-safe-area-context";
import {
  applyDisableHardwareToGym,
  buildMobileOfflineFallback,
  buildSavePreflightSummary,
  extractYoutubeVideoId,
  formatGymStationsChip,
  formatPlainAiSourceLabel,
  getImportStageLabel,
  inferDefaultUnitSystemFromLocale,
  mapErrorToRecoveryAction,
  MobileRecommendedAlternative,
  MobileRecoveryActionKind,
  QUICK_GYM_PRESET_OPTIONS,
  QuickGymPresetOption,
  recommendGymExerciseAlternatives,
  repairAiKeyModeOnBoot,
  resolveMovementHardwareDisableOption,
  resolveSetupChecklist,
  scalePrescribedLoadForAlternative,
  shouldRestorePersistedDraft,
  summarizeGymAdaptations,
  swapSlotIndexList,
  swapSlotIndexRecord
} from "./cujState";

WebBrowser.maybeCompleteAuthSession();

const API_BASE =
  process.env.EXPO_PUBLIC_API_BASE_URL ??
  "https://reeltorack-hevy-544992690643.us-central1.run.app";

const STORAGE_KEY = "reeltorack_mobile_state_v3";
const MOBILE_DRAFT_KEY = "reeltorack_mobile_draft_v1";
const SECURE_VAULT_KEY = "rtr_hevy_vault_v1";
const SECURE_BYOK_KEY = "rtr_gemini_byok_v1";
const HEVY_MAX_SETS = 150;
const HEVY_FREE_CUSTOM_CAP = 7;

type TabId = "import" | "routines" | "gym";
type SourceMode = "link" | "generate";
type PlanFocus = "push" | "pull" | "lower" | "upper" | "full_body" | "conditioning";
type SyncMode = "create" | "append" | "replace";
type AiKeyMode = "mine" | "free_pool" | "off";
type AiSource = "sample_cache" | "url_cache" | "user_key" | "free_pool" | "parsed_text";

type HardwareKey =
  | "barbell_olympic"
  | "ez_curl_bar"
  | "trap_bar"
  | "smith_machine"
  | "dual_adjustable_cable"
  | "lat_pulldown_station"
  | "seated_row_cable"
  | "leg_press"
  | "hack_or_pendulum_squat"
  | "leg_extension_curl"
  | "pec_deck_fly"
  | "pullup_bar"
  | "dip_bars"
  | "adjustable_bench";

interface GymProfile {
  id: string;
  name: string;
  source: "preset" | "video_scan" | "custom";
  unitSystem: "lb" | "kg";
  availableCategories: string[];
  specificHardware: Record<HardwareKey, boolean>;
  increments: {
    dumbbellMax: number;
    dumbbellStep: number;
    cableStackStep: number;
    cableHasAddOnMicroWeight: boolean;
    barbellMinPlatePair: number;
    machineStackStep: number;
  };
  scanNotes: string[];
}

interface ExtractedMovementItem {
  orderIndex: number;
  rawName: string;
  workingSets: number;
  repRange: { start: number; end: number } | null;
  durationSeconds: number | null;
  exerciseType?: string;
  requiredEquipmentCategory?: string;
  primaryMuscle?: string;
  secondaryMuscles?: string[];
  prescribedLoad?: { value: number; unit: "lb" | "kg" } | null;
  [key: string]: unknown;
}

interface VideoExtract {
  routineTitle: string;
  movements: ExtractedMovementItem[];
  [key: string]: unknown;
}

interface ComplexPhaseItem {
  phaseName: string;
  primaryMuscle: string;
  isStrengthBottleneck: boolean;
}

interface CompiledSlot {
  slotIndex: number;
  originalMovementName: string;
  finalDisplayName: string;
  resolution: "NATIVE_MATCH" | "CUSTOM_MINT" | "NATIVE_FALLBACK";
  confidence?: number;
  lowConfidenceReview?: boolean;
  reusesExistingCustom?: boolean;
  isChainedComplex?: boolean;
  complexPhases?: ComplexPhaseItem[];
  supersetGroup?: number | null;
  formattedTimestamp?: string | null;
  pinnedExerciseNotes: string;
  hardwareStepInGymUnit?: number;
  quantizedDisplayLoad?: { value: number; unit: "lb" | "kg"; weightKg: number } | null;
  complexMultiplier?: number;
  fallbackNativeTemplate?: { id: string; title: string } | null;
  customDraft?: {
    exercise: {
      title: string;
      equipment_category: string;
      muscle_group: string;
      other_muscles?: string[];
    };
  } | null;
  gymSwapApplied?: { reason: string } | null;
}

interface RoutineSetWrite {
  type: string;
  weight_kg: number | null;
  reps: number | null;
  duration_seconds?: number | null;
  rep_range?: { start: number | null; end: number | null } | null;
}

interface CompiledPlan {
  gymProfileId?: string;
  gymProfileName?: string;
  existingCustomCount?: number;
  newCustomMintCount?: number;
  slots: CompiledSlot[];
  hevyPostRoutinePayload: {
    routine: {
      title: string;
      notes?: string | null;
      exercises: Array<{
        exercise_template_id: string;
        notes?: string | null;
        sets: RoutineSetWrite[];
      }>;
    };
  };
}

interface ExistingHevyRoutineExercise {
  index: number;
  templateId: string;
  title: string;
  setCount: number;
  repSummary: string;
  weightKg: number | null;
}

interface ExistingHevyRoutine {
  id: string;
  title: string;
  folderId: number | null;
  exerciseCount: number;
  totalSets: number;
  exercises?: ExistingHevyRoutineExercise[];
}

interface ExistingHevyFolder {
  id: number;
  title: string;
}

interface SnapshotItem {
  snapshotId: string;
  hevyRoutineId: string;
  summary: string;
  previousRoutineBody?: unknown;
}

interface SelectedClipAsset {
  uri: string;
  fileName: string;
  mimeType: string;
}

interface MobileScanPhoto {
  id: string;
  uri: string;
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

interface PersistedState {
  themeOverride?: "light" | "dark" | null;
  tipDismissed?: boolean;
  aiKeyMode?: AiKeyMode;
  activeGymId?: string;
  gyms?: GymProfile[];
  gymConfirmedAt?: string | null;
  shareIntentSeen?: boolean;
}

interface PersistedMobileDraft {
  extract: VideoExtract;
  plan: CompiledPlan;
  aiSource?: AiSource | null;
  workoutTitle: string;
  titleTouched: boolean;
  slotOverrides: Record<number, "CUSTOM_MINT" | "NATIVE_FALLBACK">;
  skipAdaptSlots?: number[];
  customExTitles: Record<number, string>;
  updatedAtMs?: number;
  savedAtIso?: string | null;
}

interface MobileSavedReceipt {
  savedAtIso: string;
  routineId: string;
  routineTitle: string;
  syncMode: SyncMode;
}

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
  id: "my-gym-default",
  name: "My Gym",
  source: "custom",
  unitSystem: "lb",
  availableCategories: [
    "none",
    "barbell",
    "dumbbell",
    "kettlebell",
    "machine",
    "plate",
    "resistance_band",
    "suspension",
    "other"
  ],
  specificHardware: {
    barbell_olympic: true,
    ez_curl_bar: true,
    trap_bar: true,
    smith_machine: true,
    dual_adjustable_cable: true,
    lat_pulldown_station: true,
    seated_row_cable: true,
    leg_press: true,
    hack_or_pendulum_squat: true,
    leg_extension_curl: true,
    pec_deck_fly: true,
    pullup_bar: true,
    dip_bars: true,
    adjustable_bench: true
  },
  increments: {
    dumbbellMax: 100,
    dumbbellStep: 5,
    cableStackStep: 10,
    cableHasAddOnMicroWeight: true,
    barbellMinPlatePair: 5,
    machineStackStep: 10
  },
  scanNotes: []
};

const QUICK_GYM_TEMPLATES: Record<"office" | "hotel" | "home", Partial<GymProfile>> = {
  office: {
    availableCategories: ["none", "dumbbell", "machine", "resistance_band"],
    specificHardware: {
      ...DEFAULT_MY_GYM.specificHardware,
      barbell_olympic: false,
      ez_curl_bar: false,
      trap_bar: false,
      smith_machine: false,
      leg_press: false,
      hack_or_pendulum_squat: false,
      leg_extension_curl: false,
      pec_deck_fly: false,
      dip_bars: false
    },
    increments: { ...DEFAULT_MY_GYM.increments, dumbbellMax: 60, cableHasAddOnMicroWeight: false }
  },
  hotel: {
    availableCategories: ["none", "dumbbell", "machine", "resistance_band"],
    specificHardware: {
      ...DEFAULT_MY_GYM.specificHardware,
      barbell_olympic: false,
      ez_curl_bar: false,
      trap_bar: false,
      smith_machine: false,
      lat_pulldown_station: false,
      seated_row_cable: false,
      leg_press: false,
      hack_or_pendulum_squat: false,
      leg_extension_curl: false,
      pec_deck_fly: false,
      dip_bars: false
    },
    increments: { ...DEFAULT_MY_GYM.increments, dumbbellMax: 50, cableHasAddOnMicroWeight: false }
  },
  home: {
    availableCategories: ["none", "barbell", "dumbbell", "kettlebell", "plate", "resistance_band"],
    specificHardware: {
      ...DEFAULT_MY_GYM.specificHardware,
      ez_curl_bar: false,
      trap_bar: false,
      smith_machine: false,
      dual_adjustable_cable: false,
      lat_pulldown_station: false,
      seated_row_cable: false,
      leg_press: false,
      hack_or_pendulum_squat: false,
      leg_extension_curl: false,
      pec_deck_fly: false,
      dip_bars: false
    },
    increments: { ...DEFAULT_MY_GYM.increments, dumbbellMax: 75, cableHasAddOnMicroWeight: false }
  }
};

type EquipmentGridEntry =
  | { id: string; confKey: string; label: string; mode: "category"; category: "dumbbell" | "kettlebell" }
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

const MUSCLE_TILES: ReadonlyArray<{ id: PlanFocus; label: string }> = [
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

function cleanArrows(s: string): string {
  return s.replace(/\s*->\s*/g, " → ");
}

function formatMuscleToken(raw?: string): string {
  if (!raw) return "";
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

function isProtectedRoutine(r: ExistingHevyRoutine): boolean {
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
    if (!norm || norm.includes("camera scanned") || norm.includes("marriott")) continue;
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

function formatSetVolumeLabel(setsCount: number, firstSet: RoutineSetWrite | undefined): string {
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

async function readSecureItem(key: string): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(key);
  } catch {
    return AsyncStorage.getItem(key);
  }
}

async function writeSecureItem(key: string, value: string | null): Promise<void> {
  try {
    if (value === null) await SecureStore.deleteItemAsync(key);
    else await SecureStore.setItemAsync(key, value);
  } catch {
    if (value === null) await AsyncStorage.removeItem(key);
    else await AsyncStorage.setItem(key, value);
  }
}

function SplitGlyph({ focus, color }: { focus: PlanFocus; color: string }) {
  if (focus === "push") {
    return (
      <Svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2}>
        <Path d="M12 19V5m0 0-5 5m5-5 5 5M5 21h14" />
      </Svg>
    );
  }
  if (focus === "pull") {
    return (
      <Svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2}>
        <Path d="M12 5v14m0 0-5-5m5 5 5-5M5 3h14" />
      </Svg>
    );
  }
  if (focus === "lower") {
    return (
      <Svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2}>
        <Path d="M4 9h16M7 6v6M17 6v6M9 12l-2 8M15 12l2 8" />
      </Svg>
    );
  }
  if (focus === "upper") {
    return (
      <Svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2}>
        <Rect x={4} y={4} width={16} height={7} rx={2} />
        <Path d="M8 15h8M10 19h4" />
      </Svg>
    );
  }
  if (focus === "full_body") {
    return (
      <Svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2}>
        <Path d="M6.5 6.5v11M17.5 6.5v11M3 9v6M21 9v6M6.5 12h11" />
      </Svg>
    );
  }
  return (
    <Svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2}>
      <Path d="M17 3h4v4M7 21H3v-4M21 3l-7 7M3 21l7-7" />
    </Svg>
  );
}

function ExerciseGlyph({ name, color, isComplex }: { name: string; color: string; isComplex?: boolean }) {
  const lower = name.toLowerCase();
  if (isComplex || lower.includes("→") || lower.includes("complex")) {
    return (
      <Svg width={19} height={19} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2}>
        <Path d="M17 3h4v4M7 21H3v-4M21 3l-7 7M3 21l7-7" />
      </Svg>
    );
  }
  if (lower.includes("kettlebell")) {
    return (
      <Svg width={19} height={19} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2}>
        <Path d="M9 7V5a3 3 0 0 1 6 0v2" />
        <Circle cx={12} cy={14} r={6} />
      </Svg>
    );
  }
  if (lower.includes("cable") || lower.includes("pulldown") || lower.includes("pushdown") || lower.includes("pec")) {
    return (
      <Svg width={19} height={19} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2}>
        <Path d="M6 3v18M18 3v18M6 6h12M9 12h6M12 6v12" />
      </Svg>
    );
  }
  if (lower.includes("squat") || lower.includes("leg") || lower.includes("lunge") || lower.includes("press")) {
    return (
      <Svg width={19} height={19} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2}>
        <Path d="M4 10h16M7 7v6M17 7v6M9 13l-2 7M15 13l2 7" />
      </Svg>
    );
  }
  return (
    <Svg width={19} height={19} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2}>
      <Path d="M6.5 6.5v11M17.5 6.5v11M3 9v6M21 9v6M6.5 12h11" />
    </Svg>
  );
}

function NavTabIcon({ id, color }: { id: TabId; color: string }) {
  if (id === "import") {
    return (
      <Svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2}>
        <Circle cx={12} cy={12} r={9} />
        <Path d="M12 8v8M8 12h8" />
      </Svg>
    );
  }
  if (id === "routines") {
    return (
      <Svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2}>
        <Rect x={3} y={4} width={18} height={6} rx={1.5} />
        <Rect x={3} y={14} width={18} height={6} rx={1.5} />
      </Svg>
    );
  }
  return (
    <Svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2}>
      <Path d="M6.5 6.5v11M17.5 6.5v11M3 9v6M21 9v6M6.5 12h11" />
    </Svg>
  );
}

function MainScreen() {
  const insets = useSafeAreaInsets();
  const systemScheme = useColorScheme();
  const [themeOverride, setThemeOverride] = useState<"light" | "dark" | null>(null);
  const isDark = (themeOverride ?? (systemScheme === "dark" ? "dark" : "light")) === "dark";

  const colors = useMemo(
    () =>
      isDark
        ? {
            bg: "#111215",
            card: "#1A1B20",
            tile: "#23252C",
            border: "#2A2D36",
            borderStrong: "#3B3F4C",
            ink: "#F4F5F7",
            secondary: "#9EA4B0",
            muted: "#6E7482",
            accent: "#2684FF",
            accentSoft: "rgba(38, 132, 255, 0.16)",
            accentText: "#84B9FF",
            ok: "#4ADE80",
            okBg: "rgba(22, 163, 74, 0.15)",
            okBorder: "rgba(74, 222, 128, 0.3)",
            warn: "#FBBF24",
            warnBg: "rgba(217, 119, 6, 0.15)",
            warnBorder: "rgba(251, 191, 36, 0.3)",
            err: "#F87171",
            errBg: "rgba(220, 38, 38, 0.16)",
            errBorder: "rgba(248, 113, 113, 0.35)"
          }
        : {
            bg: "#F5F6F8",
            card: "#FFFFFF",
            tile: "#F2F4F7",
            border: "#E5E7EC",
            borderStrong: "#D0D5DD",
            ink: "#101828",
            secondary: "#475467",
            muted: "#667085",
            accent: "#1D7AFC",
            accentSoft: "rgba(29, 122, 252, 0.1)",
            accentText: "#1558BC",
            ok: "#15803D",
            okBg: "#EEFBF3",
            okBorder: "#BBF7D0",
            warn: "#B45309",
            warnBg: "#FFF9EB",
            warnBorder: "#FED7AA",
            err: "#B91C1C",
            errBg: "#FEF2F2",
            errBorder: "#FECACA"
          },
    [isDark]
  );

  const [activeTab, setActiveTab] = useState<TabId>("import");
  const [sourceMode, setSourceMode] = useState<SourceMode>("link");
  const [tipDismissed, setTipDismissed] = useState(false);

  // Auth & AI Key Strategy (Mine · Free pool · Off)
  const [vaultToken, setVaultToken] = useState<string | null>(null);
  const [hevyConnected, setHevyConnected] = useState(false);
  const [hevyUsername, setHevyUsername] = useState<string | null>(null);
  const [routines, setRoutines] = useState<ExistingHevyRoutine[]>([]);
  const [folders, setFolders] = useState<ExistingHevyFolder[]>([]);
  const [keyMode, setKeyMode] = useState<AiKeyMode>("free_pool");
  const [byokKey, setByokKey] = useState("");
  const [byokDraft, setByokDraft] = useState("");
  const [keyCheckState, setKeyCheckState] = useState<{
    status: "idle" | "checking" | "ok" | "invalid" | "quota";
    message?: string;
  }>({ status: "idle" });
  const [settingsTab, setSettingsTab] = useState<"prefs" | "guide">("prefs");
  const [showShareSteps, setShowShareSteps] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [isOnline, setIsOnline] = useState(true);
  const [serverGeminiConfigured, setServerGeminiConfigured] = useState(true);
  const [freePoolCooldown, setFreePoolCooldown] = useState(false);
  const [gymConfirmedAt, setGymConfirmedAt] = useState<string | null>(null);
  const [shareIntentSeen, setShareIntentSeen] = useState(false);
  const [quickPresetDismissed, setQuickPresetDismissed] = useState(false);
  const [showAdaptationDetails, setShowAdaptationDetails] = useState(false);
  const [savedReceipt, setSavedReceipt] = useState<MobileSavedReceipt | null>(null);
  const [keyRepairedHint, setKeyRepairedHint] = useState(false);
  const [tipsReplayedInline, setTipsReplayedInline] = useState(false);

  // Gyms & Multi-Photo Scan
  const [gyms, setGyms] = useState<GymProfile[]>([DEFAULT_MY_GYM]);
  const [activeGymId, setActiveGymId] = useState<string>(DEFAULT_MY_GYM.id);
  const activeGym = useMemo(
    () => gyms.find((g) => g.id === activeGymId) ?? gyms[0] ?? DEFAULT_MY_GYM,
    [gyms, activeGymId]
  );
  const [showGymScanPanel, setShowGymScanPanel] = useState(false);
  const [scanPhotos, setScanPhotos] = useState<MobileScanPhoto[]>([]);
  const [scanPreview, setScanPreview] = useState<GymScanPreviewState | null>(null);
  const [showRackGymPicker, setShowRackGymPicker] = useState(false);

  // Import Inputs & Social Rescue
  const [urlInput, setUrlInput] = useState("");
  const [selectedClip, setSelectedClip] = useState<SelectedClipAsset | null>(null);
  const [showTextBox, setShowTextBox] = useState(false);
  const [textInput, setTextInput] = useState("");
  const [socialRescue, setSocialRescue] = useState<{
    platform: "instagram_reel" | "tiktok";
    captionHint: string | null;
  } | null>(null);
  const [focus, setFocus] = useState<PlanFocus>("upper");
  const [duration, setDuration] = useState<30 | 45 | 60>(45);

  // Compiled Workout
  const [extract, setExtract] = useState<VideoExtract | null>(null);
  const [plan, setPlan] = useState<CompiledPlan | null>(null);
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

  // Save Sheet (2-option default; Replace revealed on 4-routine cap)
  const [showSaveModal, setShowSaveModal] = useState(false);
  const [syncMode, setSyncMode] = useState<SyncMode>("create");
  const [showReplaceOption, setShowReplaceOption] = useState(false);
  const [targetRoutineId, setTargetRoutineId] = useState<string | null>(null);
  const [folderMode, setFolderMode] = useState<"none" | "existing" | "new">("none");
  const [selectedFolderId, setSelectedFolderId] = useState<number | null>(null);
  const [newFolderTitle, setNewFolderTitle] = useState("Workouts");

  // Routines, Folders & Gym Edit
  const [renamingRoutineId, setRenamingRoutineId] = useState<string | null>(null);
  const [routineNameDraft, setRoutineNameDraft] = useState("");
  const [expandedRoutineId, setExpandedRoutineId] = useState<string | null>(null);
  const [selectedFolderFilter, setSelectedFolderFilter] = useState<number | "all">("all");
  const [showCreateFolderBar, setShowCreateFolderBar] = useState(false);
  const [createFolderDraft, setCreateFolderDraft] = useState("");
  const [showAddGym, setShowAddGym] = useState(false);
  const [newGymName, setNewGymName] = useState("");
  const [isRenamingGym, setIsRenamingGym] = useState(false);
  const [gymNameDraft, setGymNameDraft] = useState("");

  // Scroll & Cancelable Network Refs
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView> | null>(null);
  const rackCardYRef = useRef<number>(280);
  const activeAbortRef = useRef<AbortController | null>(null);
  const abortReasonRef = useRef<"user" | "timeout" | null>(null);
  const stageTimersRef = useRef<Array<ReturnType<typeof setTimeout>>>([]);
  const lastRetryActionRef = useRef<(() => void) | null>(null);

  // Toast
  const [busyText, setBusyText] = useState<string | null>(null);
  const [toast, setToast] = useState<{
    kind: "ok" | "err";
    text: string;
    recoveryAction?: MobileRecoveryActionKind;
    recoveryLabel?: string;
    secondaryAction?: "paste_text" | "open_ai_settings";
    secondaryLabel?: string;
    undoSnapshot?: SnapshotItem;
    openHevy?: boolean;
    openSettings?: boolean;
  } | null>(null);

  const clearStageTimers = useCallback(() => {
    for (const t of stageTimersRef.current) clearTimeout(t);
    stageTimersRef.current = [];
  }, []);

  const startBusyStages = useCallback(
    (kind: "video" | "scan" | "plan") => {
      clearStageTimers();
      setBusyText(getImportStageLabel(kind, 0));
      const delays = kind === "video" ? [2800, 7200] : [2600];
      delays.forEach((ms, idx) => {
        const timer = setTimeout(() => {
          setBusyText((cur) => (cur ? getImportStageLabel(kind, idx + 1) : cur));
        }, ms);
        stageTimersRef.current.push(timer);
      });
    },
    [clearStageTimers]
  );

  const showMappedError = useCallback(
    (params: {
      status?: number;
      reasonCode?: string;
      rawMessage?: string;
      isOfflineErr?: boolean;
      retryFn?: (() => void) | null;
      allowPasteTextFallback?: boolean;
    }) => {
      lastRetryActionRef.current = params.retryFn ?? null;
      const mapped = mapErrorToRecoveryAction({
        status: params.status,
        reasonCode: params.reasonCode,
        rawMessage: params.rawMessage,
        isOffline: Boolean(params.isOfflineErr || !isOnline),
        canRetry: Boolean(params.retryFn),
        allowPasteTextFallback: params.allowPasteTextFallback
      });
      setToast({
        kind: "err",
        text: mapped.message,
        recoveryAction: mapped.action,
        recoveryLabel: mapped.actionLabel,
        secondaryAction: mapped.secondaryAction,
        secondaryLabel: mapped.secondaryActionLabel
      });
    },
    [isOnline]
  );

  const requestWithTimeout = useCallback(
    async (url: string, init?: RequestInit, timeoutMs = 25000): Promise<Response> => {
      activeAbortRef.current?.abort();
      const ctrl = new AbortController();
      activeAbortRef.current = ctrl;
      abortReasonRef.current = null;
      const timer = setTimeout(() => {
        abortReasonRef.current = "timeout";
        ctrl.abort();
      }, timeoutMs);
      try {
        const res = await fetch(url, { ...init, signal: ctrl.signal });
        setIsOnline(true);
        return res;
      } finally {
        clearTimeout(timer);
        if (activeAbortRef.current === ctrl) {
          activeAbortRef.current = null;
        }
      }
    },
    []
  );

  const cancelBusyRequest = useCallback(() => {
    abortReasonRef.current = "user";
    clearStageTimers();
    activeAbortRef.current?.abort();
    activeAbortRef.current = null;
    setBusyText(null);
  }, [clearStageTimers]);

  const persistLocal = useCallback(async (patch: Partial<PersistedState>) => {
    try {
      const raw = await AsyncStorage.getItem(STORAGE_KEY);
      const cur: PersistedState = raw ? JSON.parse(raw) : {};
      await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify({ ...cur, ...patch }));
    } catch {
      // Ignore storage error
    }
  }, []);

  const persistDraft = useCallback(async (draft: PersistedMobileDraft | null) => {
    try {
      if (!draft) await AsyncStorage.removeItem(MOBILE_DRAFT_KEY);
      else
        await AsyncStorage.setItem(
          MOBILE_DRAFT_KEY,
          JSON.stringify({ ...draft, updatedAtMs: draft.updatedAtMs ?? Date.now() })
        );
    } catch {
      // Ignore storage error
    }
  }, []);

  useEffect(() => {
    if (extract && plan && !savedReceipt) {
      void persistDraft({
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

  const buildHeaders = useCallback(
    (json = true, explicitVault?: string | null): Record<string, string> => {
      const h: Record<string, string> = {
        "x-gemini-mode": keyMode
      };
      if (json) h["Content-Type"] = "application/json";
      const v = explicitVault !== undefined ? explicitVault : vaultToken;
      if (v) h["Authorization"] = `Bearer ${v}`;
      if (keyMode === "mine" && byokKey.trim()) {
        h["x-gemini-key"] = byokKey.trim();
      }
      return h;
    },
    [vaultToken, byokKey, keyMode]
  );

  const refreshSession = useCallback(
    async (explicitVault?: string | null) => {
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 10000);
        const res = await fetch(`${API_BASE}/api/session`, {
          headers: buildHeaders(false, explicitVault),
          signal: ctrl.signal
        });
        clearTimeout(timer);
        if (!res.ok) return;
        setIsOnline(true);
        const data = await res.json();
        setHevyConnected(Boolean(data.connected));
        setHevyUsername(data.username ?? null);
        if (typeof data.serverGeminiConfigured === "boolean") {
          setServerGeminiConfigured(data.serverGeminiConfigured);
        }
        if (typeof data.freePoolCooldown === "boolean") {
          setFreePoolCooldown(data.freePoolCooldown);
        }
        setRoutines(Array.isArray(data.existingHevyRoutines) ? data.existingHevyRoutines : []);
        setFolders(Array.isArray(data.existingHevyFolders) ? data.existingHevyFolders : []);
        if (typeof data.mobileVaultToken === "string" && data.mobileVaultToken) {
          setVaultToken(data.mobileVaultToken);
          await writeSecureItem(SECURE_VAULT_KEY, data.mobileVaultToken);
        }
      } catch {
        setIsOnline(false);
      }
    },
    [buildHeaders]
  );

  const applyWorkout = useCallback(
    (nextExtract: VideoExtract, nextPlan: CompiledPlan, nextAiSource?: AiSource | null) => {
      setExtract(nextExtract);
      setPlan(nextPlan);
      setAiSource(nextAiSource ?? null);
      setSavedReceipt(null);
      setShowAdaptationDetails(false);
      setSocialRescue(null);
      setShowRackGymPicker(false);
      setSlotOverrides({});
      setSkipAdaptSlots([]);
      setCustomExTitles({});
      setExpandedSlotIdx(null);
      setSwapOpenSlotIdx(null);
      setEditingSlotIdx(null);
      setTitleTouched(false);
      setWorkoutTitle(cleanArrows(nextPlan.hevyPostRoutinePayload.routine.title));
      setTimeout(() => {
        scrollRef.current?.scrollTo({
          y: Math.max(0, rackCardYRef.current - 12),
          animated: true
        });
      }, 120);
    },
    []
  );

  const handleLoadSampleChip = useCallback(
    async (chip: { id: string; label: string; url: string }, targetGym: GymProfile) => {
      setUrlInput(chip.url);
      setSocialRescue(null);
      setToast(null);
      if (!isOnline) {
        const offline = buildMobileOfflineFallback({ sampleId: chip.id, gym: targetGym });
        applyWorkout(offline.extract, offline.plan, offline.aiSource);
        return;
      }
      startBusyStages("plan");
      try {
        const res = await requestWithTimeout(
          `${API_BASE}/api/video/extract`,
          {
            method: "POST",
            headers: buildHeaders(true),
            body: JSON.stringify({
              sampleId: chip.id,
              gymProfile: targetGym,
              useShortNames: true
            })
          },
          20000
        );
        const data = await res.json();
        if (!res.ok || !data.plan || !data.extract) {
          const offline = buildMobileOfflineFallback({ sampleId: chip.id, gym: targetGym });
          applyWorkout(offline.extract, offline.plan, offline.aiSource);
          return;
        }
        applyWorkout(data.extract, data.plan, data.aiSource ?? "sample_cache");
      } catch {
        if (abortReasonRef.current === "user") return;
        const offline = buildMobileOfflineFallback({ sampleId: chip.id, gym: targetGym });
        applyWorkout(offline.extract, offline.plan, offline.aiSource);
      } finally {
        clearStageTimers();
        setBusyText(null);
      }
    },
    [applyWorkout, buildHeaders, clearStageTimers, isOnline, requestWithTimeout, startBusyStages]
  );

  const runUrlImport = useCallback(
    async (rawUrl: string, targetGym: GymProfile) => {
      if (!isValidVideoUrl(rawUrl)) {
        setToast({
          kind: "err",
          text: "Enter a YouTube, Shorts, Instagram Reel, or TikTok link."
        });
        return;
      }
      setToast(null);
      setSocialRescue(null);
      startBusyStages("video");
      try {
        const res = await requestWithTimeout(
          `${API_BASE}/api/video/extract`,
          {
            method: "POST",
            headers: buildHeaders(true),
            body: JSON.stringify({
              url: rawUrl.trim(),
              gymProfile: targetGym,
              useShortNames: true
            })
          },
          95000
        );
        const data = await res.json();
        if (data.status === "NEEDS_CLIP_UPLOAD") {
          if (typeof data.captionHint === "string" && data.captionHint.trim()) {
            setTextInput(data.captionHint.trim());
          }
          setSocialRescue({
            platform: data.platform === "tiktok" ? "tiktok" : "instagram_reel",
            captionHint: data.captionHint ?? null
          });
          return;
        }
        if (!res.ok || !data.plan || !data.extract) {
          showMappedError({
            status: res.status,
            reasonCode: data.reasonCode,
            rawMessage: data.error ?? "Could not import link.",
            retryFn: res.status >= 500 ? () => void runUrlImport(rawUrl, targetGym) : null,
            allowPasteTextFallback: true
          });
          return;
        }
        applyWorkout(data.extract, data.plan, data.aiSource ?? null);
        if (typeof data.fallbackNotice === "string" && data.fallbackNotice) {
          setToast({
            kind: "ok",
            text: data.fallbackNotice,
            openSettings: true
          });
        }
      } catch {
        if (abortReasonRef.current === "user") return;
        if (abortReasonRef.current === "timeout") {
          setShowTextBox(true);
          showMappedError({
            status: 408,
            rawMessage: "Video took over 95s — paste the workout text or tap Retry.",
            retryFn: () => void runUrlImport(rawUrl, targetGym),
            allowPasteTextFallback: true
          });
          return;
        }
        setIsOnline(false);
        showMappedError({
          isOfflineErr: true,
          retryFn: () => void runUrlImport(rawUrl, targetGym)
        });
      } finally {
        clearStageTimers();
        setBusyText(null);
      }
    },
    [
      applyWorkout,
      buildHeaders,
      clearStageTimers,
      requestWithTimeout,
      showMappedError,
      startBusyStages
    ]
  );

  const extractClipAsset = useCallback(
    async (clip: SelectedClipAsset, targetGym: GymProfile) => {
      if (keyMode === "off" && !textInput.trim()) {
        setToast({
          kind: "err",
          text: "Video file analysis needs AI access — enable Shared (free) or add your key in Settings (⚙).",
          openSettings: true
        });
        return;
      }
      setToast(null);
      startBusyStages("video");
      try {
        const form = new FormData();
        form.append("file", {
          uri: clip.uri,
          name: clip.fileName,
          type: clip.mimeType
        } as unknown as Blob);
        form.append("gymProfile", JSON.stringify(targetGym));
        if (textInput.trim()) form.append("captionHint", textInput.trim());
        if (socialRescue) form.append("sourcePlatform", socialRescue.platform);

        const res = await requestWithTimeout(
          `${API_BASE}/api/video/extract`,
          {
            method: "POST",
            headers: buildHeaders(false),
            body: form
          },
          95000
        );
        const data = await res.json();
        if (!res.ok || !data.plan || !data.extract) {
          showMappedError({
            status: res.status,
            reasonCode: data.reasonCode,
            rawMessage: data.error ?? "Could not analyze video.",
            retryFn: res.status >= 500 ? () => void extractClipAsset(clip, targetGym) : null,
            allowPasteTextFallback: true
          });
          return;
        }
        applyWorkout(data.extract, data.plan, data.aiSource ?? null);
        setSelectedClip(null);
      } catch {
        if (abortReasonRef.current === "user") return;
        showMappedError({
          status: abortReasonRef.current === "timeout" ? 408 : 503,
          rawMessage:
            abortReasonRef.current === "timeout"
              ? "Video upload timed out — try a shorter clip or paste the caption."
              : "Upload interrupted.",
          retryFn: () => void extractClipAsset(clip, targetGym),
          allowPasteTextFallback: true
        });
      } finally {
        clearStageTimers();
        setBusyText(null);
      }
    },
    [
      applyWorkout,
      buildHeaders,
      clearStageTimers,
      keyMode,
      requestWithTimeout,
      showMappedError,
      socialRescue,
      startBusyStages,
      textInput
    ]
  );

  const consumeIncomingUrl = useCallback(
    async (incomingUrl: string | null) => {
      if (!incomingUrl) return;
      const trimmed = incomingUrl.trim();
      if (trimmed.startsWith("content://") || trimmed.startsWith("file://")) {
        setShareIntentSeen(true);
        void persistLocal({ shareIntentSeen: true });
        const clip: SelectedClipAsset = {
          uri: trimmed,
          fileName: "shared-workout.mp4",
          mimeType: "video/mp4"
        };
        setActiveTab("import");
        setSourceMode("link");
        setSelectedClip(clip);
        await extractClipAsset(clip, activeGym);
        return;
      }
      if (isValidVideoUrl(trimmed)) {
        setShareIntentSeen(true);
        void persistLocal({ shareIntentSeen: true });
        setActiveTab("import");
        setSourceMode("link");
        setUrlInput(trimmed);
        await runUrlImport(trimmed, activeGym);
        return;
      }
      try {
        const parsed = new URL(trimmed);
        const status = parsed.searchParams.get("hevy");
        const vault = parsed.searchParams.get("vault");
        const username = parsed.searchParams.get("username");
        const vParam = parsed.searchParams.get("v")?.trim() ?? "";
        const sharedUrl =
          parsed.searchParams.get("sharedUrl") ||
          (/^[A-Za-z0-9_-]{11}$/.test(vParam)
            ? `https://www.youtube.com/watch?v=${vParam}`
            : null);
        const sharedVideoUri = parsed.searchParams.get("videoUri");
        if (status === "connected" && vault) {
          setVaultToken(vault);
          await writeSecureItem(SECURE_VAULT_KEY, vault);
          if (username) {
            setHevyConnected(true);
            setHevyUsername(username);
          }
          await refreshSession(vault);
          setToast({ kind: "ok", text: `Connected${username ? ` as @${username}` : ""}` });
          let hasDraft = Boolean(plan && extract);
          if (!hasDraft) {
            try {
              const rawDraft = await AsyncStorage.getItem(MOBILE_DRAFT_KEY);
              if (rawDraft) {
                const d: PersistedMobileDraft = JSON.parse(rawDraft);
                if (
                  shouldRestorePersistedDraft({
                    draft: d,
                    isReturningFromOAuth: true
                  })
                ) {
                  setExtract(d.extract);
                  setPlan(d.plan);
                  setAiSource(d.aiSource ?? null);
                  setWorkoutTitle(
                    d.workoutTitle || cleanArrows(d.plan.hevyPostRoutinePayload.routine.title)
                  );
                  setTitleTouched(Boolean(d.titleTouched));
                  setSlotOverrides(d.slotOverrides ?? {});
                  setSkipAdaptSlots(Array.isArray(d.skipAdaptSlots) ? d.skipAdaptSlots : []);
                  setCustomExTitles(d.customExTitles ?? {});
                  hasDraft = true;
                }
              }
            } catch {
              // Ignore malformed draft
            }
          }
          if (hasDraft) {
            setSyncMode("create");
            setShowReplaceOption(false);
            setShowSaveModal(true);
          }
        } else if (status && status !== "connected") {
          setToast({ kind: "err", text: `Sign-in failed (${status})` });
        }
        if (sharedVideoUri) {
          setShareIntentSeen(true);
          void persistLocal({ shareIntentSeen: true });
          const clip: SelectedClipAsset = {
            uri: sharedVideoUri,
            fileName: "shared-workout.mp4",
            mimeType: "video/mp4"
          };
          setActiveTab("import");
          setSourceMode("link");
          setSelectedClip(clip);
          await extractClipAsset(clip, activeGym);
        } else if (sharedUrl && isValidVideoUrl(sharedUrl)) {
          setShareIntentSeen(true);
          void persistLocal({ shareIntentSeen: true });
          setActiveTab("import");
          setSourceMode("link");
          setUrlInput(sharedUrl);
          await runUrlImport(sharedUrl, activeGym);
        }
      } catch {
        // Ignore non-URL intents
      }
    },
    [activeGym, extract, extractClipAsset, plan, refreshSession, runUrlImport]
  );

  useEffect(() => {
    void (async () => {
      try {
        const [savedRaw, savedDraftRaw, savedVault, savedByok, initialUrl] = await Promise.all([
          AsyncStorage.getItem(STORAGE_KEY),
          AsyncStorage.getItem(MOBILE_DRAFT_KEY),
          readSecureItem(SECURE_VAULT_KEY),
          readSecureItem(SECURE_BYOK_KEY),
          Linking.getInitialURL().catch(() => null)
        ]);
        const isOAuthLaunch = Boolean(initialUrl && initialUrl.includes("hevy=connected"));
        if (savedDraftRaw) {
          try {
            const d: PersistedMobileDraft = JSON.parse(savedDraftRaw);
            if (
              shouldRestorePersistedDraft({
                draft: d,
                isReturningFromOAuth: isOAuthLaunch
              })
            ) {
              setExtract(d.extract);
              setPlan(d.plan);
              setAiSource(d.aiSource ?? null);
              setWorkoutTitle(
                d.workoutTitle || cleanArrows(d.plan.hevyPostRoutinePayload.routine.title)
              );
              setTitleTouched(Boolean(d.titleTouched));
              setSlotOverrides(d.slotOverrides ?? {});
              setSkipAdaptSlots(Array.isArray(d.skipAdaptSlots) ? d.skipAdaptSlots : []);
              setCustomExTitles(d.customExTitles ?? {});
            } else {
              await AsyncStorage.removeItem(MOBILE_DRAFT_KEY);
            }
          } catch {
            await AsyncStorage.removeItem(MOBILE_DRAFT_KEY).catch(() => undefined);
          }
        }

        const deviceLocale =
          typeof Intl !== "undefined" ? Intl.DateTimeFormat().resolvedOptions().locale : "en-US";
        const localeUnit = inferDefaultUnitSystemFromLocale(deviceLocale);
        let hasSavedGyms = false;
        let savedModeFromStorage: string | null = null;

        if (savedRaw) {
          const parsed: PersistedState = JSON.parse(savedRaw);
          if (parsed.themeOverride) setThemeOverride(parsed.themeOverride);
          if (typeof parsed.tipDismissed === "boolean") setTipDismissed(parsed.tipDismissed);
          if (parsed.aiKeyMode) savedModeFromStorage = parsed.aiKeyMode;
          if (parsed.gymConfirmedAt) setGymConfirmedAt(parsed.gymConfirmedAt);
          if (parsed.shareIntentSeen) setShareIntentSeen(true);
          if (Array.isArray(parsed.gyms) && parsed.gyms.length > 0) {
            hasSavedGyms = true;
            const clean = sanitizeGymList(parsed.gyms);
            setGyms(clean);
            const chosen = clean.find((g) => g.id === parsed.activeGymId) ?? clean[0]!;
            setActiveGymId(chosen.id);
          }
        }

        if (!hasSavedGyms) {
          const localeDefaultGym = convertGymUnitSystem(DEFAULT_MY_GYM, localeUnit);
          setGyms([localeDefaultGym]);
          setActiveGymId(localeDefaultGym.id);
        }

        const repaired = repairAiKeyModeOnBoot(savedModeFromStorage, savedByok);
        setKeyMode(repaired.mode);
        if (repaired.repairedFromEmptyMine) {
          setKeyRepairedHint(true);
          await persistLocal({ aiKeyMode: "free_pool" });
        }

        if (savedByok) {
          setByokKey(savedByok);
          setByokDraft(savedByok);
        }
        if (savedVault) setVaultToken(savedVault);
        await refreshSession(savedVault);
        if (initialUrl) {
          await consumeIncomingUrl(initialUrl);
        }
      } catch {
        // Continue cleanly
      }
    })();
  }, []);

  useEffect(() => {
    const sub = Linking.addEventListener("url", (ev) => {
      void consumeIncomingUrl(ev.url);
    });
    return () => sub.remove();
  }, [consumeIncomingUrl]);

  const handleConnectHevy = async () => {
    setToast(null);
    const returnUrl = Linking.createURL("oauth");
    const startUrl = `${API_BASE}/api/hevy/oauth/start?mobile_redirect=${encodeURIComponent(returnUrl)}`;
    try {
      const result = await WebBrowser.openAuthSessionAsync(startUrl, returnUrl);
      if (result.type === "success" && result.url) {
        await consumeIncomingUrl(result.url);
      }
    } catch {
      await RNLinking.openURL(startUrl);
    }
  };

  const handleSignOut = async () => {
    const activeVault = vaultToken;
    if (activeVault) {
      fetch(`${API_BASE}/api/hevy/oauth/disconnect`, {
        method: "POST",
        headers: buildHeaders(false, activeVault)
      }).catch(() => undefined);
    }
    setVaultToken(null);
    setHevyConnected(false);
    setHevyUsername(null);
    setRoutines([]);
    setFolders([]);
    await writeSecureItem(SECURE_VAULT_KEY, null);
    setToast({ kind: "ok", text: "Signed out" });
  };

  const handleCheckKey = async () => {
    const trimmed = byokDraft.trim();
    if (!trimmed) {
      setKeyCheckState({ status: "invalid", message: "Paste your AIza... key first." });
      return;
    }
    setKeyCheckState({ status: "checking" });
    try {
      const res = await requestWithTimeout(`${API_BASE}/api/gemini/validate-key`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ apiKey: trimmed })
      });
      const data = await res.json();
      if (data.ok || data.status === "ok") {
        setByokKey(trimmed);
        setKeyMode("mine");
        await writeSecureItem(SECURE_BYOK_KEY, trimmed);
        await persistLocal({ aiKeyMode: "mine" });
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
      targetExtract: VideoExtract | null,
      targetGym: GymProfile,
      overrides: Record<number, "CUSTOM_MINT" | "NATIVE_FALLBACK">,
      titles: Record<number, string>,
      skipSlots: number[] = skipAdaptSlots,
      keepEditedTitle = titleTouched,
      currentTitle = workoutTitle
    ) => {
      if (!targetExtract) return;
      const applyOfflineRecompile = () => {
        const offline = buildMobileOfflineFallback({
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
        const res = await requestWithTimeout(`${API_BASE}/api/routines/compile`, {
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
        const data = await res.json();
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
    [buildHeaders, isOnline, requestWithTimeout, skipAdaptSlots, titleTouched, workoutTitle]
  );

  // Inline Workout Preview Mutators (Sets, Reps/Duration, Weight, Remove, Add)
  const handleMutateMovement = async (
    slotIdx: number,
    mutator: (m: ExtractedMovementItem) => ExtractedMovementItem
  ) => {
    if (!extract) return;
    setSavedReceipt(null);
    const nextMovements = extract.movements.map((m, idx) =>
      idx === slotIdx ? mutator(m) : m
    );
    const nextExtract: VideoExtract = { ...extract, movements: nextMovements };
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
    const nextExtract: VideoExtract = { ...extract, movements: nextMovements };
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
    const nextExtract: VideoExtract = { ...extract, movements: nextMovements };
    await recompileForGym(nextExtract, activeGym, nextOverrides, nextTitles, nextSkip);
  };

  const handleSelectAlternative = async (
    slotIdx: number,
    alt: MobileRecommendedAlternative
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
    const nextExtract: VideoExtract = { ...extract, movements: nextMovements };
    await recompileForGym(nextExtract, activeGym, nextOverrides, nextTitles, nextSkip);
  };

  const handleAppendMovementLine = async () => {
    if (!extract || !addMoveInput.trim()) return;
    setSavedReceipt(null);
    setToast(null);
    setBusyText("Adding movement...");
    try {
      const res = await requestWithTimeout(`${API_BASE}/api/video/extract`, {
        method: "POST",
        headers: buildHeaders(true),
        body: JSON.stringify({
          textPrompt: addMoveInput.trim(),
          gymProfile: activeGym,
          useShortNames: true
        })
      });
      const data = await res.json();
      if (!res.ok || !data.extract?.movements?.length) {
        setToast({ kind: "err", text: data.error ?? "Could not recognize exercise." });
        return;
      }
      const combined = [...extract.movements, ...data.extract.movements]
        .slice(0, 15)
        .map((m: ExtractedMovementItem, idx: number) => ({ ...m, orderIndex: idx }));
      const nextExtract: VideoExtract = { ...extract, movements: combined };
      setAddMoveInput("");
      setShowAddMoveBar(false);
      await recompileForGym(nextExtract, activeGym, slotOverrides, customExTitles);
    } catch (err) {
      if ((err as { name?: string })?.name === "AbortError") return;
      setToast({ kind: "err", text: "Request timed out or offline." });
    } finally {
      setBusyText(null);
    }
  };

  const handlePasteFromClipboard = async () => {
    try {
      const clip = await Clipboard.getStringAsync();
      if (!clip.trim()) {
        setToast({ kind: "err", text: "Clipboard is empty." });
        return;
      }
      const trimmed = clip.trim();
      setShareIntentSeen(true);
      void persistLocal({ shareIntentSeen: true });
      const urlMatch = trimmed.match(/https?:\/\/[^\s"'<>]+/i);
      if (urlMatch?.[0] && isValidVideoUrl(urlMatch[0])) {
        setUrlInput(urlMatch[0]);
        await runUrlImport(urlMatch[0], activeGym);
      } else {
        setTextInput(trimmed);
        setShowTextBox(true);
      }
    } catch {
      setToast({ kind: "err", text: "Could not read clipboard." });
    }
  };

  const handleImportUrl = async () => {
    await runUrlImport(urlInput, activeGym);
  };

  const handlePickVideo = async () => {
    if (keyMode === "off" && !textInput.trim()) {
      setToast({
        kind: "err",
        text: "Video file import needs AI access — enable Shared (free) or add your key in ⚙.",
        openSettings: true
      });
      return;
    }
    setToast(null);
    const picked = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["videos"],
      quality: 0.8
    });
    if (picked.canceled || !picked.assets?.[0]) return;
    setShareIntentSeen(true);
    void persistLocal({ shareIntentSeen: true });
    const asset = picked.assets[0];
    setSelectedClip({
      uri: asset.uri,
      fileName: asset.fileName || `workout-${Date.now().toString(36)}.mp4`,
      mimeType: asset.mimeType || "video/mp4"
    });
  };

  const handleExtractVideo = async () => {
    if (!selectedClip) return;
    await extractClipAsset(selectedClip, activeGym);
  };

  const handleImportText = async () => {
    if (!textInput.trim()) return;
    setToast(null);
    setBusyText("Building workout...");
    try {
      const res = await requestWithTimeout(`${API_BASE}/api/video/extract`, {
        method: "POST",
        headers: buildHeaders(true),
        body: JSON.stringify({
          textPrompt: textInput.trim(),
          gymProfile: activeGym,
          useShortNames: true
        })
      });
      const data = await res.json();
      if (!res.ok || !data.plan || !data.extract) {
        setToast({ kind: "err", text: data.error ?? "Could not parse text." });
        return;
      }
      applyWorkout(data.extract, data.plan, data.aiSource ?? "parsed_text");
      setShowTextBox(false);
    } catch (err) {
      if ((err as { name?: string })?.name === "AbortError") return;
      setToast({ kind: "err", text: "Request timed out or offline." });
    } finally {
      setBusyText(null);
    }
  };

  const handleGenerateWorkout = async () => {
    setToast(null);
    if (!isOnline) {
      const offline = buildMobileOfflineFallback({
        focus,
        durationMinutes: duration,
        gym: activeGym
      });
      applyWorkout(offline.extract, offline.plan, offline.aiSource);
      return;
    }
    startBusyStages("plan");
    try {
      const res = await requestWithTimeout(`${API_BASE}/api/routines/plan`, {
        method: "POST",
        headers: buildHeaders(true),
        body: JSON.stringify({
          gymProfile: activeGym,
          focus,
          durationMinutes: duration,
          useShortNames: true
        })
      });
      const data = await res.json();
      if (!res.ok || !data.plan || !data.extract) {
        const offline = buildMobileOfflineFallback({
          focus,
          durationMinutes: duration,
          gym: activeGym
        });
        applyWorkout(offline.extract, offline.plan, offline.aiSource);
        return;
      }
      applyWorkout(data.extract, data.plan, data.aiSource ?? "parsed_text");
    } catch {
      if (abortReasonRef.current === "user") return;
      const offline = buildMobileOfflineFallback({
        focus,
        durationMinutes: duration,
        gym: activeGym
      });
      applyWorkout(offline.extract, offline.plan, offline.aiSource);
    } finally {
      clearStageTimers();
      setBusyText(null);
    }
  };

  const handleSaveToHevy = async () => {
    if (!extract || !plan) return;
    if ((syncMode === "append" || syncMode === "replace") && !targetRoutineId) {
      setToast({ kind: "err", text: "Select a routine first." });
      return;
    }
    setShowSaveModal(false);
    setToast(null);
    const pendingCustoms = plan.newCustomMintCount ?? 0;
    setBusyText(
      pendingCustoms > 0
        ? `Creating ${pendingCustoms} exercise${pendingCustoms === 1 ? "" : "s"} · Saving routine...`
        : "Saving routine to Hevy..."
    );
    try {
      const title = workoutTitle.trim() || plan.hevyPostRoutinePayload.routine.title;
      const res = await requestWithTimeout(
        `${API_BASE}/api/hevy/routines/sync`,
        {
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
            requireLiveAuth: hevyConnected,
            folderChoice:
              syncMode === "create"
                ? {
                    mode: folderMode,
                    folderId: folderMode === "existing" ? selectedFolderId : null,
                    newFolderTitle: folderMode === "new" ? newFolderTitle.trim() || "Workouts" : null
                  }
                : undefined
          })
        },
        45000
      );
      const data = await res.json();
      if (res.status === 401 || data.reasonCode === "HEVY_AUTH_EXPIRED") {
        await persistDraft({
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
        showMappedError({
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
        const list: ExistingHevyRoutine[] = Array.isArray(data.existingRoutines)
          ? data.existingRoutines
          : routines;
        setRoutines(list);
        const firstSafe = list.find((r) => !isProtectedRoutine(r));
        setShowReplaceOption(true);
        setSyncMode("append");
        setTargetRoutineId(firstSafe?.id ?? list[0]?.id ?? null);
        setShowSaveModal(true);
        setToast({
          kind: "err",
          text: "Hevy Free limit (4 routines) — add to an existing routine or replace one."
        });
        return;
      }
      if (!res.ok) {
        showMappedError({
          status: res.status,
          reasonCode: data.reasonCode,
          rawMessage: data.error ?? "Save failed.",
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
      await persistDraft(null);
      await refreshSession();
      setToast({
        kind: "ok",
        text: data.message ?? `Saved "${title}" to Hevy`,
        undoSnapshot: data.backupSnapshot,
        openHevy: true
      });
    } catch {
      if (abortReasonRef.current === "user") return;
      showMappedError({
        status: 503,
        rawMessage: "Connection error saving to Hevy.",
        retryFn: () => void handleSaveToHevy()
      });
    } finally {
      setBusyText(null);
    }
  };

  const handleUndo = async (snap: SnapshotItem) => {
    setToast(null);
    setBusyText("Restoring previous routine...");
    try {
      const res = await requestWithTimeout(`${API_BASE}/api/hevy/routines/undo`, {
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
      const data = await res.json();
      if (!res.ok) {
        showMappedError({
          status: res.status,
          reasonCode: data.reasonCode,
          rawMessage: data.error ?? "Restore failed.",
          retryFn: () => void handleUndo(snap)
        });
        return;
      }
      setSavedReceipt(null);
      await refreshSession();
      setToast({ kind: "ok", text: cleanArrows(data.summary ?? "Restored previous routine.") });
    } catch {
      if (abortReasonRef.current === "user") return;
      showMappedError({
        status: 503,
        rawMessage: "Connection error restoring backup.",
        retryFn: () => void handleUndo(snap)
      });
    } finally {
      setBusyText(null);
    }
  };

  const handleRenameRoutine = async (routineId: string) => {
    const clean = routineNameDraft.trim();
    if (!clean) return;
    setRenamingRoutineId(null);
    setToast(null);
    setBusyText("Renaming...");
    try {
      const res = await requestWithTimeout(`${API_BASE}/api/hevy/routines/rename`, {
        method: "POST",
        headers: buildHeaders(true),
        body: JSON.stringify({ routineId, newTitle: clean })
      });
      const data = await res.json();
      if (!res.ok) {
        showMappedError({
          status: res.status,
          reasonCode: data.reasonCode,
          rawMessage: data.error ?? "Rename failed.",
          retryFn: () => void handleRenameRoutine(routineId)
        });
        return;
      }
      await refreshSession();
      setToast({
        kind: "ok",
        text: data.message ?? `Renamed to "${clean}"`,
        undoSnapshot: data.backupSnapshot
      });
    } catch {
      if (abortReasonRef.current === "user") return;
      showMappedError({
        status: 503,
        rawMessage: "Connection error renaming routine.",
        retryFn: () => void handleRenameRoutine(routineId)
      });
    } finally {
      setBusyText(null);
    }
  };

  const handleCreateFolder = async () => {
    const clean = createFolderDraft.trim();
    if (!clean) return;
    setToast(null);
    setBusyText("Creating folder...");
    try {
      const res = await requestWithTimeout(`${API_BASE}/api/hevy/folders`, {
        method: "POST",
        headers: buildHeaders(true),
        body: JSON.stringify({ title: clean })
      });
      const data = await res.json();
      if (!res.ok) {
        showMappedError({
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
      setToast({ kind: "ok", text: data.message ?? `Created folder "${clean}"` });
    } catch {
      if (abortReasonRef.current === "user") return;
      showMappedError({
        status: 503,
        rawMessage: "Connection error creating folder.",
        retryFn: () => void handleCreateFolder()
      });
    } finally {
      setBusyText(null);
    }
  };

  const handleRemoveRoutineExercise = async (routineId: string, exerciseIdx: number) => {
    setToast(null);
    setBusyText("Updating routine...");
    try {
      const res = await requestWithTimeout(`${API_BASE}/api/hevy/routines/edit`, {
        method: "POST",
        headers: buildHeaders(true),
        body: JSON.stringify({ routineId, removeExerciseIndex: exerciseIdx })
      });
      const data = await res.json();
      if (!res.ok) {
        showMappedError({
          status: res.status,
          reasonCode: data.reasonCode,
          rawMessage: data.error ?? "Could not update routine."
        });
        return;
      }
      await refreshSession();
      setToast({
        kind: "ok",
        text: data.message ?? "Updated routine in Hevy",
        undoSnapshot: data.backupSnapshot
      });
    } catch {
      if (abortReasonRef.current === "user") return;
      showMappedError({
        status: 503,
        rawMessage: "Connection error updating routine.",
        retryFn: () => void handleRemoveRoutineExercise(routineId, exerciseIdx)
      });
    } finally {
      setBusyText(null);
    }
  };

  const handleReorderRoutineExercise = async (
    routineId: string,
    fromIdx: number,
    toIdx: number
  ) => {
    setToast(null);
    setBusyText("Reordering routine...");
    try {
      const res = await requestWithTimeout(`${API_BASE}/api/hevy/routines/edit`, {
        method: "POST",
        headers: buildHeaders(true),
        body: JSON.stringify({ routineId, moveFromIndex: fromIdx, moveToIndex: toIdx })
      });
      const data = await res.json();
      if (!res.ok) {
        showMappedError({
          status: res.status,
          reasonCode: data.reasonCode,
          rawMessage: data.error ?? "Could not reorder routine."
        });
        return;
      }
      await refreshSession();
      setToast({
        kind: "ok",
        text: data.message ?? "Reordered routine in Hevy",
        undoSnapshot: data.backupSnapshot
      });
    } catch {
      if (abortReasonRef.current === "user") return;
      showMappedError({
        status: 503,
        rawMessage: "Connection error reordering routine.",
        retryFn: () => void handleReorderRoutineExercise(routineId, fromIdx, toIdx)
      });
    } finally {
      setBusyText(null);
    }
  };

  const handleAdaptExistingRoutine = async (routineId: string) => {
    setToast(null);
    setBusyText(`Adapting routine for ${activeGym.name}...`);
    try {
      const res = await requestWithTimeout(`${API_BASE}/api/hevy/routines/adapt`, {
        method: "POST",
        headers: buildHeaders(true),
        body: JSON.stringify({ routineId, gymProfile: activeGym })
      });
      const data = await res.json();
      if (!res.ok || !data.extract || !data.plan) {
        showMappedError({
          status: res.status,
          reasonCode: data.reasonCode,
          rawMessage: data.error ?? "Could not adapt routine."
        });
        return;
      }
      setActiveTab("import");
      applyWorkout(data.extract, data.plan, data.aiSource ?? "parsed_text");
      setToast({
        kind: "ok",
        text: `Adapted for ${activeGym.name} — review swaps & Save to Hevy.`
      });
    } catch {
      if (abortReasonRef.current === "user") return;
      showMappedError({
        status: 503,
        rawMessage: "Connection error adapting routine.",
        retryFn: () => void handleAdaptExistingRoutine(routineId)
      });
    } finally {
      setBusyText(null);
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
    await persistLocal({
      gyms: next,
      activeGymId: updated.id,
      ...(markConfirmed ? { gymConfirmedAt: confirmedIso } : {})
    });
    await recompileForGym(extract, updated, slotOverrides, customExTitles);
    fetch(`${API_BASE}/api/gyms/scan`, {
      method: "POST",
      headers: buildHeaders(true),
      body: JSON.stringify({ saveCustomGym: updated })
    }).catch(() => undefined);
  };

  const handleApplyQuickPreset = async (opt: QuickGymPresetOption) => {
    const existing = gyms.find((g) => g.name.trim().toLowerCase() === opt.gymName.toLowerCase());
    if (existing) {
      await saveGymUpdate(convertGymUnitSystem(existing, activeGym.unitSystem), true);
      return;
    }
    const tpl = opt.presetKey === "commercial" ? {} : QUICK_GYM_TEMPLATES[opt.presetKey];
    const reuseDefault = gyms.length === 1 && gyms[0]?.id === "my-gym-default";
    const built: GymProfile = convertGymUnitSystem(
      {
        ...DEFAULT_MY_GYM,
        ...tpl,
        id: reuseDefault ? "my-gym-default" : `gym-${opt.id}`,
        name: opt.gymName,
        source: "preset"
      },
      activeGym.unitSystem
    );
    await saveGymUpdate(built, true);
  };

  const handleAddOrSelectGym = async (rawName: string, preset?: "office" | "hotel" | "home") => {
    const clean = rawName.trim();
    if (!clean) return;
    const existing = gyms.find((g) => g.name.trim().toLowerCase() === clean.toLowerCase());
    if (existing) {
      setActiveGymId(existing.id);
      setShowAddGym(false);
      setNewGymName("");
      await persistLocal({ activeGymId: existing.id });
      await recompileForGym(extract, existing, slotOverrides, customExTitles);
      return;
    }
    const tpl = preset ? QUICK_GYM_TEMPLATES[preset] : {};
    const created: GymProfile = convertGymUnitSystem(
      {
        ...DEFAULT_MY_GYM,
        ...tpl,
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
    await persistLocal({ gyms: remaining, activeGymId: nextActive.id });
    await recompileForGym(extract, nextActive, slotOverrides, customExTitles);
  };

  // Multi-Photo Gym Equipment Scanner (Camera or Photo Library, up to 6 photos)
  const handleAddGymPhotosFromLibrary = async () => {
    const slotsLeft = Math.max(0, 6 - scanPhotos.length);
    if (slotsLeft === 0) {
      setToast({ kind: "err", text: "Up to 6 photos per scan." });
      return;
    }
    try {
      const picked = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        allowsMultipleSelection: true,
        selectionLimit: slotsLeft,
        base64: true,
        quality: 0.35
      });
      if (picked.canceled || !picked.assets?.length) return;
      const added: MobileScanPhoto[] = [];
      for (const a of picked.assets) {
        if (!a.base64) continue;
        added.push({
          id: `ph-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
          uri: a.uri,
          base64Data: a.base64,
          mimeType: a.mimeType || "image/jpeg"
        });
      }
      setScanPhotos((prev) => [...prev, ...added].slice(0, 6));
    } catch {
      setToast({ kind: "err", text: "Could not open photo library." });
    }
  };

  const handleCaptureGymPhotoCamera = async () => {
    if (scanPhotos.length >= 6) {
      setToast({ kind: "err", text: "Up to 6 photos per scan." });
      return;
    }
    try {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        setToast({ kind: "err", text: "Camera permission required to take gym photos." });
        return;
      }
      const shot = await ImagePicker.launchCameraAsync({
        mediaTypes: ["images"],
        base64: true,
        quality: 0.35
      });
      if (shot.canceled || !shot.assets?.[0]?.base64) return;
      const a = shot.assets[0];
      setScanPhotos((prev) =>
        [
          ...prev,
          {
            id: `cam-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
            uri: a.uri,
            base64Data: a.base64!,
            mimeType: a.mimeType || "image/jpeg"
          }
        ].slice(0, 6)
      );
    } catch {
      setToast({ kind: "err", text: "Camera unavailable on this device — pick photos from library." });
    }
  };

  const handleAnalyzeGymPhotos = async () => {
    if (scanPhotos.length === 0) return;
    if (keyMode === "off") {
      setToast({
        kind: "err",
        text: "Scan needs AI access — enable Shared (free) or add your key in Settings (⚙).",
        openSettings: true
      });
      return;
    }
    setToast(null);
    startBusyStages("scan");
    try {
      const res = await requestWithTimeout(
        `${API_BASE}/api/gyms/scan`,
        {
          method: "POST",
          headers: buildHeaders(true),
          body: JSON.stringify({
            photos: scanPhotos.map((p) => ({
              base64Data: p.base64Data,
              mimeType: p.mimeType
            })),
            gymName: activeGym.name,
            unitSystem: activeGym.unitSystem,
            previewOnly: true
          })
        },
        95000
      );
      const data = await res.json();
      if (!res.ok || !data.gym) {
        showMappedError({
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
        missingLabels: Array.isArray(data.missingLabels) ? data.missingLabels : [],
        saveAsNewOpen: false,
        newGymTitle: "Scanned Gym"
      });
      setScanPhotos([]);
      setShowGymScanPanel(false);
    } catch {
      if (abortReasonRef.current === "user") return;
      showMappedError({
        status: abortReasonRef.current === "timeout" ? 408 : 503,
        rawMessage:
          abortReasonRef.current === "timeout"
            ? "Scan timed out — try 2–3 clearer photos or toggle stations below."
            : "Connection interrupted while scanning photos.",
        retryFn: () => void handleAnalyzeGymPhotos()
      });
    } finally {
      clearStageTimers();
      setBusyText(null);
    }
  };

  const handleCommitScannedGym = async (asNew: boolean) => {
    if (!scanPreview) return;
    if (asNew) {
      const cleanName = scanPreview.newGymTitle.trim();
      if (!cleanName) return;
      const dup = gyms.some((g) => g.name.trim().toLowerCase() === cleanName.toLowerCase());
      if (dup) {
        setToast({ kind: "err", text: "A gym with that name already exists." });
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
      setToast({ kind: "ok", text: `Saved "${created.name}"` });
    } else {
      const updated: GymProfile = {
        ...scanPreview.draftGym,
        id: activeGym.id,
        name: activeGym.name
      };
      setScanPreview(null);
      await saveGymUpdate(updated);
      setToast({ kind: "ok", text: `Updated "${updated.name}"` });
    }
  };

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
    () =>
      plan
        ? summarizeGymAdaptations({
            gymProfileName: plan.gymProfileName ?? activeGym.name,
            slots: plan.slots
          })
        : null,
    [activeGym.name, plan]
  );
  const setupChecklist = useMemo(
    () =>
      resolveSetupChecklist({
        isConnected: hevyConnected,
        gymConfirmedAt,
        keyMode,
        hasPersonalKey: Boolean(byokKey.trim()),
        keyCheckStatus: keyCheckState.status,
        serverGeminiConfigured,
        freePoolCooldown,
        isNativeShareTargetApp: Platform.OS === "android",
        hasReceivedShareIntent: shareIntentSeen
      }),
    [
      byokKey,
      freePoolCooldown,
      gymConfirmedAt,
      hevyConnected,
      keyCheckState.status,
      keyMode,
      serverGeminiConfigured,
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
      newCustomCount: plan.newCustomMintCount ?? 0,
      existingCustomCount: plan.existingCustomCount ?? 0,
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
    <View style={[styles.safe, { backgroundColor: colors.bg }]}>
      <StatusBar style={isDark ? "light" : "dark"} />

      {/* Edge-to-Edge Top Bar */}
      <View
        style={[
          styles.topBar,
          {
            backgroundColor: colors.card,
            borderBottomColor: colors.border,
            paddingTop: Math.max(insets.top, 8) + 4
          }
        ]}
      >
        <View style={styles.brandRow}>
          <View style={[styles.brandMark, { backgroundColor: colors.accent }]}>
            <Text style={styles.brandMarkText}>R2R</Text>
          </View>
          <Text style={[styles.brandName, { color: colors.ink }]}>ReelToRack</Text>
        </View>

        <View style={styles.topActions}>
          <View style={styles.settingsBtnWrap}>
            <Pressable
              testID="settings-btn"
              accessibilityLabel="Settings"
              onPress={() => {
                setByokDraft(byokKey);
                setKeyCheckState({ status: "idle" });
                setSettingsTab("prefs");
                setShowSettingsModal(true);
              }}
              style={[styles.circleBtn, { backgroundColor: colors.tile, borderColor: colors.border }]}
            >
              <Svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke={colors.ink} strokeWidth={2}>
                <Circle cx={12} cy={12} r={3} />
                <Path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
              </Svg>
            </Pressable>
            {hevyConnected && (
              <View
                style={[
                  styles.settingsDot,
                  { backgroundColor: colors.ok, borderColor: colors.card }
                ]}
              />
            )}
          </View>
        </View>
      </View>

      {/* Offline Status Strip */}
      {!isOnline && (
        <View
          style={[
            styles.toastBar,
            { backgroundColor: colors.warnBg, borderColor: colors.warnBorder }
          ]}
        >
          <Text style={[styles.toastText, { color: colors.warn }]}>
            Offline — sample workouts &amp; Build Plan still work locally.
          </Text>
          <Pressable
            testID="offline-retry-btn"
            onPress={() => void refreshSession()}
            style={[
              styles.pillChip,
              { height: 28, backgroundColor: colors.card, borderColor: colors.warnBorder }
            ]}
          >
            <Text style={[styles.pillText, { color: colors.warn }]}>Retry</Text>
          </Pressable>
        </View>
      )}

      {/* Single Minimal Toast */}
      {busyText ? (
        <View style={[styles.toastBar, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <ActivityIndicator size="small" color={colors.accent} />
          <Text style={[styles.toastText, { color: colors.ink }]}>{busyText}</Text>
          <Pressable
            testID="cancel-busy-btn"
            onPress={cancelBusyRequest}
            style={[
              styles.pillChip,
              { height: 30, backgroundColor: colors.tile, borderColor: colors.border }
            ]}
          >
            <Text style={[styles.pillText, { color: colors.ink }]}>Cancel</Text>
          </Pressable>
        </View>
      ) : toast ? (
        <View
          testID="toast-banner"
          style={[
            styles.toastBar,
            {
              backgroundColor: toast.kind === "ok" ? colors.okBg : colors.errBg,
              borderColor: toast.kind === "ok" ? colors.okBorder : colors.errBorder
            }
          ]}
        >
          <Text
            selectable
            style={[styles.toastText, { color: toast.kind === "ok" ? colors.ok : colors.err }]}
            numberOfLines={2}
          >
            {toast.text}
          </Text>
          {toast.recoveryAction === "reconnect_hevy" && (
            <Pressable
              onPress={() => void handleConnectHevy()}
              style={[
                styles.pillChip,
                { height: 30, backgroundColor: colors.accent, borderColor: colors.accent }
              ]}
            >
              <Text style={styles.primaryChipText}>
                {toast.recoveryLabel ?? "Reconnect Hevy"}
              </Text>
            </Pressable>
          )}
          {toast.recoveryAction === "retry" && lastRetryActionRef.current && (
            <Pressable
              onPress={() => {
                const fn = lastRetryActionRef.current;
                if (fn) fn();
              }}
              style={[
                styles.pillChip,
                { height: 30, backgroundColor: colors.accent, borderColor: colors.accent }
              ]}
            >
              <Text style={styles.primaryChipText}>{toast.recoveryLabel ?? "Retry"}</Text>
            </Pressable>
          )}
          {(toast.openSettings || toast.recoveryAction === "open_ai_settings") && (
            <Pressable
              onPress={() => {
                setByokDraft(byokKey);
                setSettingsTab("prefs");
                if (!byokKey.trim()) {
                  setKeyMode("mine");
                  void persistLocal({ aiKeyMode: "mine" });
                }
                setShowSettingsModal(true);
              }}
              style={[styles.pillChip, { height: 30, backgroundColor: colors.card, borderColor: colors.border }]}
            >
              <Text style={[styles.pillText, { color: colors.ink }]}>
                {toast.recoveryLabel ?? "AI access ⚙"}
              </Text>
            </Pressable>
          )}
          {(toast.recoveryAction === "paste_text" || toast.secondaryAction === "paste_text") && (
            <Pressable
              onPress={() => {
                setActiveTab("import");
                setSourceMode("link");
                setShowTextBox(true);
                setToast(null);
              }}
              style={[styles.pillChip, { height: 30, backgroundColor: colors.card, borderColor: colors.border }]}
            >
              <Text style={[styles.pillText, { color: colors.ink }]}>
                {toast.secondaryLabel ?? "Paste text"}
              </Text>
            </Pressable>
          )}
          {toast.undoSnapshot && (
            <Pressable
              onPress={() => void handleUndo(toast.undoSnapshot!)}
              style={[styles.pillChip, { height: 30, backgroundColor: colors.card, borderColor: colors.border }]}
            >
              <Text style={[styles.pillText, { color: colors.ink }]}>Undo</Text>
            </Pressable>
          )}
          {toast.openHevy && (
            <Pressable
              onPress={async () => {
                const can = await RNLinking.canOpenURL("hevy://");
                await RNLinking.openURL(can ? "hevy://" : "https://hevy.com");
              }}
              style={[styles.pillChip, { height: 30, backgroundColor: colors.accent, borderColor: colors.accent }]}
            >
              <Text style={styles.primaryChipText}>Open Hevy</Text>
            </Pressable>
          )}
          <Pressable onPress={() => setToast(null)} hitSlop={8}>
            <Text style={{ fontSize: 18, color: colors.secondary, paddingHorizontal: 4 }}>×</Text>
          </Pressable>
        </View>
      ) : null}

      <ScrollView
        ref={scrollRef}
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
      >
        {/* =============================================================== */}
        {/* TAB 1: IMPORT                                                   */}
        {/* =============================================================== */}
        {activeTab === "import" && (
          <View style={styles.stack}>
            {!tipDismissed && (
              <View style={[styles.tipStrip, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <Text style={{ flex: 1, fontSize: 12.5, color: colors.secondary }}>
                  Paste or share a reel → adapt to your gym → Save to Hevy.
                </Text>
                <Pressable
                  testID="open-setup-guide-btn"
                  onPress={() => {
                    setByokDraft(byokKey);
                    setSettingsTab("guide");
                    setShowSettingsModal(true);
                  }}
                  style={[
                    styles.pillChip,
                    { height: 26, paddingHorizontal: 9, backgroundColor: colors.tile, borderColor: colors.border }
                  ]}
                >
                  <Text style={{ fontSize: 11.5, fontWeight: "600", color: colors.ink }}>
                    Setup guide
                  </Text>
                </Pressable>
                <Pressable
                  testID="dismiss-tip-btn"
                  onPress={() => {
                    setTipDismissed(true);
                    void persistLocal({ tipDismissed: true });
                  }}
                  hitSlop={8}
                >
                  <Text style={{ fontSize: 16, color: colors.muted, paddingHorizontal: 4 }}>×</Text>
                </Pressable>
              </View>
            )}

            <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <View style={[styles.modeSwitch, { backgroundColor: colors.tile }]}>
                <Pressable
                  testID="mode-link"
                  onPress={() => setSourceMode("link")}
                  style={[styles.modeBtn, sourceMode === "link" && { backgroundColor: colors.card }]}
                >
                  <Svg
                    width={14}
                    height={14}
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke={sourceMode === "link" ? colors.ink : colors.secondary}
                    strokeWidth={2}
                  >
                    <Path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
                    <Path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
                  </Svg>
                  <Text
                    style={[
                      styles.modeBtnText,
                      { color: sourceMode === "link" ? colors.ink : colors.secondary }
                    ]}
                  >
                    Video / Reel
                  </Text>
                </Pressable>

                <Pressable
                  testID="mode-generate"
                  onPress={() => setSourceMode("generate")}
                  style={[styles.modeBtn, sourceMode === "generate" && { backgroundColor: colors.card }]}
                >
                  <Svg
                    width={14}
                    height={14}
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke={sourceMode === "generate" ? colors.ink : colors.secondary}
                    strokeWidth={2}
                  >
                    <Rect x={3} y={3} width={7} height={7} rx={1.5} />
                    <Rect x={14} y={3} width={7} height={7} rx={1.5} />
                    <Rect x={3} y={14} width={7} height={7} rx={1.5} />
                    <Rect x={14} y={14} width={7} height={7} rx={1.5} />
                  </Svg>
                  <Text
                    style={[
                      styles.modeBtnText,
                      { color: sourceMode === "generate" ? colors.ink : colors.secondary }
                    ]}
                  >
                    Build Plan
                  </Text>
                </Pressable>
              </View>

              {sourceMode === "link" ? (
                <View style={styles.innerStack}>
                  {pinnedTargetRoutine && (
                    <View
                      style={[
                        styles.tipStrip,
                        { backgroundColor: colors.accentSoft, borderColor: colors.accent }
                      ]}
                    >
                      <Text style={{ flex: 1, fontSize: 12.5, color: colors.ink }}>
                        Adding exercises to{" "}
                        <Text style={{ fontWeight: "700" }}>{pinnedTargetRoutine.title}</Text>
                      </Text>
                      <Pressable onPress={() => setPinnedTargetRoutineId(null)} hitSlop={8}>
                        <Text style={{ fontSize: 16, color: colors.secondary, paddingHorizontal: 4 }}>
                          ×
                        </Text>
                      </Pressable>
                    </View>
                  )}

                  <View style={styles.linkRow}>
                    <TextInput
                      testID="url-input"
                      style={[
                        styles.inputBox,
                        {
                          flex: 1,
                          backgroundColor: colors.bg,
                          borderColor: colors.borderStrong,
                          color: colors.ink
                        }
                      ]}
                      placeholder="YouTube, Shorts, IG Reel, or TikTok link"
                      placeholderTextColor={colors.muted}
                      value={urlInput}
                      onChangeText={(txt) => {
                        setUrlInput(txt);
                        if (socialRescue) setSocialRescue(null);
                      }}
                      autoCapitalize="none"
                      autoCorrect={false}
                      returnKeyType="go"
                      onSubmitEditing={() => void handleImportUrl()}
                    />
                    <Pressable
                      testID="import-url-btn"
                      onPress={() => void handleImportUrl()}
                      style={[
                        styles.compactBtn,
                        { backgroundColor: colors.accent }
                      ]}
                    >
                      <Text style={styles.compactBtnText}>Import</Text>
                    </Pressable>
                  </View>

                  <View style={styles.pillsRow}>
                    <Pressable
                      testID="paste-clip-btn"
                      onPress={() => void handlePasteFromClipboard()}
                      style={[styles.pillChip, { backgroundColor: colors.tile, borderColor: colors.border }]}
                    >
                      <Svg width={13} height={13} viewBox="0 0 24 24" fill="none" stroke={colors.ink} strokeWidth={2}>
                        <Rect x={9} y={9} width={13} height={13} rx={2} />
                        <Path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                      </Svg>
                      <Text style={[styles.pillText, { color: colors.ink }]}>Paste</Text>
                    </Pressable>

                    <Pressable
                      testID="pick-video-btn"
                      onPress={() => void handlePickVideo()}
                      style={[
                        styles.pillChip,
                        {
                          backgroundColor: selectedClip ? colors.accentSoft : colors.tile,
                          borderColor: selectedClip ? colors.accent : colors.border
                        }
                      ]}
                    >
                      <Svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke={colors.ink} strokeWidth={2}>
                        <Rect x={2} y={4} width={20} height={16} rx={3} />
                        <Polygon points="10 9 15 12 10 15 10 9" />
                      </Svg>
                      <Text style={[styles.pillText, { color: colors.ink }]}>
                        {selectedClip ? selectedClip.fileName.slice(0, 16) : "Video file"}
                      </Text>
                    </Pressable>

                    <Pressable
                      testID="toggle-text-btn"
                      onPress={() => setShowTextBox((v) => !v)}
                      style={[
                        styles.pillChip,
                        {
                          backgroundColor: showTextBox ? colors.accentSoft : colors.tile,
                          borderColor: showTextBox ? colors.accent : colors.border
                        }
                      ]}
                    >
                      <Svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke={colors.ink} strokeWidth={2}>
                        <Path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
                      </Svg>
                      <Text style={[styles.pillText, { color: colors.ink }]}>Paste text</Text>
                    </Pressable>

                    <Pressable
                      testID="active-gym-chip"
                      onPress={() => setActiveTab("gym")}
                      style={[styles.pillChip, { backgroundColor: colors.tile, borderColor: colors.border }]}
                    >
                      <ExerciseGlyph name="barbell" color={colors.secondary} />
                      <Text style={[styles.pillText, { color: colors.ink }]}>
                        {activeGymChipText}
                      </Text>
                    </Pressable>

                    {selectedClip && (
                      <>
                        <Pressable
                          testID="extract-video-btn"
                          onPress={() => void handleExtractVideo()}
                          style={[styles.pillChip, { backgroundColor: colors.accent, borderColor: colors.accent }]}
                        >
                          <Text style={styles.primaryChipText}>Extract</Text>
                        </Pressable>
                        <Pressable
                          onPress={() => setSelectedClip(null)}
                          style={[styles.circleBtn, { backgroundColor: colors.tile, borderColor: colors.border }]}
                        >
                          <Text style={{ color: colors.secondary, fontSize: 16 }}>×</Text>
                        </Pressable>
                      </>
                    )}
                  </View>

                  {/* Instagram / TikTok 2-Button Rescue Strip */}
                  {socialRescue && (
                    <View
                      style={[
                        styles.rescueBox,
                        { backgroundColor: colors.tile, borderColor: colors.borderStrong }
                      ]}
                    >
                      <Text style={{ fontSize: 13, fontWeight: "600", color: colors.ink }}>
                        {socialRescue.platform === "tiktok" ? "TikTok" : "Instagram"} hides this
                        video from apps.
                      </Text>
                      <View style={styles.pillsRow}>
                        <Pressable
                          onPress={() => void handlePickVideo()}
                          style={[styles.pillChip, { height: 32, backgroundColor: colors.accent, borderColor: colors.accent }]}
                        >
                          <Text style={styles.primaryChipText}>Pick saved video</Text>
                        </Pressable>
                        <Pressable
                          onPress={() => setShowTextBox(true)}
                          style={[styles.pillChip, { height: 32, backgroundColor: colors.card, borderColor: colors.border }]}
                        >
                          <Text style={[styles.pillText, { color: colors.ink }]}>Paste caption</Text>
                        </Pressable>
                      </View>
                    </View>
                  )}

                  {showTextBox && (
                    <View style={styles.innerStack}>
                      <TextInput
                        testID="text-flow-input"
                        multiline
                        style={[
                          styles.textareaBox,
                          {
                            backgroundColor: colors.bg,
                            borderColor: colors.borderStrong,
                            color: colors.ink
                          }
                        ]}
                        placeholder="e.g. Deadlift -> Hang Clean -> OHP 4x5, Incline DB Press 3x10, Plank 3x60s"
                        placeholderTextColor={colors.muted}
                        value={textInput}
                        onChangeText={setTextInput}
                      />
                      <Pressable
                        testID="build-text-btn"
                        onPress={() => void handleImportText()}
                        style={[styles.compactBtn, { alignSelf: "flex-end", height: 40, backgroundColor: colors.accent }]}
                      >
                        <Text style={styles.compactBtnText}>Build</Text>
                      </Pressable>
                    </View>
                  )}

                  {/* 3 Pre-Parsed Real Public YouTube Sample Chips */}
                  {!plan && (
                    <View style={[styles.sampleStrip, { borderTopColor: colors.border }]}>
                      <Text style={{ fontSize: 12, fontWeight: "600", color: colors.muted }}>
                        Try:
                      </Text>
                      {SAMPLE_YOUTUBE_CHIPS.map((chip, idx) => (
                        <Pressable
                          key={chip.id}
                          testID={`sample-chip-${idx}`}
                          onPress={() => void handleLoadSampleChip(chip, activeGym)}
                          style={[
                            styles.sampleChip,
                            { backgroundColor: colors.tile, borderColor: colors.border }
                          ]}
                        >
                          <Text style={{ color: colors.accent, fontSize: 10 }}>▶</Text>
                          <Text style={{ color: colors.ink, fontSize: 12, fontWeight: "600" }}>
                            {chip.label}
                          </Text>
                        </Pressable>
                      ))}
                    </View>
                  )}
                </View>
              ) : (
                <View style={styles.innerStack}>
                  <View style={styles.pillsRow}>
                    {([30, 45, 60] as const).map((mins) => {
                      const active = duration === mins;
                      return (
                        <Pressable
                          key={mins}
                          testID={`dur-${mins}`}
                          onPress={() => setDuration(mins)}
                          style={[
                            styles.pillChip,
                            {
                              backgroundColor: active ? colors.accentSoft : colors.tile,
                              borderColor: active ? colors.accent : colors.border
                            }
                          ]}
                        >
                          <Text
                            style={[
                              styles.pillText,
                              { color: active ? colors.accentText : colors.ink }
                            ]}
                          >
                            {mins === 60 ? "1 hr" : `${mins} min`}
                          </Text>
                        </Pressable>
                      );
                    })}

                    <Pressable
                      onPress={() => setActiveTab("gym")}
                      style={[styles.pillChip, { backgroundColor: colors.tile, borderColor: colors.border }]}
                    >
                      <ExerciseGlyph name="barbell" color={colors.secondary} />
                      <Text style={[styles.pillText, { color: colors.ink }]}>
                        {activeGymChipText}
                      </Text>
                    </Pressable>
                  </View>

                  <View style={styles.splitGrid}>
                    {MUSCLE_TILES.map((m) => {
                      const selected = focus === m.id;
                      return (
                        <Pressable
                          key={m.id}
                          testID={`muscle-${m.id}`}
                          onPress={() => setFocus(m.id)}
                          style={[
                            styles.splitCard,
                            {
                              backgroundColor: selected ? colors.accentSoft : colors.tile,
                              borderColor: selected ? colors.accent : colors.border
                            }
                          ]}
                        >
                          <View
                            style={[
                              styles.splitIconBox,
                              {
                                backgroundColor: colors.card,
                                borderColor: selected ? colors.accent : colors.border
                              }
                            ]}
                          >
                            <SplitGlyph
                              focus={m.id}
                              color={selected ? colors.accent : colors.secondary}
                            />
                          </View>
                          <Text
                            style={[
                              styles.splitLabel,
                              { color: selected ? colors.accentText : colors.ink }
                            ]}
                          >
                            {m.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>

                  <Pressable
                    testID="generate-workout-btn"
                    onPress={() => void handleGenerateWorkout()}
                    style={[styles.primaryPillBtn, { backgroundColor: colors.accent }]}
                  >
                    <Text style={styles.primaryPillText}>Build Routine</Text>
                  </Pressable>
                </View>
              )}
            </View>

            {/* Compiled Numbered Workout Preview */}
            {plan && extract && (
              <View
                testID="workout-result-card"
                onLayout={(e) => {
                  rackCardYRef.current = e.nativeEvent.layout.y;
                }}
                style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}
              >
                {/* 1-Time Inline Gym Preset Picker on First Import / Sample */}
                {!gymConfirmedAt && !quickPresetDismissed && (
                  <View
                    style={[
                      styles.customPreviewCard,
                      {
                        backgroundColor: colors.tile,
                        borderColor: colors.borderStrong,
                        marginBottom: 8
                      }
                    ]}
                  >
                    <View style={styles.titleRow}>
                      <Text style={{ flex: 1, fontSize: 12.5, fontWeight: "700", color: colors.ink }}>
                        Where do you train? Pick once to adapt equipment:
                      </Text>
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                        {(["lb", "kg"] as const).map((u) => {
                          const active = activeGym.unitSystem === u;
                          return (
                            <Pressable
                              key={u}
                              onPress={() =>
                                void saveGymUpdate(convertGymUnitSystem(activeGym, u), false)
                              }
                              style={[
                                styles.pillChip,
                                {
                                  height: 26,
                                  paddingHorizontal: 8,
                                  backgroundColor: active ? colors.accentSoft : colors.card,
                                  borderColor: active ? colors.accent : colors.border
                                }
                              ]}
                            >
                              <Text
                                style={[
                                  styles.pillText,
                                  {
                                    fontSize: 11.5,
                                    color: active ? colors.accentText : colors.ink
                                  }
                                ]}
                              >
                                {u}
                              </Text>
                            </Pressable>
                          );
                        })}
                        <Pressable onPress={() => setQuickPresetDismissed(true)} hitSlop={8}>
                          <Text style={{ fontSize: 16, color: colors.muted, paddingHorizontal: 4 }}>
                            ×
                          </Text>
                        </Pressable>
                      </View>
                    </View>
                    <View style={styles.pillsRow}>
                      {QUICK_GYM_PRESET_OPTIONS.map((opt) => {
                        const active =
                          activeGym.name.toLowerCase() === opt.gymName.toLowerCase();
                        return (
                          <Pressable
                            key={opt.id}
                            testID={`quick-preset-${opt.id}`}
                            onPress={() => void handleApplyQuickPreset(opt)}
                            style={[
                              styles.pillChip,
                              {
                                height: 34,
                                backgroundColor: active ? colors.accentSoft : colors.card,
                                borderColor: active ? colors.accent : colors.border
                              }
                            ]}
                          >
                            <Text
                              style={[
                                styles.pillText,
                                { color: active ? colors.accentText : colors.ink }
                              ]}
                            >
                              {opt.chipLabel}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>
                )}

                {savedReceipt && (
                  <View
                    style={[
                      styles.customPreviewCard,
                      {
                        backgroundColor: colors.okBg,
                        borderColor: colors.okBorder,
                        marginBottom: 8
                      }
                    ]}
                  >
                    <Text style={{ fontSize: 12.5, fontWeight: "700", color: colors.ok }}>
                      ✓ Saved to Hevy · &ldquo;{savedReceipt.routineTitle}&rdquo;
                    </Text>
                  </View>
                )}

                <View style={styles.titleRow}>
                  <TextInput
                    testID="workout-title-input"
                    style={[styles.workoutTitleInput, { color: colors.ink }]}
                    value={workoutTitle}
                    onChangeText={(txt) => {
                      setTitleTouched(true);
                      setSavedReceipt(null);
                      setWorkoutTitle(txt);
                    }}
                  />

                  <Pressable
                    testID="rack-gym-switcher"
                    onPress={() => {
                      if (gyms.length <= 1) {
                        setActiveTab("gym");
                      } else {
                        setShowRackGymPicker((v) => !v);
                      }
                    }}
                    style={[
                      styles.pillChip,
                      {
                        height: 32,
                        paddingHorizontal: 9,
                        backgroundColor: showRackGymPicker ? colors.accentSoft : colors.tile,
                        borderColor: showRackGymPicker ? colors.accent : colors.border
                      }
                    ]}
                  >
                    <Text
                      style={[styles.pillText, { color: colors.ink, maxWidth: 110 }]}
                      numberOfLines={1}
                    >
                      {activeGym.name} ▾
                    </Text>
                  </Pressable>

                  {extractYoutubeVideoId(
                    typeof extract.sourceUrl === "string" ? extract.sourceUrl : null
                  ) && (
                    <Pressable
                      testID="share-preview-link-btn"
                      onPress={async () => {
                        const vid = extractYoutubeVideoId(
                          typeof extract.sourceUrl === "string" ? extract.sourceUrl : null
                        );
                        if (!vid) return;
                        await Clipboard.setStringAsync(`${API_BASE}/?v=${vid}`);
                        setToast({
                          kind: "ok",
                          text: "Copied shareable workout preview link"
                        });
                      }}
                      style={[
                        styles.pillChip,
                        { height: 32, paddingHorizontal: 9, backgroundColor: colors.tile, borderColor: colors.border }
                      ]}
                    >
                      <Text style={[styles.pillText, { color: colors.ink }]}>Share</Text>
                    </Pressable>
                  )}

                  <Pressable
                    testID="clear-workout-btn"
                    onPress={() => {
                      setPlan(null);
                      setExtract(null);
                      setAiSource(null);
                      setSavedReceipt(null);
                      setShowAdaptationDetails(false);
                      void persistDraft(null);
                    }}
                    style={[styles.circleBtn, { backgroundColor: colors.tile, borderColor: colors.border }]}
                  >
                    <Text style={{ fontSize: 17, color: colors.secondary }}>×</Text>
                  </Pressable>
                </View>

                {showRackGymPicker && (
                  <View style={styles.pillsRow}>
                    {gyms.map((g) => {
                      const active = g.id === activeGym.id;
                      return (
                        <Pressable
                          key={g.id}
                          onPress={() => {
                            setSavedReceipt(null);
                            const confirmedIso = gymConfirmedAt ?? new Date().toISOString();
                            setGymConfirmedAt(confirmedIso);
                            setActiveGymId(g.id);
                            setShowRackGymPicker(false);
                            void persistLocal({ activeGymId: g.id, gymConfirmedAt: confirmedIso });
                            void recompileForGym(extract, g, slotOverrides, customExTitles);
                          }}
                          style={[
                            styles.pillChip,
                            {
                              height: 30,
                              backgroundColor: active ? colors.accentSoft : colors.tile,
                              borderColor: active ? colors.accent : colors.border
                            }
                          ]}
                        >
                          <Text
                            style={[
                              styles.pillText,
                              { color: active ? colors.accentText : colors.ink }
                            ]}
                          >
                            {g.name}
                          </Text>
                        </Pressable>
                      );
                    })}
                    <Pressable
                      onPress={() => {
                        setShowRackGymPicker(false);
                        setActiveTab("gym");
                      }}
                      style={[styles.pillChip, { height: 30, backgroundColor: colors.tile, borderColor: colors.border }]}
                    >
                      <Text style={[styles.pillText, { color: colors.secondary }]}>+ Gyms</Text>
                    </Pressable>
                  </View>
                )}

                <Text style={[styles.countSubtitle, { color: colors.muted }]}>
                  WORKOUT PREVIEW · {plan.slots.length}{" "}
                  {plan.slots.length === 1 ? "MOVE" : "MOVES"}
                  {aiSourceBadge ? ` · ${aiSourceBadge.toUpperCase()}` : ""}
                </Text>

                {adaptationSummary && adaptationSummary.changeCount > 0 && (
                  <View style={{ marginBottom: 6, gap: 4 }}>
                    <Pressable
                      testID="adaptation-summary-toggle"
                      onPress={() => setShowAdaptationDetails((v) => !v)}
                      style={[
                        styles.customPreviewCard,
                        {
                          flexDirection: "row",
                          alignItems: "center",
                          justifyContent: "space-between",
                          backgroundColor: colors.warnBg,
                          borderColor: colors.warnBorder
                        }
                      ]}
                    >
                      <Text style={{ flex: 1, fontSize: 12.5, fontWeight: "700", color: colors.warn }}>
                        ⇄ {adaptationSummary.headline}
                      </Text>
                      <Text style={{ fontSize: 12, fontWeight: "700", color: colors.warn }}>
                        {showAdaptationDetails ? "▴" : "▾"}
                      </Text>
                    </Pressable>
                    {showAdaptationDetails && (
                      <View
                        style={[
                          styles.customPreviewCard,
                          { backgroundColor: colors.tile, borderColor: colors.border }
                        ]}
                      >
                        {adaptationSummary.changes.map((c) => (
                          <Text key={c.slotIndex} style={{ fontSize: 12, color: colors.secondary }}>
                            <Text style={{ fontWeight: "700", color: colors.ink }}>
                              {c.slotNumber}
                            </Text>{" "}
                            · {c.fromName} →{" "}
                            <Text style={{ fontWeight: "700", color: colors.ink }}>{c.toName}</Text>
                          </Text>
                        ))}
                      </View>
                    )}
                  </View>
                )}

                {plan.slots.map((slot, idx) => {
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
                    HEVY_FREE_CUSTOM_CAP,
                    (plan.existingCustomCount ?? 0) + (plan.newCustomMintCount ?? 0)
                  );

                  return (
                    <View
                      key={slot.slotIndex}
                      style={[
                        styles.exRow,
                        idx > 0 && { borderTopWidth: 1, borderTopColor: colors.border },
                        supersetLabel
                          ? {
                              borderLeftWidth: 3,
                              borderLeftColor: colors.accent,
                              paddingLeft: 10
                            }
                          : null
                      ]}
                    >
                      <Pressable
                        testID={`rack-row-${slot.slotIndex}`}
                        onPress={() => setExpandedSlotIdx(expanded ? null : slot.slotIndex)}
                        style={styles.exMain}
                      >
                        <View
                          style={[
                            styles.rackNumBox,
                            { backgroundColor: colors.tile, borderColor: colors.border }
                          ]}
                        >
                          <Text style={[styles.rackNumText, { color: colors.secondary }]}>
                            {String(slot.slotIndex + 1).padStart(2, "0")}
                          </Text>
                        </View>

                        <View style={styles.exBody}>
                          <Text style={[styles.exName, { color: colors.ink }]} numberOfLines={1}>
                            {cleanArrows(slot.finalDisplayName)}
                          </Text>
                          <View style={styles.exMetaRow}>
                            <Text style={[styles.exMetaText, { color: colors.secondary }]}>
                              {volLabel}
                              {wt ? ` · ${wt}` : ""}
                            </Text>
                            {slot.formattedTimestamp ? (
                              <View style={[styles.miniBadge, { backgroundColor: colors.tile }]}>
                                <Text style={[styles.miniBadgeText, { color: colors.secondary }]}>
                                  🎥 {slot.formattedTimestamp}
                                </Text>
                              </View>
                            ) : null}
                            {supersetLabel ? (
                              <View style={[styles.miniBadge, { backgroundColor: colors.accentSoft }]}>
                                <Text style={[styles.miniBadgeText, { color: colors.accentText }]}>
                                  {supersetLabel}
                                </Text>
                              </View>
                            ) : null}
                            {slot.gymSwapApplied && (
                              <View style={[styles.miniBadge, { backgroundColor: colors.warnBg }]}>
                                <Text style={[styles.miniBadgeText, { color: colors.warn }]}>
                                  ⇄ Adapted
                                </Text>
                              </View>
                            )}
                            {slot.resolution === "CUSTOM_MINT" && (
                              <View style={[styles.miniBadge, { backgroundColor: colors.accentSoft }]}>
                                <Text style={[styles.miniBadgeText, { color: colors.accentText }]}>
                                  ✦ New
                                </Text>
                              </View>
                            )}
                            {slot.reusesExistingCustom && (
                              <View style={[styles.miniBadge, { backgroundColor: colors.accentSoft }]}>
                                <Text style={[styles.miniBadgeText, { color: colors.accentText }]}>
                                  ✓ Custom
                                </Text>
                              </View>
                            )}
                            {slot.lowConfidenceReview && (
                              <View
                                style={[
                                  styles.miniBadge,
                                  {
                                    backgroundColor: colors.warnBg,
                                    borderWidth: 1,
                                    borderColor: colors.warnBorder
                                  }
                                ]}
                              >
                                <Text style={[styles.miniBadgeText, { color: colors.warn }]}>?</Text>
                              </View>
                            )}
                          </View>
                        </View>

                        <Svg width={15} height={15} viewBox="0 0 24 24" fill="none" stroke={colors.muted} strokeWidth={2}>
                          <Path d={expanded ? "m18 15-6-6-6 6" : "m6 9 6 6 6-6"} />
                        </Svg>
                      </Pressable>

                      {expanded && mov && (
                        <View style={[styles.exDrawer, { backgroundColor: colors.tile }]}>
                          {/* Custom Exercise Preview Card */}
                          {(slot.resolution === "CUSTOM_MINT" ||
                            slot.reusesExistingCustom ||
                            (slot.resolution === "NATIVE_FALLBACK" && slot.customDraft)) && (
                            <View
                              style={[
                                styles.customPreviewCard,
                                { backgroundColor: colors.card, borderColor: colors.border }
                              ]}
                            >
                              <Text
                                style={{
                                  fontSize: 11.5,
                                  fontWeight: "700",
                                  color:
                                    slot.resolution === "NATIVE_FALLBACK"
                                      ? colors.warn
                                      : colors.accentText
                                }}
                              >
                                {slot.resolution === "CUSTOM_MINT"
                                  ? "✦ New Hevy exercise"
                                  : slot.reusesExistingCustom
                                    ? "✓ Reuses your Hevy exercise"
                                    : `⇄ Closest Hevy exercise: ${slot.finalDisplayName}`}
                              </Text>
                              <Text style={{ fontSize: 13.5, fontWeight: "700", color: colors.ink }}>
                                {cleanArrows(
                                  slot.customDraft?.exercise.title ?? slot.finalDisplayName
                                )}
                              </Text>
                              <Text style={{ fontSize: 12, color: colors.secondary }}>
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
                                    mov.secondaryMuscles ??
                                    []
                                  )
                                    .slice(0, 3)
                                    .map((m) => formatMuscleToken(m))
                                ]
                                  .filter(Boolean)
                                  .join(" · ")}
                              </Text>
                              {slot.isChainedComplex &&
                                slot.complexPhases &&
                                slot.complexPhases.length > 0 && (
                                  <Text style={{ fontSize: 12, color: colors.secondary }}>
                                    Phases:{" "}
                                    {slot.complexPhases
                                      .map((p) =>
                                        p.isStrengthBottleneck
                                          ? `${p.phaseName} (pace)`
                                          : p.phaseName
                                      )
                                      .join(" → ")}
                                  </Text>
                                )}
                              <Text style={{ fontSize: 11.5, color: colors.muted }}>
                                Custom slots: {usedCustomSlots} of {HEVY_FREE_CUSTOM_CAP} used
                              </Text>
                            </View>
                          )}

                          {slot.gymSwapApplied && (
                            <Text style={{ color: colors.warn, fontSize: 12.5, fontWeight: "600" }}>
                              {cleanArrows(slot.gymSwapApplied.reason)}
                            </Text>
                          )}
                          {slot.pinnedExerciseNotes ? (
                            <Text style={{ color: colors.secondary, fontSize: 12.5, lineHeight: 18 }}>
                              {cleanArrows(slot.pinnedExerciseNotes)}
                            </Text>
                          ) : null}

                          {/* Compact Inline Set / Rep / Load Steppers */}
                          <View style={styles.pillsRow}>
                            <View
                              style={[
                                styles.stepperGroup,
                                { backgroundColor: colors.card, borderColor: colors.border }
                              ]}
                            >
                              <Pressable
                                onPress={() =>
                                  void handleMutateMovement(slot.slotIndex, (m) => ({
                                    ...m,
                                    workingSets: Math.max(1, m.workingSets - 1)
                                  }))
                                }
                                style={styles.stepperBtn}
                              >
                                <Text style={[styles.stepperSym, { color: colors.secondary }]}>−</Text>
                              </Pressable>
                              <Text style={[styles.stepperVal, { color: colors.ink }]}>
                                {mov.workingSets} sets
                              </Text>
                              <Pressable
                                onPress={() =>
                                  void handleMutateMovement(slot.slotIndex, (m) => ({
                                    ...m,
                                    workingSets: Math.min(8, m.workingSets + 1)
                                  }))
                                }
                                style={styles.stepperBtn}
                              >
                                <Text style={[styles.stepperSym, { color: colors.secondary }]}>+</Text>
                              </Pressable>
                            </View>

                            {mov.durationSeconds ? (
                              <View
                                style={[
                                  styles.stepperGroup,
                                  { backgroundColor: colors.card, borderColor: colors.border }
                                ]}
                              >
                                <Pressable
                                  onPress={() =>
                                    void handleMutateMovement(slot.slotIndex, (m) => ({
                                      ...m,
                                      durationSeconds: Math.max(15, (m.durationSeconds ?? 60) - 15)
                                    }))
                                  }
                                  style={styles.stepperBtn}
                                >
                                  <Text style={[styles.stepperSym, { color: colors.secondary }]}>−</Text>
                                </Pressable>
                                <Text style={[styles.stepperVal, { color: colors.ink }]}>
                                  {mov.durationSeconds}s
                                </Text>
                                <Pressable
                                  onPress={() =>
                                    void handleMutateMovement(slot.slotIndex, (m) => ({
                                      ...m,
                                      durationSeconds: Math.min(300, (m.durationSeconds ?? 60) + 15)
                                    }))
                                  }
                                  style={styles.stepperBtn}
                                >
                                  <Text style={[styles.stepperSym, { color: colors.secondary }]}>+</Text>
                                </Pressable>
                              </View>
                            ) : (
                              <View
                                style={[
                                  styles.stepperGroup,
                                  { backgroundColor: colors.card, borderColor: colors.border }
                                ]}
                              >
                                <Pressable
                                  onPress={() =>
                                    void handleMutateMovement(slot.slotIndex, (m) => {
                                      const s = Math.max(1, (m.repRange?.start ?? 8) - 1);
                                      const e = Math.max(s, (m.repRange?.end ?? s) - 1);
                                      return { ...m, repRange: { start: s, end: e } };
                                    })
                                  }
                                  style={styles.stepperBtn}
                                >
                                  <Text style={[styles.stepperSym, { color: colors.secondary }]}>−</Text>
                                </Pressable>
                                <Text style={[styles.stepperVal, { color: colors.ink }]}>
                                  {mov.repRange?.start === mov.repRange?.end
                                    ? `${mov.repRange?.start ?? 10} reps`
                                    : `${mov.repRange?.start ?? 8}–${mov.repRange?.end ?? 12} reps`}
                                </Text>
                                <Pressable
                                  onPress={() =>
                                    void handleMutateMovement(slot.slotIndex, (m) => {
                                      const s = Math.min(50, (m.repRange?.start ?? 8) + 1);
                                      const e = Math.min(50, Math.max(s, (m.repRange?.end ?? 12) + 1));
                                      return { ...m, repRange: { start: s, end: e } };
                                    })
                                  }
                                  style={styles.stepperBtn}
                                >
                                  <Text style={[styles.stepperSym, { color: colors.secondary }]}>+</Text>
                                </Pressable>
                              </View>
                            )}

                            {mov.exerciseType !== "duration" && (
                              <View
                                style={[
                                  styles.stepperGroup,
                                  { backgroundColor: colors.card, borderColor: colors.border }
                                ]}
                              >
                                <Pressable
                                  onPress={() =>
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
                                  style={styles.stepperBtn}
                                >
                                  <Text style={[styles.stepperSym, { color: colors.secondary }]}>−</Text>
                                </Pressable>
                                <Text style={[styles.stepperVal, { color: colors.ink }]}>
                                  {wt ?? "BW"}
                                </Text>
                                <Pressable
                                  onPress={() =>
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
                                  style={styles.stepperBtn}
                                >
                                  <Text style={[styles.stepperSym, { color: colors.secondary }]}>+</Text>
                                </Pressable>
                              </View>
                            )}
                          </View>

                          {editingSlotIdx === slot.slotIndex ? (
                            <View style={styles.linkRow}>
                              <TextInput
                                style={[
                                  styles.inputBox,
                                  {
                                    flex: 1,
                                    height: 36,
                                    backgroundColor: colors.card,
                                    borderColor: colors.borderStrong,
                                    color: colors.ink
                                  }
                                ]}
                                value={slotNameDraft}
                                onChangeText={setSlotNameDraft}
                              />
                              <Pressable
                                onPress={() => {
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
                                      kind: "err",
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
                                style={[styles.pillChip, { backgroundColor: colors.accent, borderColor: colors.accent }]}
                              >
                                <Text style={styles.primaryChipText}>Save</Text>
                              </Pressable>
                              <Pressable
                                onPress={() => setEditingSlotIdx(null)}
                                style={[styles.circleBtn, { backgroundColor: colors.card, borderColor: colors.border }]}
                              >
                                <Text style={{ color: colors.secondary, fontSize: 16 }}>×</Text>
                              </Pressable>
                            </View>
                          ) : (
                            <View style={styles.pillsRow}>
                              <Pressable
                                testID={`swap-btn-${slot.slotIndex}`}
                                onPress={() =>
                                  setSwapOpenSlotIdx(
                                    swapOpenSlotIdx === slot.slotIndex ? null : slot.slotIndex
                                  )
                                }
                                style={[
                                  styles.pillChip,
                                  {
                                    backgroundColor:
                                      swapOpenSlotIdx === slot.slotIndex
                                        ? colors.accentSoft
                                        : colors.card,
                                    borderColor:
                                      swapOpenSlotIdx === slot.slotIndex
                                        ? colors.accent
                                        : colors.border
                                  }
                                ]}
                              >
                                <Text
                                  style={[
                                    styles.pillText,
                                    {
                                      color:
                                        swapOpenSlotIdx === slot.slotIndex
                                          ? colors.accentText
                                          : colors.ink
                                    }
                                  ]}
                                >
                                  {swapOpenSlotIdx === slot.slotIndex ? "Hide swaps" : "⇄ Swap"}
                                </Text>
                              </Pressable>
                              {(slot.gymSwapApplied || skipAdaptSlots.includes(slot.slotIndex)) && (
                                <Pressable
                                  onPress={() => {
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
                                  style={[styles.pillChip, { backgroundColor: colors.card, borderColor: colors.border }]}
                                >
                                  <Text style={[styles.pillText, { color: colors.ink }]}>
                                    {skipAdaptSlots.includes(slot.slotIndex)
                                      ? "Adapt to gym"
                                      : "Keep original"}
                                  </Text>
                                </Pressable>
                              )}
                              {slot.resolution === "CUSTOM_MINT" && (
                                <Pressable
                                  onPress={() => {
                                    setEditingSlotIdx(slot.slotIndex);
                                    setSlotNameDraft(cleanArrows(slot.finalDisplayName));
                                  }}
                                  style={[styles.pillChip, { backgroundColor: colors.card, borderColor: colors.border }]}
                                >
                                  <Text style={[styles.pillText, { color: colors.ink }]}>Rename</Text>
                                </Pressable>
                              )}
                              {slot.resolution === "CUSTOM_MINT" && slot.fallbackNativeTemplate && (
                                <Pressable
                                  onPress={() => {
                                    const next: Record<number, "CUSTOM_MINT" | "NATIVE_FALLBACK"> = {
                                      ...slotOverrides,
                                      [slot.slotIndex]: "NATIVE_FALLBACK"
                                    };
                                    setSavedReceipt(null);
                                    setSlotOverrides(next);
                                    void recompileForGym(extract, activeGym, next, customExTitles);
                                  }}
                                  style={[styles.pillChip, { backgroundColor: colors.card, borderColor: colors.border }]}
                                >
                                  <Text style={[styles.pillText, { color: colors.ink }]}>
                                    Use native ({slot.fallbackNativeTemplate.title})
                                  </Text>
                                </Pressable>
                              )}
                              {slot.resolution === "NATIVE_FALLBACK" && (
                                <Pressable
                                  onPress={() => {
                                    const next: Record<number, "CUSTOM_MINT" | "NATIVE_FALLBACK"> = {
                                      ...slotOverrides,
                                      [slot.slotIndex]: "CUSTOM_MINT"
                                    };
                                    setSavedReceipt(null);
                                    setSlotOverrides(next);
                                    void recompileForGym(extract, activeGym, next, customExTitles);
                                  }}
                                  style={[styles.pillChip, { backgroundColor: colors.card, borderColor: colors.border }]}
                                >
                                  <Text style={[styles.pillText, { color: colors.ink }]}>
                                    Use custom
                                  </Text>
                                </Pressable>
                              )}
                              {plan.slots.length > 1 && (
                                <>
                                  {slot.slotIndex > 0 && (
                                    <Pressable
                                      onPress={() => void handleMoveSlot(slot.slotIndex, -1)}
                                      style={[
                                        styles.pillChip,
                                        { backgroundColor: colors.card, borderColor: colors.border }
                                      ]}
                                    >
                                      <Text style={[styles.pillText, { color: colors.ink }]}>
                                        ↑ Up
                                      </Text>
                                    </Pressable>
                                  )}
                                  {slot.slotIndex < plan.slots.length - 1 && (
                                    <Pressable
                                      onPress={() => void handleMoveSlot(slot.slotIndex, 1)}
                                      style={[
                                        styles.pillChip,
                                        { backgroundColor: colors.card, borderColor: colors.border }
                                      ]}
                                    >
                                      <Text style={[styles.pillText, { color: colors.ink }]}>
                                        ↓ Down
                                      </Text>
                                    </Pressable>
                                  )}
                                  <Pressable
                                    onPress={() => void handleRemoveSlot(slot.slotIndex)}
                                    style={[
                                      styles.pillChip,
                                      { backgroundColor: colors.card, borderColor: colors.errBorder }
                                    ]}
                                  >
                                    <Text style={[styles.pillText, { color: colors.err }]}>
                                      Remove
                                    </Text>
                                  </Pressable>
                                </>
                              )}
                            </View>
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
                              <View
                                style={[
                                  styles.customPreviewCard,
                                  { backgroundColor: colors.card, borderColor: colors.border }
                                ]}
                              >
                                <Text style={{ fontSize: 11.5, fontWeight: "700", color: colors.muted }}>
                                  Alternatives for {activeGym.name} ($0 · instant)
                                </Text>
                                <View style={styles.pillsRow}>
                                  {alts.map((alt) => (
                                    <Pressable
                                      key={alt.title}
                                      onPress={() =>
                                        void handleSelectAlternative(slot.slotIndex, alt)
                                      }
                                      style={[
                                        styles.pillChip,
                                        {
                                          height: 32,
                                          backgroundColor: colors.tile,
                                          borderColor: colors.border
                                        }
                                      ]}
                                    >
                                      <Text style={[styles.pillText, { color: colors.ink }]}>
                                        {alt.title}
                                      </Text>
                                    </Pressable>
                                  ))}
                                  {disableOpt && (
                                    <Pressable
                                      onPress={() => {
                                        setSwapOpenSlotIdx(null);
                                        void saveGymUpdate(
                                          applyDisableHardwareToGym(
                                            activeGym,
                                            disableOpt.hardwareKey
                                          ),
                                          true
                                        );
                                      }}
                                      style={[
                                        styles.pillChip,
                                        {
                                          height: 32,
                                          backgroundColor: colors.warnBg,
                                          borderColor: colors.warnBorder
                                        }
                                      ]}
                                    >
                                      <Text style={[styles.pillText, { color: colors.warn }]}>
                                        ✕ {disableOpt.buttonLabel}
                                      </Text>
                                    </Pressable>
                                  )}
                                </View>
                              </View>
                            );
                          })()}
                        </View>
                      )}
                    </View>
                  );
                })}

                {/* Quiet + Add Exercise Bar */}
                <View style={{ marginTop: 6 }}>
                  {showAddMoveBar ? (
                    <View style={styles.linkRow}>
                      <TextInput
                        style={[
                          styles.inputBox,
                          {
                            flex: 1,
                            height: 38,
                            backgroundColor: colors.bg,
                            borderColor: colors.borderStrong,
                            color: colors.ink
                          }
                        ]}
                        placeholder="e.g. Plank 3x60s or Face Pull 3x15"
                        placeholderTextColor={colors.muted}
                        value={addMoveInput}
                        onChangeText={setAddMoveInput}
                        returnKeyType="done"
                        onSubmitEditing={() => void handleAppendMovementLine()}
                      />
                      <Pressable
                        onPress={() => void handleAppendMovementLine()}
                        style={[
                          styles.pillChip,
                          { height: 38, backgroundColor: colors.accent, borderColor: colors.accent }
                        ]}
                      >
                        <Text style={styles.primaryChipText}>Add</Text>
                      </Pressable>
                      <Pressable
                        onPress={() => {
                          setShowAddMoveBar(false);
                          setAddMoveInput("");
                        }}
                        style={[
                          styles.circleBtn,
                          { height: 38, width: 38, backgroundColor: colors.tile, borderColor: colors.border }
                        ]}
                      >
                        <Text style={{ color: colors.secondary, fontSize: 16 }}>×</Text>
                      </Pressable>
                    </View>
                  ) : (
                    <Pressable
                      testID="open-add-exercise-btn"
                      onPress={() => setShowAddMoveBar(true)}
                      style={[
                        styles.pillChip,
                        { alignSelf: "flex-start", backgroundColor: colors.tile, borderColor: colors.border }
                      ]}
                    >
                      <Text style={[styles.pillText, { color: colors.ink }]}>+ Add exercise</Text>
                    </Pressable>
                  )}
                </View>

                {savedReceipt ? (
                  <View style={[styles.pillsRow, { marginTop: 10 }]}>
                    <Pressable
                      testID="start-new-import-btn"
                      onPress={() => {
                        setPlan(null);
                        setExtract(null);
                        setAiSource(null);
                        setSavedReceipt(null);
                        setUrlInput("");
                        setShowAdaptationDetails(false);
                        void persistDraft(null);
                      }}
                      style={[
                        styles.primaryPillBtn,
                        { flex: 1, minWidth: 165, backgroundColor: colors.accent }
                      ]}
                    >
                      <Text style={styles.primaryPillText}>Start new import</Text>
                    </Pressable>
                    <Pressable
                      testID="save-copy-btn"
                      onPress={() => {
                        setSyncMode("create");
                        setShowReplaceOption(false);
                        setTargetRoutineId(null);
                        setShowSaveModal(true);
                      }}
                      style={[
                        styles.pillChip,
                        {
                          height: 46,
                          paddingHorizontal: 14,
                          backgroundColor: colors.tile,
                          borderColor: colors.border
                        }
                      ]}
                    >
                      <Text style={[styles.pillText, { color: colors.ink }]}>
                        Save again as copy…
                      </Text>
                    </Pressable>
                  </View>
                ) : (
                  <Pressable
                    testID="save-to-hevy-btn"
                    onPress={() => {
                      if (hevyConnected) {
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
                      } else {
                        void handleConnectHevy();
                      }
                    }}
                    style={[
                      styles.primaryPillBtn,
                      {
                        backgroundColor: colors.accent,
                        marginTop: 10
                      }
                    ]}
                  >
                    <Text style={styles.primaryPillText}>
                      {hevyConnected
                        ? pinnedTargetRoutine
                          ? `Add to "${pinnedTargetRoutine.title}"`
                          : "Save to Hevy"
                        : "Connect Hevy to Save"}
                    </Text>
                  </Pressable>
                )}
              </View>
            )}
          </View>
        )}

        {/* =============================================================== */}
        {/* TAB 2: ROUTINES                                                 */}
        {/* =============================================================== */}
        {activeTab === "routines" && (
          <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={styles.titleRow}>
              <Text style={[styles.pageHeading, { color: colors.ink }]}>Routines</Text>
              {hevyConnected && (
                <View style={styles.authRow}>
                  <Pressable
                    onPress={async () => {
                      const can = await RNLinking.canOpenURL("hevy://");
                      await RNLinking.openURL(can ? "hevy://" : "https://hevy.com");
                    }}
                    style={[styles.pillChip, { backgroundColor: colors.tile, borderColor: colors.border }]}
                  >
                    <Text style={[styles.pillText, { color: colors.ink }]}>Open Hevy</Text>
                  </Pressable>
                  <Pressable
                    testID="refresh-routines-btn"
                    onPress={() => void refreshSession()}
                    style={[styles.circleBtn, { backgroundColor: colors.tile, borderColor: colors.border }]}
                  >
                    <Svg width={15} height={15} viewBox="0 0 24 24" fill="none" stroke={colors.ink} strokeWidth={2}>
                      <Path d="M21 12a9 9 0 1 1-2.64-6.36M21 3v6h-6" />
                    </Svg>
                  </Pressable>
                </View>
              )}
            </View>

            {!hevyConnected ? (
              <View style={[styles.emptyWrap, { gap: 10 }]}>
                <Text style={{ color: colors.secondary, fontSize: 13.5, textAlign: "center" }}>
                  Connect Hevy to view, rename, organize folders, or add reels into routines.
                </Text>
                <Pressable
                  testID="routines-connect-btn"
                  onPress={() => void handleConnectHevy()}
                  style={[styles.primaryPillBtn, { backgroundColor: colors.accent, maxWidth: 220 }]}
                >
                  <Text style={styles.primaryPillText}>Connect Hevy</Text>
                </Pressable>
              </View>
            ) : (
              <>
                <View style={styles.pillsRow}>
                  <Pressable
                    onPress={() => setSelectedFolderFilter("all")}
                    style={[
                      styles.pillChip,
                      {
                        backgroundColor:
                          selectedFolderFilter === "all" ? colors.accentSoft : colors.tile,
                        borderColor:
                          selectedFolderFilter === "all" ? colors.accent : colors.border
                      }
                    ]}
                  >
                    <Text
                      style={[
                        styles.pillText,
                        {
                          color:
                            selectedFolderFilter === "all" ? colors.accentText : colors.ink
                        }
                      ]}
                    >
                      All ({routines.length})
                    </Text>
                  </Pressable>
                  {folders.map((f) => {
                    const active = selectedFolderFilter === f.id;
                    return (
                      <Pressable
                        key={f.id}
                        onPress={() => setSelectedFolderFilter(f.id)}
                        style={[
                          styles.pillChip,
                          {
                            backgroundColor: active ? colors.accentSoft : colors.tile,
                            borderColor: active ? colors.accent : colors.border
                          }
                        ]}
                      >
                        <Text
                          style={[
                            styles.pillText,
                            { color: active ? colors.accentText : colors.ink }
                          ]}
                        >
                          {f.title}
                        </Text>
                      </Pressable>
                    );
                  })}
                  <Pressable
                    onPress={() => setShowCreateFolderBar((v) => !v)}
                    style={[
                      styles.pillChip,
                      {
                        backgroundColor: showCreateFolderBar ? colors.accentSoft : colors.tile,
                        borderColor: showCreateFolderBar ? colors.accent : colors.border
                      }
                    ]}
                  >
                    <Text style={[styles.pillText, { color: colors.ink }]}>+ Folder</Text>
                  </Pressable>
                </View>

                {showCreateFolderBar && (
                  <View style={styles.linkRow}>
                    <TextInput
                      style={[
                        styles.inputBox,
                        {
                          flex: 1,
                          height: 38,
                          backgroundColor: colors.bg,
                          borderColor: colors.borderStrong,
                          color: colors.ink
                        }
                      ]}
                      placeholder="Folder name (e.g. Main Split, Travel)"
                      placeholderTextColor={colors.muted}
                      value={createFolderDraft}
                      onChangeText={setCreateFolderDraft}
                      returnKeyType="done"
                      onSubmitEditing={() => void handleCreateFolder()}
                    />
                    <Pressable
                      onPress={() => void handleCreateFolder()}
                      style={[styles.pillChip, { backgroundColor: colors.accent, borderColor: colors.accent }]}
                    >
                      <Text style={styles.primaryChipText}>Create</Text>
                    </Pressable>
                    <Pressable
                      onPress={() => {
                        setShowCreateFolderBar(false);
                        setCreateFolderDraft("");
                      }}
                      style={[styles.circleBtn, { backgroundColor: colors.tile, borderColor: colors.border }]}
                    >
                      <Text style={{ color: colors.secondary }}>×</Text>
                    </Pressable>
                  </View>
                )}

                {filteredRoutines.length === 0 ? (
                  <View style={[styles.emptyWrap, { gap: 10 }]}>
                    <Text style={{ color: colors.muted, fontSize: 13.5 }}>
                      {routines.length === 0
                        ? "No routines in Hevy yet."
                        : "No routines in this folder yet."}
                    </Text>
                    <Pressable
                      onPress={() => setActiveTab("import")}
                      style={[styles.pillChip, { backgroundColor: colors.accent, borderColor: colors.accent }]}
                    >
                      <Text style={styles.primaryChipText}>Import a workout</Text>
                    </Pressable>
                  </View>
                ) : (
                  filteredRoutines.map((r, idx) => {
                    const locked = isProtectedRoutine(r);
                    const folder = r.folderId ? folderMap.get(r.folderId) : null;
                    const expanded = expandedRoutineId === r.id;
                    return (
                      <View
                        key={r.id}
                        style={[
                          styles.exRow,
                          idx > 0 && { borderTopWidth: 1, borderTopColor: colors.border }
                        ]}
                      >
                        {renamingRoutineId === r.id ? (
                          <View style={styles.linkRow}>
                            <TextInput
                              style={[
                                styles.inputBox,
                                {
                                  flex: 1,
                                  height: 38,
                                  backgroundColor: colors.bg,
                                  borderColor: colors.borderStrong,
                                  color: colors.ink
                                }
                              ]}
                              value={routineNameDraft}
                              onChangeText={setRoutineNameDraft}
                            />
                            <Pressable
                              onPress={() => void handleRenameRoutine(r.id)}
                              style={[styles.pillChip, { backgroundColor: colors.accent, borderColor: colors.accent }]}
                            >
                              <Text style={styles.primaryChipText}>Save</Text>
                            </Pressable>
                            <Pressable
                              onPress={() => setRenamingRoutineId(null)}
                              style={[styles.circleBtn, { backgroundColor: colors.tile, borderColor: colors.border }]}
                            >
                              <Text style={{ color: colors.secondary }}>×</Text>
                            </Pressable>
                          </View>
                        ) : (
                          <>
                            <Pressable
                              onPress={() => setExpandedRoutineId(expanded ? null : r.id)}
                              style={styles.exMain}
                            >
                              <View
                                style={[
                                  styles.rackNumBox,
                                  { backgroundColor: colors.tile, borderColor: colors.border }
                                ]}
                              >
                                <NavTabIcon id="routines" color={colors.secondary} />
                              </View>
                              <View style={styles.exBody}>
                                <Text style={[styles.exName, { color: colors.ink }]} numberOfLines={1}>
                                  {r.title}
                                </Text>
                                <View style={styles.exMetaRow}>
                                  <Text style={[styles.exMetaText, { color: colors.secondary }]}>
                                    {r.exerciseCount} exercises · {r.totalSets}/{HEVY_MAX_SETS} sets
                                  </Text>
                                  {folder && (
                                    <View style={[styles.miniBadge, { backgroundColor: colors.tile }]}>
                                      <Text style={[styles.miniBadgeText, { color: colors.secondary }]}>
                                        {folder}
                                      </Text>
                                    </View>
                                  )}
                                  {locked && (
                                    <View style={[styles.miniBadge, { backgroundColor: colors.warnBg }]}>
                                      <Text style={[styles.miniBadgeText, { color: colors.warn }]}>
                                        Protected
                                      </Text>
                                    </View>
                                  )}
                                </View>
                              </View>

                              <View style={styles.authRow}>
                                {!locked && (
                                  <Pressable
                                    onPress={() => void handleAdaptExistingRoutine(r.id)}
                                    style={[
                                      styles.pillChip,
                                      { backgroundColor: colors.tile, borderColor: colors.border }
                                    ]}
                                  >
                                    <Text style={[styles.pillText, { color: colors.ink }]}>
                                      ⇄ Adapt
                                    </Text>
                                  </Pressable>
                                )}
                                {!locked && (
                                  <Pressable
                                    onPress={() => {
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
                                    style={[
                                      styles.pillChip,
                                      {
                                        backgroundColor: plan ? colors.accentSoft : colors.tile,
                                        borderColor: plan ? colors.accent : colors.border
                                      }
                                    ]}
                                  >
                                    <Text
                                      style={[
                                        styles.pillText,
                                        { color: plan ? colors.accentText : colors.ink }
                                      ]}
                                    >
                                      {plan ? "+ Add" : "+ Add reel"}
                                    </Text>
                                  </Pressable>
                                )}
                                {!locked && (
                                  <Pressable
                                    onPress={() => {
                                      setRenamingRoutineId(r.id);
                                      setRoutineNameDraft(r.title);
                                    }}
                                    style={[styles.circleBtn, { backgroundColor: colors.tile, borderColor: colors.border }]}
                                  >
                                    <Svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke={colors.ink} strokeWidth={2}>
                                      <Path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
                                    </Svg>
                                  </Pressable>
                                )}
                              </View>
                            </Pressable>

                            {expanded && r.exercises && r.exercises.length > 0 && (
                              <View style={[styles.exDrawer, { backgroundColor: colors.tile }]}>
                                {r.exercises.map((ex) => {
                                  const wt = formatWeight(ex.weightKg, activeGym.unitSystem);
                                  return (
                                    <View key={`${r.id}-${ex.index}`} style={styles.titleRow}>
                                      <Text
                                        style={{ flex: 1, fontSize: 12.5, color: colors.ink }}
                                        numberOfLines={2}
                                      >
                                        <Text style={{ fontWeight: "700" }}>
                                          {String(ex.index + 1).padStart(2, "0")}
                                        </Text>{" "}
                                        · {ex.title}{" "}
                                        <Text style={{ color: colors.muted }}>
                                          ({ex.repSummary}
                                          {wt ? ` · ${wt}` : ""})
                                        </Text>
                                      </Text>
                                      {!locked && r.exerciseCount > 1 && (
                                        <View style={styles.authRow}>
                                          {ex.index > 0 && (
                                            <Pressable
                                              onPress={() =>
                                                void handleReorderRoutineExercise(
                                                  r.id,
                                                  ex.index,
                                                  ex.index - 1
                                                )
                                              }
                                              style={[
                                                styles.pillChip,
                                                {
                                                  height: 26,
                                                  paddingHorizontal: 8,
                                                  backgroundColor: colors.card,
                                                  borderColor: colors.border
                                                }
                                              ]}
                                            >
                                              <Text style={{ fontSize: 11.5, fontWeight: "700", color: colors.ink }}>
                                                ↑
                                              </Text>
                                            </Pressable>
                                          )}
                                          {ex.index < r.exerciseCount - 1 && (
                                            <Pressable
                                              onPress={() =>
                                                void handleReorderRoutineExercise(
                                                  r.id,
                                                  ex.index,
                                                  ex.index + 1
                                                )
                                              }
                                              style={[
                                                styles.pillChip,
                                                {
                                                  height: 26,
                                                  paddingHorizontal: 8,
                                                  backgroundColor: colors.card,
                                                  borderColor: colors.border
                                                }
                                              ]}
                                            >
                                              <Text style={{ fontSize: 11.5, fontWeight: "700", color: colors.ink }}>
                                                ↓
                                              </Text>
                                            </Pressable>
                                          )}
                                          <Pressable
                                            onPress={() =>
                                              void handleRemoveRoutineExercise(r.id, ex.index)
                                            }
                                            style={[
                                              styles.pillChip,
                                              {
                                                height: 26,
                                                paddingHorizontal: 8,
                                                backgroundColor: colors.card,
                                                borderColor: colors.errBorder
                                              }
                                            ]}
                                          >
                                            <Text style={{ fontSize: 11.5, fontWeight: "600", color: colors.err }}>
                                              Remove
                                            </Text>
                                          </Pressable>
                                        </View>
                                      )}
                                    </View>
                                  );
                                })}
                              </View>
                            )}
                          </>
                        )}
                      </View>
                    );
                  })
                )}
              </>
            )}
          </View>
        )}

        {/* =============================================================== */}
        {/* TAB 3: GYM (Multi-Photo Scanner + 16-Tile Visual Grid)          */}
        {/* =============================================================== */}
        {activeTab === "gym" && (
          <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={styles.titleRow}>
              {isRenamingGym ? (
                <View style={[styles.linkRow, { flex: 1 }]}>
                  <TextInput
                    testID="gym-rename-input"
                    style={[
                      styles.inputBox,
                      {
                        flex: 1,
                        height: 38,
                        backgroundColor: colors.bg,
                        borderColor: colors.borderStrong,
                        color: colors.ink
                      }
                    ]}
                    value={gymNameDraft}
                    onChangeText={setGymNameDraft}
                  />
                  <Pressable
                    testID="save-gym-name-btn"
                    onPress={() => {
                      const clean = gymNameDraft.trim();
                      if (!clean) return;
                      const dup = gyms.some(
                        (g) =>
                          g.id !== activeGym.id &&
                          g.name.trim().toLowerCase() === clean.toLowerCase()
                      );
                      if (dup) {
                        setToast({ kind: "err", text: "A gym with that name already exists." });
                        return;
                      }
                      setIsRenamingGym(false);
                      void saveGymUpdate({ ...activeGym, name: clean.slice(0, 48) });
                    }}
                    style={[styles.pillChip, { backgroundColor: colors.accent, borderColor: colors.accent }]}
                  >
                    <Text style={styles.primaryChipText}>Save</Text>
                  </Pressable>
                  <Pressable
                    onPress={() => setIsRenamingGym(false)}
                    style={[styles.circleBtn, { backgroundColor: colors.tile, borderColor: colors.border }]}
                  >
                    <Text style={{ color: colors.secondary }}>×</Text>
                  </Pressable>
                </View>
              ) : (
                <>
                  <Text style={[styles.pageHeading, { color: colors.ink }]}>{activeGym.name}</Text>
                  <View style={styles.authRow}>
                    <Pressable
                      testID="rename-gym-btn"
                      onPress={() => {
                        setGymNameDraft(activeGym.name);
                        setIsRenamingGym(true);
                      }}
                      style={[styles.circleBtn, { backgroundColor: colors.tile, borderColor: colors.border }]}
                    >
                      <Svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke={colors.ink} strokeWidth={2}>
                        <Path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
                      </Svg>
                    </Pressable>
                    {gyms.length > 1 && (
                      <Pressable
                        testID="delete-gym-btn"
                        onPress={() => void handleDeleteActiveGym()}
                        style={[styles.circleBtn, { backgroundColor: colors.tile, borderColor: colors.border }]}
                      >
                        <Svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke={colors.err} strokeWidth={2}>
                          <Path d="M3 6h18M8 6V4h8v2m-9 0 1 14h8l1-14" />
                        </Svg>
                      </Pressable>
                    )}
                  </View>
                </>
              )}
            </View>

            <View style={styles.pillsRow}>
              {gyms.map((g) => {
                const active = g.id === activeGym.id;
                return (
                  <Pressable
                    key={g.id}
                    testID={`select-gym-${g.id}`}
                    onPress={() => {
                      setScanPreview(null);
                      setActiveGymId(g.id);
                      void persistLocal({ activeGymId: g.id });
                      void recompileForGym(extract, g, slotOverrides, customExTitles);
                    }}
                    style={[
                      styles.pillChip,
                      {
                        backgroundColor: active ? colors.accentSoft : colors.tile,
                        borderColor: active ? colors.accent : colors.border
                      }
                    ]}
                  >
                    <Text style={[styles.pillText, { color: active ? colors.accentText : colors.ink }]}>
                      {g.name}
                    </Text>
                  </Pressable>
                );
              })}
              <Pressable
                testID="open-add-gym-btn"
                onPress={() => setShowAddGym((v) => !v)}
                style={[styles.circleBtn, { backgroundColor: colors.tile, borderColor: colors.border }]}
              >
                <Text style={{ color: colors.ink, fontSize: 17, fontWeight: "700" }}>+</Text>
              </Pressable>
            </View>

            {showAddGym && (
              <View style={[styles.exDrawer, { marginLeft: 0, backgroundColor: colors.tile }]}>
                <View style={styles.pillsRow}>
                  <Pressable
                    testID="quick-add-office"
                    onPress={() => void handleAddOrSelectGym("Office Gym", "office")}
                    style={[styles.pillChip, { backgroundColor: colors.card, borderColor: colors.border }]}
                  >
                    <Text style={[styles.pillText, { color: colors.ink }]}>+ Office</Text>
                  </Pressable>
                  <Pressable
                    testID="quick-add-hotel"
                    onPress={() => void handleAddOrSelectGym("Hotel Gym", "hotel")}
                    style={[styles.pillChip, { backgroundColor: colors.card, borderColor: colors.border }]}
                  >
                    <Text style={[styles.pillText, { color: colors.ink }]}>+ Hotel</Text>
                  </Pressable>
                  <Pressable
                    testID="quick-add-home"
                    onPress={() => void handleAddOrSelectGym("Home Gym", "home")}
                    style={[styles.pillChip, { backgroundColor: colors.card, borderColor: colors.border }]}
                  >
                    <Text style={[styles.pillText, { color: colors.ink }]}>+ Home</Text>
                  </Pressable>
                </View>
                <View style={styles.linkRow}>
                  <TextInput
                    style={[
                      styles.inputBox,
                      {
                        flex: 1,
                        height: 38,
                        backgroundColor: colors.card,
                        borderColor: colors.borderStrong,
                        color: colors.ink
                      }
                    ]}
                    placeholder="Gym name"
                    placeholderTextColor={colors.muted}
                    value={newGymName}
                    onChangeText={setNewGymName}
                  />
                  <Pressable
                    onPress={() => void handleAddOrSelectGym(newGymName)}
                    style={[styles.pillChip, { backgroundColor: colors.accent, borderColor: colors.accent }]}
                  >
                    <Text style={styles.primaryChipText}>Add</Text>
                  </Pressable>
                </View>
              </View>
            )}

            {/* Scan Gym Action + Missing Equipment Summary */}
            <View style={styles.pillsRow}>
              {keyMode === "off" ? (
                <Pressable
                  testID="scan-needs-key-btn"
                  onPress={() => {
                    setByokDraft(byokKey);
                    setSettingsTab("prefs");
                    setShowSettingsModal(true);
                  }}
                  style={[styles.pillChip, { backgroundColor: colors.tile, borderColor: colors.border }]}
                >
                  <Text style={[styles.pillText, { color: colors.ink }]}>Scan needs AI access ⚙</Text>
                </Pressable>
              ) : (
                <Pressable
                  testID="scan-gym-btn"
                  onPress={() => setShowGymScanPanel((v) => !v)}
                  style={[
                    styles.pillChip,
                    {
                      backgroundColor: showGymScanPanel ? colors.accentSoft : colors.tile,
                      borderColor: showGymScanPanel ? colors.accent : colors.border
                    }
                  ]}
                >
                  <Svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke={colors.ink} strokeWidth={2}>
                    <Path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
                    <Circle cx={12} cy={13} r={4} />
                  </Svg>
                  <Text style={[styles.pillText, { color: colors.ink }]}>Scan gym</Text>
                </Pressable>
              )}

              <Text style={{ flex: 1, fontSize: 12.5, color: colors.secondary }} numberOfLines={2}>
                {missingCount === 0
                  ? "All 16 stations available"
                  : `Missing: ${missingItems
                      .slice(0, 4)
                      .map((i) => i.label)
                      .join(", ")}${missingCount > 4 ? ` +${missingCount - 4}` : ""}`}
              </Text>
            </View>

            {showGymScanPanel && (
              <View style={[styles.exDrawer, { marginLeft: 0, backgroundColor: colors.tile }]}>
                <View style={styles.titleRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 13, fontWeight: "700", color: colors.ink }}>
                      Gym photos ({scanPhotos.length}/6)
                    </Text>
                    <Text style={{ fontSize: 12, color: colors.muted }}>
                      Snap wide shots of your dumbbell rack, benches, and machines. Photos aren&apos;t stored.
                    </Text>
                  </View>
                  <Pressable onPress={() => setShowGymScanPanel(false)} hitSlop={8}>
                    <Text style={{ fontSize: 17, color: colors.secondary }}>×</Text>
                  </Pressable>
                </View>

                <View style={styles.pillsRow}>
                  {scanPhotos.map((ph) => (
                    <View
                      key={ph.id}
                      style={[styles.photoThumbBox, { borderColor: colors.borderStrong }]}
                    >
                      <Image source={{ uri: ph.uri }} style={styles.photoThumbImg} />
                      <Pressable
                        onPress={() =>
                          setScanPhotos((prev) => prev.filter((item) => item.id !== ph.id))
                        }
                        style={styles.photoThumbRemove}
                      >
                        <Text style={{ color: "#FFF", fontSize: 11, fontWeight: "700" }}>×</Text>
                      </Pressable>
                    </View>
                  ))}
                  {scanPhotos.length < 6 && (
                    <>
                      <Pressable
                        testID="scan-camera-btn"
                        onPress={() => void handleCaptureGymPhotoCamera()}
                        style={[styles.pillChip, { backgroundColor: colors.card, borderColor: colors.border }]}
                      >
                        <Text style={[styles.pillText, { color: colors.ink }]}>Camera</Text>
                      </Pressable>
                      <Pressable
                        testID="scan-library-btn"
                        onPress={() => void handleAddGymPhotosFromLibrary()}
                        style={[styles.pillChip, { backgroundColor: colors.card, borderColor: colors.border }]}
                      >
                        <Text style={[styles.pillText, { color: colors.ink }]}>+ Photos</Text>
                      </Pressable>
                    </>
                  )}
                </View>

                {scanPhotos.length > 0 && (
                  <View style={styles.pillsRow}>
                    <Pressable
                      testID="scan-analyze-btn"
                      onPress={() => void handleAnalyzeGymPhotos()}
                      style={[styles.pillChip, { backgroundColor: colors.accent, borderColor: colors.accent }]}
                    >
                      <Text style={styles.primaryChipText}>Analyze</Text>
                    </Pressable>
                    <Pressable
                      onPress={() => setScanPhotos([])}
                      style={[styles.pillChip, { backgroundColor: colors.card, borderColor: colors.border }]}
                    >
                      <Text style={[styles.pillText, { color: colors.ink }]}>Clear</Text>
                    </Pressable>
                  </View>
                )}
              </View>
            )}

            {/* Scan Review Diff Bar */}
            {scanPreview && (
              <View
                style={[
                  styles.exDrawer,
                  {
                    marginLeft: 0,
                    backgroundColor: colors.tile,
                    borderWidth: 1,
                    borderColor: colors.accent
                  }
                ]}
              >
                <Text style={{ fontSize: 13, fontWeight: "700", color: colors.ink }}>
                  Found {16 - missingCount} ·{" "}
                  {missingCount === 0
                    ? "All equipment detected"
                    : `Missing: ${missingItems
                        .slice(0, 5)
                        .map((i) => i.label)
                        .join(", ")}${missingCount > 5 ? ` +${missingCount - 5}` : ""}`}
                </Text>

                {scanPreview.saveAsNewOpen ? (
                  <View style={styles.linkRow}>
                    <TextInput
                      style={[
                        styles.inputBox,
                        {
                          flex: 1,
                          height: 36,
                          backgroundColor: colors.card,
                          borderColor: colors.borderStrong,
                          color: colors.ink
                        }
                      ]}
                      placeholder="New gym name"
                      placeholderTextColor={colors.muted}
                      value={scanPreview.newGymTitle}
                      onChangeText={(txt) =>
                        setScanPreview({ ...scanPreview, newGymTitle: txt })
                      }
                    />
                    <Pressable
                      onPress={() => void handleCommitScannedGym(true)}
                      style={[styles.pillChip, { backgroundColor: colors.accent, borderColor: colors.accent }]}
                    >
                      <Text style={styles.primaryChipText}>Save</Text>
                    </Pressable>
                    <Pressable
                      onPress={() => setScanPreview({ ...scanPreview, saveAsNewOpen: false })}
                      style={[styles.circleBtn, { backgroundColor: colors.card, borderColor: colors.border }]}
                    >
                      <Text style={{ color: colors.secondary }}>×</Text>
                    </Pressable>
                  </View>
                ) : (
                  <View style={styles.pillsRow}>
                    <Pressable
                      onPress={() => void handleCommitScannedGym(false)}
                      style={[styles.pillChip, { backgroundColor: colors.accent, borderColor: colors.accent }]}
                    >
                      <Text style={styles.primaryChipText}>Save to {activeGym.name}</Text>
                    </Pressable>
                    <Pressable
                      onPress={() => setScanPreview({ ...scanPreview, saveAsNewOpen: true })}
                      style={[styles.pillChip, { backgroundColor: colors.card, borderColor: colors.border }]}
                    >
                      <Text style={[styles.pillText, { color: colors.ink }]}>Save as new gym…</Text>
                    </Pressable>
                    <Pressable
                      onPress={() => setScanPreview(null)}
                      style={[styles.pillChip, { backgroundColor: colors.card, borderColor: colors.border }]}
                    >
                      <Text style={[styles.pillText, { color: colors.ink }]}>Discard</Text>
                    </Pressable>
                  </View>
                )}
              </View>
            )}

            {/* Unit-Aware Max DB & Cable Stack Step Pills */}
            <View style={[styles.pillsRow, { marginTop: 6 }]}>
              <Text style={[styles.microLabel, { color: colors.muted }]}>MAX DB</Text>
              {dbCapChoices.map((cap) => {
                const active =
                  displayedGym.availableCategories.includes("dumbbell") &&
                  displayedGym.increments.dumbbellMax === cap;
                return (
                  <Pressable
                    key={cap}
                    onPress={() => {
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
                    style={[
                      styles.pillChip,
                      {
                        height: 30,
                        paddingHorizontal: 10,
                        backgroundColor: active ? colors.accentSoft : colors.tile,
                        borderColor: active ? colors.accent : colors.border
                      }
                    ]}
                  >
                    <Text style={[styles.pillText, { color: active ? colors.accentText : colors.ink }]}>
                      {cap} {displayedGym.unitSystem}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <View style={styles.pillsRow}>
              <Text style={[styles.microLabel, { color: colors.muted }]}>CABLE STEP</Text>
              {cableStepChoices.map((step) => {
                const active = displayedGym.increments.cableStackStep === step;
                return (
                  <Pressable
                    key={step}
                    onPress={() => {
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
                    style={[
                      styles.pillChip,
                      {
                        height: 30,
                        paddingHorizontal: 10,
                        backgroundColor: active ? colors.accentSoft : colors.tile,
                        borderColor: active ? colors.accent : colors.border
                      }
                    ]}
                  >
                    <Text style={[styles.pillText, { color: active ? colors.accentText : colors.ink }]}>
                      {step} {displayedGym.unitSystem}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {!gymConfirmedAt && (
              <View
                style={[
                  styles.customPreviewCard,
                  { backgroundColor: colors.tile, borderColor: colors.borderStrong }
                ]}
              >
                <Text style={{ fontSize: 12.5, fontWeight: "700", color: colors.ink }}>
                  Start from a gym preset (or customize below):
                </Text>
                <View style={styles.pillsRow}>
                  {QUICK_GYM_PRESET_OPTIONS.map((opt) => {
                    const active =
                      activeGym.name.toLowerCase() === opt.gymName.toLowerCase();
                    return (
                      <Pressable
                        key={opt.id}
                        onPress={() => void handleApplyQuickPreset(opt)}
                        style={[
                          styles.pillChip,
                          {
                            height: 32,
                            backgroundColor: active ? colors.accentSoft : colors.card,
                            borderColor: active ? colors.accent : colors.border
                          }
                        ]}
                      >
                        <Text
                          style={[
                            styles.pillText,
                            { color: active ? colors.accentText : colors.ink }
                          ]}
                        >
                          {opt.chipLabel}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            )}

            {/* 16-Tile 2-Column Equipment Grid */}
            <Text style={[styles.microLabel, { color: colors.muted, marginTop: 4 }]}>
              EQUIPMENT · TAP TO MARK UNAVAILABLE OR NOT YOUR STYLE
            </Text>
            <View style={styles.equipGrid}>
              {EQUIPMENT_GRID_ITEMS.map((item) => {
                const on = isEquipmentItemEnabled(displayedGym, item);
                const detectedConf = scanPreview?.detectedConfidences[item.confKey];
                return (
                  <Pressable
                    key={item.id}
                    testID={`equip-${item.id}`}
                    onPress={() => {
                      const toggled = toggleEquipmentItem(displayedGym, item);
                      if (scanPreview) {
                        setScanPreview({ ...scanPreview, draftGym: toggled });
                      } else {
                        void saveGymUpdate(toggled);
                      }
                    }}
                    style={[
                      styles.equipTile,
                      {
                        backgroundColor: on ? colors.tile : "transparent",
                        borderColor: on ? colors.border : colors.borderStrong,
                        opacity: on ? 1 : 0.62
                      }
                    ]}
                  >
                    <ExerciseGlyph name={item.label} color={colors.ink} />
                    <Text style={[styles.equipLabel, { color: colors.ink }]} numberOfLines={1}>
                      {item.label}
                    </Text>
                    {detectedConf != null && (
                      <View
                        style={{
                          width: 7,
                          height: 7,
                          borderRadius: 4,
                          backgroundColor: detectedConf < 0.72 ? colors.warn : colors.accent
                        }}
                      />
                    )}
                    <View
                      style={[
                        styles.equipCheck,
                        { backgroundColor: on ? colors.accent : colors.tile }
                      ]}
                    >
                      <Text
                        style={{
                          color: on ? "#FFF" : colors.muted,
                          fontSize: 10.5,
                          fontWeight: "800"
                        }}
                      >
                        {on ? "✓" : "✕"}
                      </Text>
                    </View>
                  </Pressable>
                );
              })}
            </View>
          </View>
        )}
      </ScrollView>

      {/* Edge-to-Edge Fixed 3-Tab Bottom Navigation Bar */}
      <View
        style={[
          styles.bottomBar,
          {
            backgroundColor: colors.card,
            borderTopColor: colors.border,
            paddingBottom: Math.max(insets.bottom, 6)
          }
        ]}
      >
        {(
          [
            ["import", "Import"],
            ["routines", "Routines"],
            ["gym", "Gym"]
          ] as const
        ).map(([id, label]) => {
          const active = activeTab === id;
          const tone = active ? colors.accent : colors.muted;
          return (
            <Pressable
              key={id}
              testID={`tab-${id}`}
              onPress={() => setActiveTab(id)}
              style={styles.bottomTab}
            >
              <NavTabIcon id={id} color={tone} />
              <Text style={[styles.bottomTabLabel, { color: tone }]}>{label}</Text>
            </Pressable>
          );
        })}
      </View>

      {/* Simplified 2-Option Save to Hevy Sheet (Replace revealed on 4-routine cap) */}
      <Modal
        visible={showSaveModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowSaveModal(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : undefined}
          style={styles.modalBackdrop}
        >
          <View
            style={[
              styles.modalSheet,
              {
                backgroundColor: colors.card,
                borderColor: colors.border,
                paddingBottom: Math.max(insets.bottom + 10, 22)
              }
            ]}
          >
            <View style={styles.titleRow}>
              <Text style={[styles.pageHeading, { color: colors.ink, fontSize: 18 }]}>
                Save to Hevy
              </Text>
              <Pressable
                onPress={() => setShowSaveModal(false)}
                style={[styles.circleBtn, { backgroundColor: colors.tile, borderColor: colors.border }]}
              >
                <Text style={{ color: colors.secondary, fontSize: 17 }}>×</Text>
              </Pressable>
            </View>

            {savePreflight && (
              <View
                style={[
                  styles.customPreviewCard,
                  { backgroundColor: colors.tile, borderColor: colors.border }
                ]}
              >
                <Text style={{ fontSize: 13, fontWeight: "700", color: colors.ink }}>
                  {savePreflight.headline}
                </Text>
                <Text style={{ fontSize: 12, color: colors.secondary }}>
                  {savePreflight.customLine}
                </Text>
                {savePreflight.capWarningLine ? (
                  <Text
                    style={{
                      fontSize: 12,
                      fontWeight: "600",
                      color: savePreflight.exceedsSetCap ? colors.err : colors.warn
                    }}
                  >
                    {savePreflight.capWarningLine}
                  </Text>
                ) : null}
                {savePreflight.duplicateWarningLine ? (
                  <Text style={{ fontSize: 12, fontWeight: "600", color: colors.warn }}>
                    {savePreflight.duplicateWarningLine}
                  </Text>
                ) : null}
              </View>
            )}

            <View style={styles.pillsRow}>
              <Pressable
                onPress={() => setSyncMode("create")}
                style={[
                  styles.pillChip,
                  {
                    backgroundColor: syncMode === "create" ? colors.accentSoft : colors.tile,
                    borderColor: syncMode === "create" ? colors.accent : colors.border
                  }
                ]}
              >
                <Text
                  style={[
                    styles.pillText,
                    { color: syncMode === "create" ? colors.accentText : colors.ink }
                  ]}
                >
                  New routine
                </Text>
              </Pressable>

              <Pressable
                onPress={() => {
                  setSyncMode("append");
                  if (!targetRoutineId) {
                    const firstSafe = routines.find((r) => !isProtectedRoutine(r));
                    setTargetRoutineId(firstSafe?.id ?? null);
                  }
                }}
                style={[
                  styles.pillChip,
                  {
                    backgroundColor: syncMode === "append" ? colors.accentSoft : colors.tile,
                    borderColor: syncMode === "append" ? colors.accent : colors.border
                  }
                ]}
              >
                <Text
                  style={[
                    styles.pillText,
                    { color: syncMode === "append" ? colors.accentText : colors.ink }
                  ]}
                >
                  Add to routine
                </Text>
              </Pressable>

              {showReplaceOption && (
                <Pressable
                  onPress={() => setSyncMode("replace")}
                  style={[
                    styles.pillChip,
                    {
                      backgroundColor: syncMode === "replace" ? colors.accentSoft : colors.tile,
                      borderColor: syncMode === "replace" ? colors.accent : colors.border
                    }
                  ]}
                >
                  <Text
                    style={[
                      styles.pillText,
                      { color: syncMode === "replace" ? colors.accentText : colors.ink }
                    ]}
                  >
                    Replace
                  </Text>
                </Pressable>
              )}
            </View>

            {syncMode === "create" ? (
              <View style={styles.innerStack}>
                <View style={styles.pillsRow}>
                  <Pressable
                    onPress={() => setFolderMode("none")}
                    style={[
                      styles.pillChip,
                      {
                        backgroundColor: folderMode === "none" ? colors.accentSoft : colors.tile,
                        borderColor: folderMode === "none" ? colors.accent : colors.border
                      }
                    ]}
                  >
                    <Text style={[styles.pillText, { color: colors.ink }]}>My Routines</Text>
                  </Pressable>
                  {folders.map((f) => {
                    const active = folderMode === "existing" && selectedFolderId === f.id;
                    return (
                      <Pressable
                        key={f.id}
                        onPress={() => {
                          setFolderMode("existing");
                          setSelectedFolderId(f.id);
                        }}
                        style={[
                          styles.pillChip,
                          {
                            backgroundColor: active ? colors.accentSoft : colors.tile,
                            borderColor: active ? colors.accent : colors.border
                          }
                        ]}
                      >
                        <Text style={[styles.pillText, { color: colors.ink }]}>{f.title}</Text>
                      </Pressable>
                    );
                  })}
                  <Pressable
                    onPress={() => setFolderMode("new")}
                    style={[
                      styles.pillChip,
                      {
                        backgroundColor: folderMode === "new" ? colors.accentSoft : colors.tile,
                        borderColor: folderMode === "new" ? colors.accent : colors.border
                      }
                    ]}
                  >
                    <Text style={[styles.pillText, { color: colors.ink }]}>+ Folder</Text>
                  </Pressable>
                </View>
                {folderMode === "new" && (
                  <TextInput
                    style={[
                      styles.inputBox,
                      {
                        height: 40,
                        backgroundColor: colors.bg,
                        borderColor: colors.borderStrong,
                        color: colors.ink
                      }
                    ]}
                    placeholder="Folder name"
                    placeholderTextColor={colors.muted}
                    value={newFolderTitle}
                    onChangeText={setNewFolderTitle}
                  />
                )}
                {!showReplaceOption && routines.length >= 4 && (
                  <Pressable
                    onPress={() => {
                      const firstSafe = routines.find((r) => !isProtectedRoutine(r));
                      setShowReplaceOption(true);
                      setSyncMode("replace");
                      setTargetRoutineId(firstSafe?.id ?? routines[0]?.id ?? null);
                    }}
                    style={{ paddingVertical: 2 }}
                  >
                    <Text
                      style={{
                        fontSize: 12,
                        color: colors.muted,
                        textDecorationLine: "underline"
                      }}
                    >
                      At 4-routine free limit? Replace an existing routine
                    </Text>
                  </Pressable>
                )}
              </View>
            ) : (
              <ScrollView style={{ maxHeight: 190 }}>
                {routines.length === 0 ? (
                  <Text style={{ fontSize: 13, color: colors.muted }}>
                    No existing routines found — choose New routine.
                  </Text>
                ) : (
                  routines.map((r) => {
                    const locked = isProtectedRoutine(r);
                    const chosen = targetRoutineId === r.id;
                    return (
                      <Pressable
                        key={r.id}
                        disabled={locked}
                        onPress={() => setTargetRoutineId(r.id)}
                        style={[
                          styles.equipTile,
                          {
                            width: "100%",
                            marginBottom: 6,
                            opacity: locked ? 0.45 : 1,
                            backgroundColor: chosen ? colors.accentSoft : colors.tile,
                            borderColor: chosen ? colors.accent : colors.border
                          }
                        ]}
                      >
                        <Text style={[styles.equipLabel, { color: colors.ink }]}>{r.title}</Text>
                        <Text style={{ fontSize: 12, color: colors.secondary }}>
                          {locked ? "Protected" : `${r.exerciseCount} exercises`}
                        </Text>
                      </Pressable>
                    );
                  })
                )}
                {!showReplaceOption && routines.length >= 4 && (
                  <Pressable
                    onPress={() => {
                      setShowReplaceOption(true);
                      setSyncMode("replace");
                    }}
                    style={{ paddingVertical: 4 }}
                  >
                    <Text
                      style={{
                        fontSize: 12,
                        color: colors.muted,
                        textDecorationLine: "underline"
                      }}
                    >
                      At 4-routine free limit? Replace an existing routine
                    </Text>
                  </Pressable>
                )}
              </ScrollView>
            )}

            <Pressable
              testID="confirm-save-btn"
              disabled={Boolean(savePreflight?.exceedsSetCap)}
              onPress={() => void handleSaveToHevy()}
              style={[
                styles.primaryPillBtn,
                {
                  backgroundColor: colors.accent,
                  opacity: savePreflight?.exceedsSetCap ? 0.5 : 1
                }
              ]}
            >
              <Text style={styles.primaryPillText}>
                {savedReceipt ? "Confirm & Save Copy" : "Confirm & Save"}
              </Text>
            </Pressable>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Consolidated Settings & Onboarding Sheet */}
      <Modal
        visible={showSettingsModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowSettingsModal(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : undefined}
          style={styles.modalBackdrop}
        >
          <View
            style={[
              styles.modalSheet,
              {
                backgroundColor: colors.card,
                borderColor: colors.border,
                paddingBottom: Math.max(insets.bottom + 10, 22)
              }
            ]}
          >
            <View style={styles.titleRow}>
              <Text style={[styles.pageHeading, { color: colors.ink, fontSize: 18 }]}>
                Settings
              </Text>
              <Pressable
                testID="close-settings-btn"
                onPress={() => setShowSettingsModal(false)}
                style={[styles.circleBtn, { backgroundColor: colors.tile, borderColor: colors.border }]}
              >
                <Text style={{ color: colors.secondary, fontSize: 17 }}>×</Text>
              </Pressable>
            </View>

            <View style={[styles.modeSwitch, { backgroundColor: colors.tile }]}>
              <Pressable
                testID="settings-tab-prefs"
                onPress={() => setSettingsTab("prefs")}
                style={[styles.modeBtn, { height: 38 }, settingsTab === "prefs" && { backgroundColor: colors.card }]}
              >
                <Text
                  style={[
                    styles.modeBtnText,
                    { fontSize: 13, color: settingsTab === "prefs" ? colors.ink : colors.secondary }
                  ]}
                >
                  Preferences
                </Text>
              </Pressable>
              <Pressable
                testID="settings-tab-guide"
                onPress={() => setSettingsTab("guide")}
                style={[styles.modeBtn, { height: 38 }, settingsTab === "guide" && { backgroundColor: colors.card }]}
              >
                <Text
                  style={[
                    styles.modeBtnText,
                    { fontSize: 13, color: settingsTab === "guide" ? colors.ink : colors.secondary }
                  ]}
                >
                  Setup &amp; Guide
                </Text>
              </Pressable>
            </View>

            <ScrollView
              style={{ maxHeight: 470 }}
              contentContainerStyle={{ gap: 11 }}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              {settingsTab === "guide" ? (
                <View style={{ gap: 9 }}>
                  <View style={styles.titleRow}>
                    <Text style={{ fontSize: 12, fontWeight: "700", color: colors.muted }}>
                      Setup checklist
                    </Text>
                    <Text style={{ fontSize: 12, fontWeight: "700", color: colors.muted }}>
                      {setupChecklist.progressLabel}
                    </Text>
                  </View>

                  {/* Step 1: Connect Hevy */}
                  <View
                    style={[
                      styles.setupStepCard,
                      { backgroundColor: colors.tile, borderColor: colors.border }
                    ]}
                  >
                    <View
                      style={[
                        styles.setupStepNum,
                        {
                          backgroundColor: setupChecklist.step1Connected ? colors.okBg : colors.card,
                          borderColor: setupChecklist.step1Connected ? colors.okBorder : colors.borderStrong
                        }
                      ]}
                    >
                      <Text
                        style={{
                          fontSize: 11.5,
                          fontWeight: "700",
                          color: setupChecklist.step1Connected ? colors.ok : colors.secondary
                        }}
                      >
                        {setupChecklist.step1Connected ? "✓" : "1"}
                      </Text>
                    </View>
                    <View style={{ flex: 1, gap: 3 }}>
                      <View style={styles.titleRow}>
                        <Text style={{ fontSize: 13.5, fontWeight: "700", color: colors.ink }}>
                          Connect Hevy
                        </Text>
                        {setupChecklist.step1Connected ? (
                          <Text style={{ fontSize: 12, fontWeight: "700", color: colors.ok }}>
                            @{hevyUsername ?? "connected"}
                          </Text>
                        ) : (
                          <Pressable
                            onPress={() => {
                              setShowSettingsModal(false);
                              void handleConnectHevy();
                            }}
                            style={[
                              styles.pillChip,
                              {
                                height: 44,
                                paddingHorizontal: 14,
                                backgroundColor: colors.accent,
                                borderColor: colors.accent
                              }
                            ]}
                          >
                            <Text style={styles.primaryChipText}>Connect</Text>
                          </Pressable>
                        )}
                      </View>
                      <Text style={{ fontSize: 12, color: colors.secondary }}>
                        Creates custom exercises &amp; saves routines to Hevy. You train &amp; log sets in the Hevy app.
                      </Text>
                    </View>
                  </View>

                  {/* Step 2: Set Up Your Gym */}
                  <View
                    style={[
                      styles.setupStepCard,
                      { backgroundColor: colors.tile, borderColor: colors.border }
                    ]}
                  >
                    <View
                      style={[
                        styles.setupStepNum,
                        {
                          backgroundColor: setupChecklist.step2GymConfirmed ? colors.okBg : colors.card,
                          borderColor: setupChecklist.step2GymConfirmed
                            ? colors.okBorder
                            : colors.borderStrong
                        }
                      ]}
                    >
                      <Text
                        style={{
                          fontSize: 11.5,
                          fontWeight: "700",
                          color: setupChecklist.step2GymConfirmed ? colors.ok : colors.secondary
                        }}
                      >
                        {setupChecklist.step2GymConfirmed ? "✓" : "2"}
                      </Text>
                    </View>
                    <View style={{ flex: 1, gap: 3 }}>
                      <View style={styles.titleRow}>
                        <Text style={{ fontSize: 13.5, fontWeight: "700", color: colors.ink }}>
                          Set Up Your Gym
                        </Text>
                        <Pressable
                          onPress={() => {
                            setShowSettingsModal(false);
                            setActiveTab("gym");
                          }}
                          style={[
                            styles.pillChip,
                            {
                              height: 44,
                              paddingHorizontal: 14,
                              backgroundColor: colors.card,
                              borderColor: colors.border
                            }
                          ]}
                        >
                          <Text style={[styles.pillText, { color: colors.ink }]}>Open Gym</Text>
                        </Pressable>
                      </View>
                      <Text style={{ fontSize: 12, color: colors.secondary }}>
                        Active: {activeGymChipText} ({activeGym.unitSystem}). Scan up to 6 photos or toggle missing gear once so every reel auto-adapts.
                      </Text>
                    </View>
                  </View>

                  {/* Step 3: AI access */}
                  <View
                    style={[
                      styles.setupStepCard,
                      { backgroundColor: colors.tile, borderColor: colors.border }
                    ]}
                  >
                    <View
                      style={[
                        styles.setupStepNum,
                        {
                          backgroundColor: setupChecklist.step3AiReady ? colors.okBg : colors.card,
                          borderColor: setupChecklist.step3AiReady
                            ? colors.okBorder
                            : colors.borderStrong
                        }
                      ]}
                    >
                      <Text
                        style={{
                          fontSize: 11.5,
                          fontWeight: "700",
                          color: setupChecklist.step3AiReady ? colors.ok : colors.secondary
                        }}
                      >
                        {setupChecklist.step3AiReady ? "✓" : "3"}
                      </Text>
                    </View>
                    <View style={{ flex: 1, gap: 3 }}>
                      <View style={styles.titleRow}>
                        <Text style={{ fontSize: 13.5, fontWeight: "700", color: colors.ink }}>
                          AI access
                        </Text>
                        <Pressable
                          onPress={() => {
                            setSettingsTab("prefs");
                            if (!byokKey.trim()) {
                              setKeyMode("mine");
                              void persistLocal({ aiKeyMode: "mine" });
                            }
                          }}
                          style={[
                            styles.pillChip,
                            {
                              height: 44,
                              paddingHorizontal: 14,
                              backgroundColor: colors.card,
                              borderColor: colors.border
                            }
                          ]}
                        >
                          <Text style={[styles.pillText, { color: colors.ink }]}>
                            {keyMode === "mine" && byokKey.trim() ? "Manage key" : "Add free key"}
                          </Text>
                        </Pressable>
                      </View>
                      <Text style={{ fontSize: 12, color: colors.secondary }}>
                        {keyMode === "mine" && byokKey.trim()
                          ? "Using your personal Google AI Studio key (stored in device SecureStore)."
                          : keyMode === "off"
                            ? "Text-only mode ($0). Switch to Shared (free) or add a free Google AI Studio key for video & photo scans."
                            : "Works out of the box on Shared (free) — or add a free Google AI Studio key in 15s for unlimited scans."}
                      </Text>
                    </View>
                  </View>

                  {/* Step 4: Phone Share Sheet */}
                  <View
                    style={[
                      styles.setupStepCard,
                      { backgroundColor: colors.tile, borderColor: colors.border }
                    ]}
                  >
                    <View
                      style={[
                        styles.setupStepNum,
                        {
                          backgroundColor: setupChecklist.step4ShareReady ? colors.okBg : colors.card,
                          borderColor: setupChecklist.step4ShareReady
                            ? colors.okBorder
                            : colors.borderStrong
                        }
                      ]}
                    >
                      <Text
                        style={{
                          fontSize: 11.5,
                          fontWeight: "700",
                          color: setupChecklist.step4ShareReady ? colors.ok : colors.secondary
                        }}
                      >
                        {setupChecklist.step4ShareReady ? "✓" : "4"}
                      </Text>
                    </View>
                    <View style={{ flex: 1, gap: 3 }}>
                      <View style={styles.titleRow}>
                        <Text style={{ fontSize: 13.5, fontWeight: "700", color: colors.ink }}>
                          {Platform.OS === "android"
                            ? "Share From YouTube & IG"
                            : "Import From YouTube & IG"}
                        </Text>
                        <Pressable
                          onPress={() => {
                            const next = !showShareSteps;
                            setShowShareSteps(next);
                            if (next && Platform.OS !== "android" && !shareIntentSeen) {
                              setShareIntentSeen(true);
                              void persistLocal({ shareIntentSeen: true });
                            }
                          }}
                          style={[
                            styles.pillChip,
                            {
                              height: 44,
                              paddingHorizontal: 14,
                              backgroundColor: colors.card,
                              borderColor: colors.border
                            }
                          ]}
                        >
                          <Text style={[styles.pillText, { color: colors.ink }]}>
                            {showShareSteps ? "Hide" : "How to"}
                          </Text>
                        </Pressable>
                      </View>
                      <Text style={{ fontSize: 12, color: colors.secondary }}>
                        {Platform.OS === "android"
                          ? "Ready: share workout links or downloaded .mp4 reels directly to ReelToRack."
                          : setupChecklist.step4ShareReady
                            ? "Ready: copy any YouTube/Reel link and tap Paste, or pick a saved video from Photos."
                            : "Copy any YouTube/Reel link and tap Paste, or pick a saved video from Photos."}
                      </Text>
                      {showShareSteps && (
                        <View style={{ gap: 4, paddingTop: 3 }}>
                          <Text style={{ fontSize: 12, color: colors.secondary }}>
                            • Android: Tap Share in YouTube, Instagram, or Gallery → choose ReelToRack.
                          </Text>
                          <Text style={{ fontSize: 12, color: colors.secondary }}>
                            • iOS: Copy any YouTube/Reel link and tap Paste on Import, or tap Video file to pick a saved clip.
                          </Text>
                        </View>
                      )}
                    </View>
                  </View>

                  <View
                    style={[
                      styles.customPreviewCard,
                      { backgroundColor: colors.tile, borderColor: colors.border }
                    ]}
                  >
                    <Text style={{ fontSize: 12.5, fontWeight: "700", color: colors.ink }}>
                      Supported inputs
                    </Text>
                    <Text style={{ fontSize: 12, color: colors.secondary }}>
                      • YouTube &amp; Shorts: Paste link directly (moves, sets, supersets &amp; 🎥 timestamps).
                    </Text>
                    <Text style={{ fontSize: 12, color: colors.secondary }}>
                      • Instagram &amp; TikTok: Paste link, pick saved .mp4 video, or paste caption.
                    </Text>
                    <Text style={{ fontSize: 12, color: colors.secondary }}>
                      • Custom &amp; Complexes: Auto-creates missing Hevy exercises (guarded at Free tier&apos;s 7-custom &amp; 4-routine caps, with 1-tap Undo).
                    </Text>
                  </View>

                  <View style={styles.titleRow}>
                    <Pressable
                      onPress={() => {
                        setTipDismissed(false);
                        setQuickPresetDismissed(false);
                        void persistLocal({ tipDismissed: false });
                        setActiveTab("import");
                        setSourceMode("link");
                        setShowSettingsModal(false);
                      }}
                      style={[
                        styles.pillChip,
                        { height: 44, backgroundColor: colors.tile, borderColor: colors.border }
                      ]}
                    >
                      <Text style={[styles.pillText, { color: colors.ink }]}>Try sample reels</Text>
                    </Pressable>
                    <Pressable onPress={() => void RNLinking.openURL(`${API_BASE}/privacy`)} hitSlop={8}>
                      <Text style={{ fontSize: 12, color: colors.muted, textDecorationLine: "underline" }}>
                        Privacy
                      </Text>
                    </Pressable>
                  </View>
                </View>
              ) : (
                <>

            {/* Hevy Account */}
            <View style={[styles.settingsRow, { borderTopColor: colors.border }]}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.settingsLabel, { color: colors.ink }]}>Hevy Account</Text>
                <Text style={[styles.settingsSub, { color: colors.secondary }]}>
                  {hevyConnected ? `Connected as @${hevyUsername ?? "hevy"}` : "Not connected"}
                </Text>
              </View>
              {hevyConnected ? (
                <Pressable
                  testID="signout-btn"
                  onPress={() => {
                    setShowSettingsModal(false);
                    void handleSignOut();
                  }}
                  style={[styles.pillChip, { backgroundColor: colors.tile, borderColor: colors.border }]}
                >
                  <Text style={[styles.pillText, { color: colors.ink }]}>Sign out</Text>
                </Pressable>
              ) : (
                <Pressable
                  testID="connect-hevy-btn"
                  onPress={() => {
                    setShowSettingsModal(false);
                    void handleConnectHevy();
                  }}
                  style={[styles.pillChip, { backgroundColor: colors.accent, borderColor: colors.accent }]}
                >
                  <Text style={styles.primaryChipText}>Connect</Text>
                </Pressable>
              )}
            </View>

            {/* AI access: My key · Shared (free) · Off */}
            <View style={{ borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 11, gap: 8 }}>
              <View style={styles.titleRow}>
                <Text style={[styles.settingsLabel, { color: colors.ink }]}>AI access</Text>
                <View style={styles.authRow}>
                  {(
                    [
                      ["mine", "My key"],
                      ["free_pool", "Shared (free)"],
                      ["off", "Off"]
                    ] as const
                  ).map(([m, label]) => {
                    const active = keyMode === m;
                    return (
                      <Pressable
                        key={m}
                        testID={`ai-mode-${m}`}
                        onPress={() => {
                          setKeyMode(m);
                          setKeyRepairedHint(false);
                          void persistLocal({ aiKeyMode: m });
                        }}
                        style={[
                          styles.pillChip,
                          {
                            height: 34,
                            paddingHorizontal: 10,
                            backgroundColor: active ? colors.accentSoft : colors.tile,
                            borderColor: active ? colors.accent : colors.border
                          }
                        ]}
                      >
                        <Text
                          style={[
                            styles.pillText,
                            { color: active ? colors.accentText : colors.ink }
                          ]}
                        >
                          {label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              {keyRepairedHint && keyMode === "free_pool" ? (
                <Text style={{ fontSize: 11.5, color: colors.accentText }}>
                  Switched to Shared (free) because no personal key was saved on this device.
                </Text>
              ) : null}

              {keyMode === "mine" && (
                <>
                  <View style={styles.linkRow}>
                    <TextInput
                      testID="byok-input"
                      style={[
                        styles.inputBox,
                        {
                          flex: 1,
                          height: 38,
                          backgroundColor: colors.bg,
                          borderColor: colors.borderStrong,
                          color: colors.ink
                        }
                      ]}
                      placeholder="AIza..."
                      placeholderTextColor={colors.muted}
                      value={byokDraft}
                      onChangeText={(txt) => {
                        const cleaned = txt.replace(/["'\s]+/g, "");
                        setByokDraft(cleaned);
                        setByokKey(cleaned);
                        setKeyCheckState({ status: "idle" });
                        void writeSecureItem(SECURE_BYOK_KEY, cleaned || null);
                      }}
                      autoCapitalize="none"
                      autoCorrect={false}
                      secureTextEntry
                    />
                    <Pressable
                      testID="check-byok-btn"
                      onPress={() => void handleCheckKey()}
                      style={[
                        styles.pillChip,
                        { height: 38, backgroundColor: colors.accent, borderColor: colors.accent }
                      ]}
                    >
                      <Text style={styles.primaryChipText}>
                        {keyCheckState.status === "checking" ? "..." : "Check"}
                      </Text>
                    </Pressable>
                    {Boolean(byokDraft.trim() || byokKey.trim()) && (
                      <Pressable
                        testID="clear-byok-btn"
                        onPress={async () => {
                          setByokDraft("");
                          setByokKey("");
                          setKeyCheckState({ status: "idle" });
                          setKeyMode("free_pool");
                          await writeSecureItem(SECURE_BYOK_KEY, null);
                          await persistLocal({ aiKeyMode: "free_pool" });
                        }}
                        style={[
                          styles.pillChip,
                          { height: 38, backgroundColor: colors.tile, borderColor: colors.border }
                        ]}
                      >
                        <Text style={[styles.pillText, { color: colors.ink }]}>Clear</Text>
                      </Pressable>
                    )}
                  </View>

                  <View style={styles.titleRow}>
                    <Text style={{ fontSize: 11.5, color: colors.muted }}>
                      Stored in device SecureStore only
                    </Text>
                    <Pressable
                      onPress={() => void RNLinking.openURL("https://aistudio.google.com/apikey")}
                      hitSlop={8}
                    >
                      <Text style={{ fontSize: 12, fontWeight: "600", color: colors.accent }}>
                        Get a free key ↗
                      </Text>
                    </Pressable>
                  </View>

                  {keyCheckState.status !== "idle" && keyCheckState.message ? (
                    <Text
                      style={{
                        fontSize: 12,
                        fontWeight: "600",
                        color:
                          keyCheckState.status === "ok"
                            ? colors.ok
                            : keyCheckState.status === "quota"
                              ? colors.warn
                              : colors.err
                      }}
                    >
                      {keyCheckState.message}
                    </Text>
                  ) : null}
                  <Text style={{ fontSize: 11.5, color: colors.muted }}>
                    1. Open Google AI Studio ↗ · 2. Create free API key (no billing) · 3. Paste &amp; tap Check.
                  </Text>
                </>
              )}

              {keyMode === "free_pool" && (
                <View style={styles.titleRow}>
                  <Text style={[styles.settingsSub, { color: colors.secondary }]}>
                    Uses Shared (free) Gemini access
                  </Text>
                  <Pressable
                    onPress={() => void RNLinking.openURL("https://aistudio.google.com/apikey")}
                    hitSlop={8}
                  >
                    <Text style={{ fontSize: 12, fontWeight: "600", color: colors.accent }}>
                      Get your own free key ↗
                    </Text>
                  </Pressable>
                </View>
              )}

              {keyMode === "off" && (
                <Text style={[styles.settingsSub, { color: colors.secondary }]}>
                  Text &amp; caption parser only ($0, no AI calls).
                </Text>
              )}
            </View>

            {/* Appearance */}
            <View style={[styles.settingsRow, { borderTopColor: colors.border }]}>
              <Text style={[styles.settingsLabel, { color: colors.ink }]}>Appearance</Text>
              <View style={styles.authRow}>
                {(["light", "dark"] as const).map((mode) => {
                  const active = (mode === "dark") === isDark;
                  return (
                    <Pressable
                      key={mode}
                      testID={`theme-${mode}`}
                      onPress={() => {
                        setThemeOverride(mode);
                        void persistLocal({ themeOverride: mode });
                      }}
                      style={[
                        styles.pillChip,
                        {
                          backgroundColor: active ? colors.accentSoft : colors.tile,
                          borderColor: active ? colors.accent : colors.border
                        }
                      ]}
                    >
                      <Text style={[styles.pillText, { color: active ? colors.accentText : colors.ink }]}>
                        {mode === "light" ? "Light" : "Dark"}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            {/* Weight Units */}
            <View style={[styles.settingsRow, { borderTopColor: colors.border }]}>
              <Text style={[styles.settingsLabel, { color: colors.ink }]}>Units</Text>
              <View style={styles.authRow}>
                {(["lb", "kg"] as const).map((u) => {
                  const active = activeGym.unitSystem === u;
                  return (
                    <Pressable
                      key={u}
                      testID={`unit-${u}`}
                      onPress={() => void saveGymUpdate(convertGymUnitSystem(activeGym, u), true)}
                      style={[
                        styles.pillChip,
                        {
                          backgroundColor: active ? colors.accentSoft : colors.tile,
                          borderColor: active ? colors.accent : colors.border
                        }
                      ]}
                    >
                      <Text style={[styles.pillText, { color: active ? colors.accentText : colors.ink }]}>
                        {u}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            {/* Onboarding & Tips */}
            <View style={[styles.settingsRow, { borderTopColor: colors.border }]}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.settingsLabel, { color: colors.ink }]}>Onboarding</Text>
                {tipsReplayedInline ? (
                  <Text style={{ fontSize: 11.5, color: colors.ok, fontWeight: "600" }}>
                    ✓ Tips restored on Import
                  </Text>
                ) : null}
              </View>
              <View style={styles.authRow}>
                <Pressable
                  testID="open-guide-from-prefs-btn"
                  onPress={() => setSettingsTab("guide")}
                  style={[styles.pillChip, { backgroundColor: colors.tile, borderColor: colors.border }]}
                >
                  <Text style={[styles.pillText, { color: colors.ink }]}>Setup guide</Text>
                </Pressable>
                <Pressable
                  testID="replay-tips-btn"
                  onPress={() => {
                    setTipDismissed(false);
                    setQuickPresetDismissed(false);
                    setTipsReplayedInline(true);
                    void persistLocal({ tipDismissed: false });
                  }}
                  style={[styles.pillChip, { backgroundColor: colors.tile, borderColor: colors.border }]}
                >
                  <Text style={[styles.pillText, { color: colors.ink }]}>Replay tips</Text>
                </Pressable>
              </View>
            </View>

            {/* Active Gym Summary & Privacy */}
            <View style={[styles.titleRow, { paddingTop: 2 }]}>
              <Text style={{ fontSize: 12, color: colors.muted }}>
                Active gym: {activeGymChipText}
              </Text>
              <Pressable onPress={() => void RNLinking.openURL(`${API_BASE}/privacy`)} hitSlop={8}>
                <Text style={{ fontSize: 12, color: colors.muted, textDecorationLine: "underline" }}>
                  Privacy
                </Text>
              </Pressable>
            </View>
                </>
              )}
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

export default function ReelToRackMobileApp() {
  return (
    <SafeAreaProvider>
      <MainScreen />
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    paddingBottom: 10,
    borderBottomWidth: 1,
    gap: 8
  },
  brandRow: { flexDirection: "row", alignItems: "center", gap: 8, flexShrink: 1 },
  brandMark: {
    width: 32,
    height: 32,
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center"
  },
  brandMarkText: { color: "#FFF", fontSize: 12, fontWeight: "800" },
  brandName: { fontSize: 16.5, fontWeight: "700", letterSpacing: -0.3 },
  topActions: { flexDirection: "row", alignItems: "center", gap: 6 },
  settingsBtnWrap: { position: "relative" },
  settingsDot: {
    position: "absolute",
    top: -2,
    right: -2,
    width: 9,
    height: 9,
    borderRadius: 5,
    borderWidth: 2
  },
  settingsRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    paddingTop: 11,
    borderTopWidth: 1
  },
  settingsLabel: { fontSize: 14, fontWeight: "600" },
  settingsSub: { fontSize: 12, marginTop: 1 },
  circleBtn: {
    width: 34,
    height: 34,
    borderRadius: 9,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center"
  },
  pillChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    height: 34,
    paddingHorizontal: 11,
    borderRadius: 9,
    borderWidth: 1
  },
  pillText: { fontSize: 12.5, fontWeight: "600" },
  primaryChipText: { color: "#FFF", fontSize: 12.5, fontWeight: "700" },
  authRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  toastBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginHorizontal: 14,
    marginTop: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 14,
    borderWidth: 1
  },
  toastText: { flex: 1, fontSize: 13, fontWeight: "500" },
  tipStrip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 13,
    paddingVertical: 9,
    borderRadius: 12,
    borderWidth: 1
  },
  sampleStrip: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 6,
    paddingTop: 10,
    borderTopWidth: 1
  },
  sampleChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    height: 30,
    paddingHorizontal: 10,
    borderRadius: 8,
    borderWidth: 1
  },
  rescueBox: {
    padding: 11,
    borderRadius: 12,
    borderWidth: 1,
    gap: 8
  },
  setupStepCard: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    padding: 11,
    borderRadius: 12,
    borderWidth: 1
  },
  setupStepNum: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center"
  },
  customPreviewCard: {
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
    gap: 4
  },
  photoThumbBox: {
    position: "relative",
    width: 56,
    height: 56,
    borderRadius: 10,
    borderWidth: 1,
    overflow: "hidden"
  },
  photoThumbImg: { width: "100%", height: "100%" },
  photoThumbRemove: {
    position: "absolute",
    top: 2,
    right: 2,
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: "rgba(16, 24, 40, 0.78)",
    alignItems: "center",
    justifyContent: "center"
  },
  scrollContent: { padding: 14, paddingBottom: 32 },
  stack: { gap: 14 },
  innerStack: { gap: 12 },
  card: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 15,
    gap: 11
  },
  modeSwitch: {
    flexDirection: "row",
    padding: 4,
    borderRadius: 14,
    gap: 4
  },
  modeBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    height: 38,
    borderRadius: 11
  },
  modeBtnText: { fontSize: 13.5, fontWeight: "600" },
  linkRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  inputBox: {
    height: 46,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 14,
    fontSize: 14
  },
  textareaBox: {
    minHeight: 74,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 13.5,
    textAlignVertical: "top"
  },
  compactBtn: {
    height: 46,
    paddingHorizontal: 18,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center"
  },
  compactBtnText: { color: "#FFF", fontSize: 14, fontWeight: "700" },
  pillsRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 7 },
  splitGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    rowGap: 8
  },
  splitCard: {
    width: "48.6%",
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    paddingVertical: 10,
    paddingHorizontal: 11,
    borderRadius: 11,
    borderWidth: 1
  },
  splitIconBox: {
    width: 30,
    height: 30,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center"
  },
  splitLabel: { fontSize: 13.5, fontWeight: "600" },
  primaryPillBtn: {
    width: "100%",
    minHeight: 46,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 18
  },
  primaryPillText: { color: "#FFF", fontSize: 15, fontWeight: "700" },
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10
  },
  pageHeading: { fontSize: 20, fontWeight: "700", letterSpacing: -0.3 },
  workoutTitleInput: {
    flex: 1,
    fontSize: 18.5,
    fontWeight: "700",
    paddingVertical: 2
  },
  countSubtitle: { fontSize: 11.5, fontWeight: "700", letterSpacing: 0.4 },
  exRow: { paddingVertical: 10, gap: 8 },
  exMain: { flexDirection: "row", alignItems: "center", gap: 11 },
  rackNumBox: {
    width: 30,
    height: 30,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center"
  },
  rackNumText: { fontSize: 11.5, fontWeight: "700" },
  exBody: { flex: 1, gap: 2 },
  exName: { fontSize: 15, fontWeight: "600" },
  exMetaRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 },
  exMetaText: { fontSize: 13, fontVariant: ["tabular-nums"] },
  miniBadge: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6 },
  miniBadgeText: { fontSize: 11, fontWeight: "600" },
  exDrawer: {
    marginLeft: 41,
    padding: 10,
    borderRadius: 10,
    gap: 8
  },
  stepperGroup: {
    flexDirection: "row",
    alignItems: "center",
    height: 30,
    borderRadius: 8,
    borderWidth: 1,
    overflow: "hidden"
  },
  stepperBtn: {
    width: 28,
    height: "100%",
    alignItems: "center",
    justifyContent: "center"
  },
  stepperSym: { fontSize: 15, fontWeight: "700" },
  stepperVal: { paddingHorizontal: 7, fontSize: 12, fontWeight: "600", fontVariant: ["tabular-nums"] },
  emptyWrap: { alignItems: "center", justifyContent: "center", paddingVertical: 24 },
  microLabel: { fontSize: 11.5, fontWeight: "700", letterSpacing: 0.4 },
  equipGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    rowGap: 9
  },
  equipTile: {
    width: "48.6%",
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 11,
    paddingVertical: 11,
    borderRadius: 14,
    borderWidth: 1
  },
  equipLabel: { flex: 1, fontSize: 13, fontWeight: "600" },
  equipCheck: {
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center"
  },
  bottomBar: {
    flexDirection: "row",
    borderTopWidth: 1,
    paddingTop: 5
  },
  bottomTab: {
    flex: 1,
    minHeight: 50,
    alignItems: "center",
    justifyContent: "center",
    gap: 3
  },
  bottomTabLabel: { fontSize: 11, fontWeight: "600" },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.5)",
    justifyContent: "flex-end"
  },
  modalSheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    padding: 20,
    gap: 14
  }
});
