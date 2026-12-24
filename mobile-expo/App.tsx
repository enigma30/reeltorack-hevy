import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Linking as RNLinking,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useColorScheme,
  View
} from "react-native";
import { StatusBar } from "expo-status-bar";
import * as ImagePicker from "expo-image-picker";
import * as Linking from "expo-linking";
import * as SecureStore from "expo-secure-store";
import * as WebBrowser from "expo-web-browser";
import AsyncStorage from "@react-native-async-storage/async-storage";
import Svg, { Circle, Path, Polyline, Rect } from "react-native-svg";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";

WebBrowser.maybeCompleteAuthSession();

const API_BASE =
  process.env.EXPO_PUBLIC_API_BASE_URL ??
  "https://reeltorack-hevy-544992690643.us-central1.run.app";

const STORAGE_KEY = "reeltorack_mobile_state_v2";
const SECURE_VAULT_KEY = "rtr_hevy_vault_v1";
const SECURE_BYOK_KEY = "rtr_gemini_byok_v1";
const HEVY_MAX_SETS = 150;
const HEVY_FREE_CUSTOM_CAP = 7;

type TabId = "build" | "routines" | "gyms" | "activity";
type BuildMode = "video" | "plan";
type PlanFocus = "full_body" | "upper" | "lower" | "push" | "pull" | "conditioning";
type SyncMode = "create" | "append" | "replace";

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

interface CompiledSlot {
  slotIndex: number;
  originalMovementName: string;
  finalDisplayName: string;
  resolution: "NATIVE_MATCH" | "CUSTOM_MINT" | "NATIVE_FALLBACK";
  formattedTimestamp?: string | null;
  pinnedExerciseNotes: string;
  complexMultiplier?: number;
  fallbackNativeTemplate?: { id: string; title: string } | null;
  customDraft?: {
    exercise: { title: string; equipment_category: string; muscle_group: string };
  } | null;
  gymSwapApplied?: {
    originalMovement: string;
    adaptedMovement: string;
    reason: string;
  } | null;
}

interface RoutineSetWrite {
  type: string;
  weight_kg: number | null;
  reps: number | null;
  rep_range?: { start: number | null; end: number | null } | null;
}

interface CompiledPlan {
  gymProfileName: string;
  newCustomMintCount: number;
  existingCustomCount: number;
  slots: CompiledSlot[];
  hevyPostRoutinePayload: {
    routine: {
      title: string;
      notes?: string | null;
      exercises: Array<{
        exercise_template_id: string;
        sets: RoutineSetWrite[];
      }>;
    };
  };
}

interface VideoExtract {
  routineTitle: string;
  routineSummary?: string;
  estimatedMinutes?: number;
  [key: string]: unknown;
}

interface ExistingHevyRoutine {
  id: string;
  title: string;
  folderId: number | null;
  exerciseCount: number;
  totalSets: number;
  updatedAt: string | null;
}

interface ExistingHevyFolder {
  id: number;
  title: string;
}

interface SnapshotItem {
  snapshotId: string;
  hevyRoutineId: string;
  reason: string;
  summary: string;
  createdAtIso: string;
  previousRoutineBody?: unknown;
}

interface WebhookReceiptItem {
  workoutId: string;
  hevyRoutineId: string;
  processedAtIso: string;
  changesSummary: string[];
  totalMechanicalTonnageKg: number;
}

interface SelectedClipAsset {
  uri: string;
  fileName: string;
  mimeType: string;
  durationSec: number | null;
}

interface PersistedMobileState {
  themeOverride?: "light" | "dark" | null;
  activeGymId?: string;
  customGyms?: GymProfile[];
  deletedGymIds?: string[];
  localSnapshots?: SnapshotItem[];
}

const HARDWARE_LABELS: ReadonlyArray<{ key: HardwareKey; label: string }> = [
  { key: "barbell_olympic", label: "Olympic Barbell & Rack" },
  { key: "ez_curl_bar", label: "EZ-Curl Bar" },
  { key: "trap_bar", label: "Trap / Hex Bar" },
  { key: "smith_machine", label: "Smith Machine" },
  { key: "dual_adjustable_cable", label: "Dual Cable Crossover" },
  { key: "lat_pulldown_station", label: "Lat Pulldown" },
  { key: "seated_row_cable", label: "Seated Cable Row" },
  { key: "leg_press", label: "Leg Press" },
  { key: "hack_or_pendulum_squat", label: "Hack / Pendulum Squat" },
  { key: "leg_extension_curl", label: "Leg Extension / Leg Curl" },
  { key: "pec_deck_fly", label: "Pec Deck / Machine Fly" },
  { key: "pullup_bar", label: "Pull-Up Bar" },
  { key: "dip_bars", label: "Dip Bars" },
  { key: "adjustable_bench", label: "Adjustable Bench" }
];

const DEFAULT_GYMS: GymProfile[] = [
  {
    id: "commercial-no-ez-10stack",
    name: "Neighborhood Gym (No EZ-Bar · 10-lb Stacks)",
    source: "preset",
    unitSystem: "lb",
    availableCategories: ["none", "barbell", "dumbbell", "kettlebell", "machine", "plate", "resistance_band"],
    specificHardware: {
      barbell_olympic: true,
      ez_curl_bar: false,
      trap_bar: false,
      smith_machine: true,
      dual_adjustable_cable: true,
      lat_pulldown_station: true,
      seated_row_cable: true,
      leg_press: true,
      hack_or_pendulum_squat: false,
      leg_extension_curl: true,
      pec_deck_fly: true,
      pullup_bar: true,
      dip_bars: true,
      adjustable_bench: true
    },
    increments: {
      dumbbellMax: 80,
      dumbbellStep: 5,
      cableStackStep: 10,
      cableHasAddOnMicroWeight: false,
      barbellMinPlatePair: 5,
      machineStackStep: 15
    },
    scanNotes: ["Missing EZ curl bar and hack squat; 10-lb cable stack steps."]
  },
  {
    id: "commercial-full",
    name: "Full Commercial Gym",
    source: "preset",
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
      dumbbellMax: 120,
      dumbbellStep: 5,
      cableStackStep: 10,
      cableHasAddOnMicroWeight: true,
      barbellMinPlatePair: 5,
      machineStackStep: 10
    },
    scanNotes: ["Full Olympic racks, dual cables, machines, and 5-120 lb dumbbells."]
  },
  {
    id: "garage-rack",
    name: "Home Garage Rack",
    source: "preset",
    unitSystem: "lb",
    availableCategories: ["none", "barbell", "dumbbell", "kettlebell", "plate", "resistance_band"],
    specificHardware: {
      barbell_olympic: true,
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
      pullup_bar: true,
      dip_bars: false,
      adjustable_bench: true
    },
    increments: {
      dumbbellMax: 75,
      dumbbellStep: 5,
      cableStackStep: 10,
      cableHasAddOnMicroWeight: false,
      barbellMinPlatePair: 5,
      machineStackStep: 10
    },
    scanNotes: ["Power rack, Olympic barbell, pull-up bar, adjustable bench, 5-75 lb DBs."]
  },
  {
    id: "hotel-50lb-10stack",
    name: "Hotel Fitness Center (DBs <= 50 lb)",
    source: "preset",
    unitSystem: "lb",
    availableCategories: ["none", "dumbbell", "machine", "resistance_band"],
    specificHardware: {
      barbell_olympic: false,
      ez_curl_bar: false,
      trap_bar: false,
      smith_machine: false,
      dual_adjustable_cable: true,
      lat_pulldown_station: false,
      seated_row_cable: false,
      leg_press: false,
      hack_or_pendulum_squat: false,
      leg_extension_curl: false,
      pec_deck_fly: false,
      pullup_bar: true,
      dip_bars: false,
      adjustable_bench: true
    },
    increments: {
      dumbbellMax: 50,
      dumbbellStep: 5,
      cableStackStep: 10,
      cableHasAddOnMicroWeight: false,
      barbellMinPlatePair: 5,
      machineStackStep: 10
    },
    scanNotes: ["Dumbbells capped at 50 lb, dual cable stack (10-lb pin steps), bench."]
  }
];

const SAMPLE_WORKOUTS = [
  {
    id: "demo-youtube-science-push",
    tag: "YouTube · Custom Move",
    title: "Lengthened Push & Arm Hypertrophy",
    desc: "Matches standard lifts to Hevy's library, mints Katana Cable Tricep Extension, and adapts EZ-Bar work."
  },
  {
    id: "demo-ig-reel-bear-complex",
    tag: "IG Reel · Chained Complex",
    title: "DB Bear Complex & Arm Conditioning",
    desc: "Creates a 3-lift chained complex (RDL → Hang Clean → Push Press) + dumbbell & cable accessories."
  },
  {
    id: "demo-youtube-megagym-legs",
    tag: "YouTube · Equipment Swap",
    title: "Lower Body Hypertrophy",
    desc: "Automatically adapts Hack/Pendulum Squat and machine work when missing at your selected gym."
  }
] as const;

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

function isProtectedRoutine(r: ExistingHevyRoutine): boolean {
  const normalized = r.title.trim().toLowerCase();
  return normalized === "all" || r.exerciseCount >= 25;
}

function formatKgForUnit(kg: number | null | undefined, unit: "lb" | "kg"): string {
  if (kg == null || !Number.isFinite(kg) || kg <= 0) return "BW";
  if (unit === "kg") return `${Math.round(kg * 2) / 2} kg`;
  return `${Math.round(kg * 2.20462262)} lb`;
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
    if (value === null) {
      await SecureStore.deleteItemAsync(key);
    } else {
      await SecureStore.setItemAsync(key, value);
    }
  } catch {
    if (value === null) {
      await AsyncStorage.removeItem(key);
    } else {
      await AsyncStorage.setItem(key, value);
    }
  }
}

function TabIcon({ id, color }: { id: TabId; color: string }) {
  if (id === "build") {
    return (
      <Svg width={19} height={19} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2}>
        <Path d="M12 3v12m0 0 4-4m-4 4-4-4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
      </Svg>
    );
  }
  if (id === "routines") {
    return (
      <Svg width={19} height={19} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2}>
        <Rect x={3} y={4} width={18} height={5} rx={1} />
        <Rect x={3} y={13} width={18} height={7} rx={1} />
      </Svg>
    );
  }
  if (id === "gyms") {
    return (
      <Svg width={19} height={19} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2}>
        <Path d="M6.5 6.5v11M17.5 6.5v11M3 9v6M21 9v6M6.5 12h11" />
      </Svg>
    );
  }
  return (
    <Svg width={19} height={19} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2}>
      <Polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
    </Svg>
  );
}

function MainScreen() {
  const systemScheme = useColorScheme();
  const [themeOverride, setThemeOverride] = useState<"light" | "dark" | null>(null);
  const isDark = (themeOverride ?? (systemScheme === "dark" ? "dark" : "light")) === "dark";

  const colors = useMemo(
    () =>
      isDark
        ? {
            bg: "#121214",
            card: "#1A1B1F",
            elevated: "#212228",
            subtle: "#25272E",
            border: "#2A2C33",
            borderStrong: "#3A3D47",
            ink: "#F3F4F6",
            secondary: "#9CA3AF",
            muted: "#717682",
            accent: "#2684FF",
            accentSoft: "rgba(38, 132, 255, 0.16)",
            accentText: "#7CB4FF",
            ok: "#4ADE80",
            okBg: "rgba(22, 163, 74, 0.14)",
            okBorder: "rgba(74, 222, 128, 0.3)",
            warn: "#FBBF24",
            warnBg: "rgba(217, 119, 6, 0.14)",
            warnBorder: "rgba(251, 191, 36, 0.3)",
            err: "#F87171",
            errBg: "rgba(220, 38, 38, 0.15)"
          }
        : {
            bg: "#F4F5F7",
            card: "#FFFFFF",
            elevated: "#F8F9FB",
            subtle: "#EEF0F4",
            border: "#E5E7EB",
            borderStrong: "#D1D5DB",
            ink: "#111827",
            secondary: "#525B6A",
            muted: "#7C8594",
            accent: "#1D7AFC",
            accentSoft: "rgba(29, 122, 252, 0.1)",
            accentText: "#1558BC",
            ok: "#15803D",
            okBg: "#F0FDF4",
            okBorder: "#BBF7D0",
            warn: "#B45309",
            warnBg: "#FFFBEB",
            warnBorder: "#FDE68A",
            err: "#B91C1C",
            errBg: "#FEF2F2"
          },
    [isDark]
  );

  // Navigation & Auth State
  const [activeTab, setActiveTab] = useState<TabId>("build");
  const [buildMode, setBuildMode] = useState<BuildMode>("video");
  const [vaultToken, setVaultToken] = useState<string | null>(null);
  const [byokKey, setByokKey] = useState<string>("");
  const [byokDraft, setByokDraft] = useState<string>("");
  const [showByokModal, setShowByokModal] = useState(false);

  const [hevyConnected, setHevyConnected] = useState(false);
  const [hevyUsername, setHevyUsername] = useState<string | null>(null);
  const [remainingPool, setRemainingPool] = useState<number>(150);
  const [existingRoutines, setExistingRoutines] = useState<ExistingHevyRoutine[]>([]);
  const [existingFolders, setExistingFolders] = useState<ExistingHevyFolder[]>([]);
  const [serverSnapshots, setServerSnapshots] = useState<SnapshotItem[]>([]);
  const [webhookReceipts, setWebhookReceipts] = useState<WebhookReceiptItem[]>([]);

  // Persisted Local Gyms & Snapshots
  const [customGyms, setCustomGyms] = useState<GymProfile[]>([]);
  const [deletedGymIds, setDeletedGymIds] = useState<string[]>([]);
  const [activeGymId, setActiveGymId] = useState<string>("commercial-no-ez-10stack");
  const [localSnapshots, setLocalSnapshots] = useState<SnapshotItem[]>([]);
  const [storageHydrated, setStorageHydrated] = useState(false);

  const gyms = useMemo(() => {
    const customMap = new Map(customGyms.map((g) => [g.id, g]));
    const merged: GymProfile[] = [];
    for (const preset of DEFAULT_GYMS) {
      if (deletedGymIds.includes(preset.id)) continue;
      const customized = customMap.get(`custom-${preset.id}`) ?? customMap.get(preset.id);
      if (customized) {
        merged.push(customized);
        customMap.delete(customized.id);
      } else {
        merged.push(preset);
      }
    }
    for (const g of customMap.values()) {
      if (!deletedGymIds.includes(g.id)) merged.unshift(g);
    }
    return merged.length > 0 ? merged : DEFAULT_GYMS;
  }, [customGyms, deletedGymIds]);

  const activeGym = useMemo(
    () => gyms.find((g) => g.id === activeGymId) ?? gyms[0]!,
    [gyms, activeGymId]
  );

  const missingHardwareList = useMemo(
    () => HARDWARE_LABELS.filter((hw) => !activeGym.specificHardware[hw.key]),
    [activeGym]
  );

  // Build Tab State
  const [videoUrl, setVideoUrl] = useState("");
  const [showMoreImport, setShowMoreImport] = useState(false);
  const [selectedClip, setSelectedClip] = useState<SelectedClipAsset | null>(null);
  const [flowText, setFlowText] = useState("");
  const [planFocus, setPlanFocus] = useState<PlanFocus>("upper");
  const [planDuration, setPlanDuration] = useState<30 | 45 | 60>(45);

  const [extract, setExtract] = useState<VideoExtract | null>(null);
  const [plan, setPlan] = useState<CompiledPlan | null>(null);
  const [editableRoutineTitle, setEditableRoutineTitle] = useState("");
  const [useShortNames, setUseShortNames] = useState(true);
  const [slotOverrides, setSlotOverrides] = useState<Record<number, "CUSTOM_MINT" | "NATIVE_FALLBACK">>({});
  const [customExerciseTitles, setCustomExerciseTitles] = useState<Record<number, string>>({});
  const [editingSlotIdx, setEditingSlotIdx] = useState<number | null>(null);
  const [slotTitleDraft, setSlotTitleDraft] = useState("");

  // Save to Hevy Modal State
  const [showSaveModal, setShowSaveModal] = useState(false);
  const [syncMode, setSyncMode] = useState<SyncMode>("create");
  const [targetRoutineId, setTargetRoutineId] = useState<string | null>(null);
  const [folderMode, setFolderMode] = useState<"none" | "existing" | "new">("none");
  const [selectedFolderId, setSelectedFolderId] = useState<number | null>(null);
  const [newFolderTitle, setNewFolderTitle] = useState("ReelToRack");

  // Routines Tab Rename State
  const [renamingRoutineId, setRenamingRoutineId] = useState<string | null>(null);
  const [routineRenameDraft, setRoutineRenameDraft] = useState("");

  // Gyms Tab State
  const [newGymName, setNewGymName] = useState("");
  const [isRenamingGym, setIsRenamingGym] = useState(false);
  const [gymRenameDraft, setGymRenameDraft] = useState("");

  // Unified Status Banner
  const [busyMessage, setBusyMessage] = useState<string | null>(null);
  const [banner, setBanner] = useState<{
    kind: "ok" | "err";
    text: string;
    openHevy?: boolean;
  } | null>(null);

  const persistLocalState = useCallback(
    async (patch: Partial<PersistedMobileState>) => {
      try {
        const raw = await AsyncStorage.getItem(STORAGE_KEY);
        const current: PersistedMobileState = raw ? JSON.parse(raw) : {};
        const next: PersistedMobileState = { ...current, ...patch };
        await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore transient storage errors
      }
    },
    []
  );

  const buildHeaders = useCallback(
    (isJson = true, explicitVault?: string | null): Record<string, string> => {
      const hdrs: Record<string, string> = {};
      if (isJson) hdrs["Content-Type"] = "application/json";
      const token = explicitVault !== undefined ? explicitVault : vaultToken;
      if (token) hdrs["Authorization"] = `Bearer ${token}`;
      if (byokKey.trim()) hdrs["x-gemini-key"] = byokKey.trim();
      return hdrs;
    },
    [vaultToken, byokKey]
  );

  const refreshSession = useCallback(
    async (explicitVault?: string | null) => {
      try {
        const res = await fetch(`${API_BASE}/api/session`, {
          headers: buildHeaders(false, explicitVault)
        });
        if (!res.ok) return;
        const data = await res.json();
        setHevyConnected(Boolean(data.connected));
        setHevyUsername(data.username ?? null);
        if (typeof data.costShield?.remainingGlobalCalls === "number") {
          setRemainingPool(data.costShield.remainingGlobalCalls);
        }
        setExistingRoutines(Array.isArray(data.existingHevyRoutines) ? data.existingHevyRoutines : []);
        setExistingFolders(Array.isArray(data.existingHevyFolders) ? data.existingHevyFolders : []);
        setServerSnapshots(Array.isArray(data.snapshots) ? data.snapshots : []);
        setWebhookReceipts(Array.isArray(data.webhookReceipts) ? data.webhookReceipts : []);

        if (typeof data.mobileVaultToken === "string" && data.mobileVaultToken) {
          setVaultToken(data.mobileVaultToken);
          await writeSecureItem(SECURE_VAULT_KEY, data.mobileVaultToken);
        }
      } catch {
        // Offline / transient network tolerance
      }
    },
    [buildHeaders]
  );

  // Hydrate persisted state & OAuth vault on mount
  useEffect(() => {
    void (async () => {
      try {
        const [savedRaw, savedVault, savedByok] = await Promise.all([
          AsyncStorage.getItem(STORAGE_KEY),
          readSecureItem(SECURE_VAULT_KEY),
          readSecureItem(SECURE_BYOK_KEY)
        ]);
        if (savedRaw) {
          const parsed: PersistedMobileState = JSON.parse(savedRaw);
          if (parsed.themeOverride) setThemeOverride(parsed.themeOverride);
          if (Array.isArray(parsed.customGyms)) setCustomGyms(parsed.customGyms);
          if (Array.isArray(parsed.deletedGymIds)) setDeletedGymIds(parsed.deletedGymIds);
          if (parsed.activeGymId) setActiveGymId(parsed.activeGymId);
          if (Array.isArray(parsed.localSnapshots)) setLocalSnapshots(parsed.localSnapshots);
        }
        if (savedByok) {
          setByokKey(savedByok);
          setByokDraft(savedByok);
        }
        if (savedVault) {
          setVaultToken(savedVault);
        }
        setStorageHydrated(true);
        await refreshSession(savedVault);
      } catch {
        setStorageHydrated(true);
      }
    })();
  }, []);

  // Load initial sample blueprint once hydrated
  useEffect(() => {
    if (!storageHydrated || plan) return;
    void compileFromSample("demo-youtube-science-push", true);
  }, [storageHydrated]);

  const consumeOAuthReturnUrl = useCallback(
    async (incomingUrl: string | null) => {
      if (!incomingUrl) return;
      try {
        const parsed = new URL(incomingUrl);
        const status = parsed.searchParams.get("hevy");
        const vault = parsed.searchParams.get("vault");
        const username = parsed.searchParams.get("username");
        if (status === "connected" && vault) {
          setVaultToken(vault);
          await writeSecureItem(SECURE_VAULT_KEY, vault);
          if (username) {
            setHevyConnected(true);
            setHevyUsername(username);
          }
          await refreshSession(vault);
          setBanner({
            kind: "ok",
            text: `Connected to Hevy${username ? ` as @${username}` : ""}.`
          });
        } else if (status && status !== "connected") {
          setBanner({ kind: "err", text: `Hevy sign-in did not complete (${status}).` });
        }
      } catch {
        // Ignore unrelated deep links
      }
    },
    [refreshSession]
  );

  // Listen for OS deep-link return (`reeltorack://oauth?...`)
  useEffect(() => {
    const sub = Linking.addEventListener("url", (ev) => {
      void consumeOAuthReturnUrl(ev.url);
    });
    return () => sub.remove();
  }, [consumeOAuthReturnUrl]);

  const handleConnectHevy = async () => {
    setBanner(null);
    const returnUrl = Linking.createURL("oauth");
    const startUrl = `${API_BASE}/api/hevy/oauth/start?mobile_redirect=${encodeURIComponent(returnUrl)}`;
    try {
      const result = await WebBrowser.openAuthSessionAsync(startUrl, returnUrl);
      if (result.type === "success" && result.url) {
        await consumeOAuthReturnUrl(result.url);
      }
    } catch {
      await RNLinking.openURL(startUrl);
    }
  };

  const handleSignOutHevy = async () => {
    setVaultToken(null);
    setHevyConnected(false);
    setHevyUsername(null);
    setExistingRoutines([]);
    setExistingFolders([]);
    await writeSecureItem(SECURE_VAULT_KEY, null);
    setBanner({ kind: "ok", text: "Signed out of Hevy on this device." });
  };

  const recompileDeterministic = useCallback(
    async (
      targetExtract: VideoExtract | null,
      targetGym: GymProfile,
      overrides: Record<number, "CUSTOM_MINT" | "NATIVE_FALLBACK">,
      shortNames: boolean,
      exTitles: Record<number, string>
    ) => {
      if (!targetExtract) return;
      try {
        const res = await fetch(`${API_BASE}/api/routines/compile`, {
          method: "POST",
          headers: buildHeaders(true),
          body: JSON.stringify({
            extract: targetExtract,
            gymProfile: targetGym,
            slotResolutionOverrides: overrides,
            useShortNames: shortNames,
            customExerciseTitles: exTitles
          })
        });
        const data = await res.json();
        if (res.ok && data.plan) {
          setPlan(data.plan);
          setEditableRoutineTitle(cleanArrows(data.plan.hevyPostRoutinePayload.routine.title));
        }
      } catch {
        // Keep current plan if offline
      }
    },
    [buildHeaders]
  );

  const applyExtractAndPlan = (nextExtract: VideoExtract, nextPlan: CompiledPlan) => {
    setExtract(nextExtract);
    setPlan(nextPlan);
    setSlotOverrides({});
    setCustomExerciseTitles({});
    setEditingSlotIdx(null);
    setEditableRoutineTitle(cleanArrows(nextPlan.hevyPostRoutinePayload.routine.title));
  };

  const compileFromSample = async (scenarioId: string, silent = false) => {
    if (!silent) {
      setBanner(null);
      setBusyMessage("Loading workout & adapting for your gym...");
    }
    try {
      const res = await fetch(`${API_BASE}/api/video/extract`, {
        method: "POST",
        headers: buildHeaders(true),
        body: JSON.stringify({
          demoScenarioId: scenarioId,
          gymProfile: activeGym,
          useShortNames
        })
      });
      const data = await res.json();
      if (!res.ok || !data.plan || !data.extract) {
        if (!silent) setBanner({ kind: "err", text: data.error ?? "Could not load sample." });
        return;
      }
      applyExtractAndPlan(data.extract, data.plan);
      if (!silent) {
        setBanner({
          kind: "ok",
          text: `Adapted ${data.plan.slots.length} exercises for ${activeGym.name.split("(")[0]!.trim()}.`
        });
      }
    } catch {
      if (!silent) setBanner({ kind: "err", text: "Network error reaching ReelToRack." });
    } finally {
      if (!silent) setBusyMessage(null);
    }
  };

  const handleImportUrl = async () => {
    const trimmed = videoUrl.trim();
    if (!trimmed || !isValidVideoUrl(trimmed)) {
      setBanner({
        kind: "err",
        text: "Paste a valid YouTube, YouTube Shorts, Instagram Reel, or TikTok link."
      });
      return;
    }
    setBanner(null);
    setBusyMessage("Analyzing workout video & adapting for your gym...");
    try {
      const res = await fetch(`${API_BASE}/api/video/extract`, {
        method: "POST",
        headers: buildHeaders(true),
        body: JSON.stringify({
          url: trimmed,
          gymProfile: activeGym,
          useShortNames
        })
      });
      const data = await res.json();
      if (data.status === "NEEDS_CLIP_UPLOAD") {
        setShowMoreImport(true);
        setBanner({
          kind: "err",
          text:
            data.reason ??
            "This social link requires login — pick your saved .mp4 Reel clip or paste the exercises below."
        });
        return;
      }
      if (!res.ok || !data.plan || !data.extract) {
        setBanner({ kind: "err", text: data.error ?? "Could not import video link." });
        return;
      }
      applyExtractAndPlan(data.extract, data.plan);
      setBanner({
        kind: "ok",
        text: `Imported ${data.plan.slots.length} exercises for ${activeGym.name.split("(")[0]!.trim()}.`
      });
      void refreshSession();
    } catch {
      setBanner({ kind: "err", text: "Network error while analyzing video URL." });
    } finally {
      setBusyMessage(null);
    }
  };

  const handlePickSavedReelVideo = async () => {
    setBanner(null);
    const picked = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["videos"],
      quality: 0.8
    });
    if (picked.canceled || !picked.assets?.[0]) return;
    const asset = picked.assets[0];
    setSelectedClip({
      uri: asset.uri,
      fileName: asset.fileName || `workout-reel-${Date.now().toString(36)}.mp4`,
      mimeType: asset.mimeType || "video/mp4",
      durationSec: asset.duration ? Math.round(asset.duration / 1000) : null
    });
  };

  const handleExtractSelectedVideo = async () => {
    if (!selectedClip) return;
    setBanner(null);
    setBusyMessage(`Uploading & analyzing ${selectedClip.fileName}...`);
    try {
      const form = new FormData();
      form.append("file", {
        uri: selectedClip.uri,
        name: selectedClip.fileName,
        type: selectedClip.mimeType
      } as unknown as Blob);
      form.append("gymProfile", JSON.stringify(activeGym));
      if (flowText.trim()) {
        form.append("captionHint", flowText.trim());
      }
      const res = await fetch(`${API_BASE}/api/video/extract`, {
        method: "POST",
        headers: buildHeaders(false),
        body: form
      });
      const data = await res.json();
      if (!res.ok || !data.plan || !data.extract) {
        setBanner({ kind: "err", text: data.error ?? "Could not analyze video clip." });
        return;
      }
      applyExtractAndPlan(data.extract, data.plan);
      setBanner({
        kind: "ok",
        text: `Extracted ${data.plan.slots.length} exercises from ${selectedClip.fileName}.`
      });
      void refreshSession();
    } catch {
      setBanner({ kind: "err", text: "Upload failed. Check your connection and try again." });
    } finally {
      setBusyMessage(null);
    }
  };

  const handleCompileTextFlow = async () => {
    if (!flowText.trim()) {
      setBanner({ kind: "err", text: "Enter at least one exercise or compound flow." });
      return;
    }
    setBanner(null);
    setBusyMessage("Matching exercises & adapting to your gym...");
    try {
      const res = await fetch(`${API_BASE}/api/video/extract`, {
        method: "POST",
        headers: buildHeaders(true),
        body: JSON.stringify({
          textPrompt: flowText.trim(),
          gymProfile: activeGym,
          useShortNames
        })
      });
      const data = await res.json();
      if (!res.ok || !data.plan || !data.extract) {
        setBanner({ kind: "err", text: data.error ?? "Could not compile exercise list." });
        return;
      }
      applyExtractAndPlan(data.extract, data.plan);
      setBanner({
        kind: "ok",
        text: `Compiled ${data.plan.slots.length} exercises for ${activeGym.name.split("(")[0]!.trim()}.`
      });
    } catch {
      setBanner({ kind: "err", text: "Network error compiling exercise flow." });
    } finally {
      setBusyMessage(null);
    }
  };

  const handleGenerateGymPlan = async (gymOverride?: GymProfile) => {
    const targetGym = gymOverride ?? activeGym;
    setBanner(null);
    setBusyMessage(`Building ${planDuration}-min ${planFocus.replace("_", " ")} routine...`);
    try {
      const res = await fetch(`${API_BASE}/api/routines/plan`, {
        method: "POST",
        headers: buildHeaders(true),
        body: JSON.stringify({
          gymProfile: targetGym,
          focus: planFocus,
          durationMinutes: planDuration,
          useShortNames
        })
      });
      const data = await res.json();
      if (!res.ok || !data.plan || !data.extract) {
        setBanner({ kind: "err", text: data.error ?? "Could not generate gym routine." });
        return;
      }
      applyExtractAndPlan(data.extract, data.plan);
      setBanner({
        kind: "ok",
        text: `Prepared ${planDuration}-min routine for ${targetGym.name.split("(")[0]!.trim()}.`
      });
    } catch {
      setBanner({ kind: "err", text: "Network error generating routine." });
    } finally {
      setBusyMessage(null);
    }
  };

  const openSaveReviewModal = (mode: SyncMode = "create", routineId: string | null = null) => {
    setSyncMode(mode);
    setTargetRoutineId(routineId);
    setShowSaveModal(true);
  };

  const handleExecuteSync = async () => {
    if (!extract || !plan) return;
    if ((syncMode === "append" || syncMode === "replace") && !targetRoutineId) {
      setBanner({ kind: "err", text: "Select an existing Hevy routine first." });
      return;
    }
    setShowSaveModal(false);
    setBanner(null);
    setBusyMessage(
      hevyConnected ? "Pushing routine to your Hevy account..." : "Running sandbox routine preview..."
    );
    try {
      const cleanTitle = editableRoutineTitle.trim() || plan.hevyPostRoutinePayload.routine.title;
      const res = await fetch(`${API_BASE}/api/hevy/routines/sync`, {
        method: "POST",
        headers: buildHeaders(true),
        body: JSON.stringify({
          extract,
          gymProfile: activeGym,
          slotResolutionOverrides: slotOverrides,
          syncMode,
          targetRoutineId: syncMode === "create" ? null : targetRoutineId,
          useShortNames,
          customRoutineTitle: cleanTitle,
          customExerciseTitles,
          folderChoice:
            syncMode === "create"
              ? {
                  mode: folderMode,
                  folderId: folderMode === "existing" ? selectedFolderId : null,
                  newFolderTitle: folderMode === "new" ? newFolderTitle.trim() || "ReelToRack" : null
                }
              : undefined
        })
      });
      const data = await res.json();
      if (res.status === 403 && data.reasonCode === "HEVY_ROUTINE_LIMIT_REACHED") {
        if (Array.isArray(data.existingRoutines)) {
          setExistingRoutines(data.existingRoutines);
        }
        const firstSafe = (data.existingRoutines ?? existingRoutines).find(
          (r: ExistingHevyRoutine) => !isProtectedRoutine(r)
        );
        setSyncMode("append");
        setTargetRoutineId(firstSafe?.id ?? null);
        setShowSaveModal(true);
        setBanner({
          kind: "err",
          text: "Hevy Free allows 4 routines — choose Append or Replace on an existing slot below."
        });
        return;
      }
      if (!res.ok) {
        setBanner({ kind: "err", text: data.error ?? "Could not save routine to Hevy." });
        return;
      }
      if (data.backupSnapshot?.snapshotId) {
        const nextSnaps = [
          data.backupSnapshot as SnapshotItem,
          ...localSnapshots.filter((s) => s.snapshotId !== data.backupSnapshot.snapshotId)
        ].slice(0, 25);
        setLocalSnapshots(nextSnaps);
        await persistLocalState({ localSnapshots: nextSnaps });
      }
      await refreshSession();
      setBanner({
        kind: "ok",
        text: data.message ?? `Saved "${cleanTitle}" to Hevy.`,
        openHevy: true
      });
    } catch {
      setBanner({ kind: "err", text: "Network error syncing routine." });
    } finally {
      setBusyMessage(null);
    }
  };

  // Routines Tab Rename Handler
  const handleRenameHevyRoutine = async (routineId: string) => {
    const clean = routineRenameDraft.trim();
    if (!clean) return;
    setRenamingRoutineId(null);
    setBanner(null);
    setBusyMessage("Renaming routine in Hevy...");
    try {
      const res = await fetch(`${API_BASE}/api/hevy/routines/rename`, {
        method: "POST",
        headers: buildHeaders(true),
        body: JSON.stringify({ routineId, newTitle: clean })
      });
      const data = await res.json();
      if (!res.ok) {
        setBanner({ kind: "err", text: data.error ?? "Could not rename routine." });
        return;
      }
      if (data.backupSnapshot?.snapshotId) {
        const nextSnaps = [data.backupSnapshot as SnapshotItem, ...localSnapshots].slice(0, 25);
        setLocalSnapshots(nextSnaps);
        await persistLocalState({ localSnapshots: nextSnaps });
      }
      await refreshSession();
      setBanner({ kind: "ok", text: data.message ?? `Renamed routine to "${clean}".` });
    } catch {
      setBanner({ kind: "err", text: "Network error renaming routine." });
    } finally {
      setBusyMessage(null);
    }
  };

  // Gyms Management (Persisted Locally + Synced to Server)
  const persistGymUpdate = async (updated: GymProfile, selectIt = true) => {
    const nextCustom = [updated, ...customGyms.filter((g) => g.id !== updated.id)];
    const nextActiveId = selectIt ? updated.id : activeGymId;
    setCustomGyms(nextCustom);
    if (selectIt) setActiveGymId(updated.id);
    await persistLocalState({ customGyms: nextCustom, activeGymId: nextActiveId });
    await recompileDeterministic(extract, updated, slotOverrides, useShortNames, customExerciseTitles);
    try {
      await fetch(`${API_BASE}/api/gyms/scan`, {
        method: "POST",
        headers: buildHeaders(true),
        body: JSON.stringify({ saveCustomGym: updated })
      });
    } catch {
      // Saved locally offline
    }
  };

  const handleSelectGym = async (id: string) => {
    const found = gyms.find((g) => g.id === id);
    if (!found) return;
    setActiveGymId(found.id);
    setIsRenamingGym(false);
    await persistLocalState({ activeGymId: found.id });
    await recompileDeterministic(extract, found, slotOverrides, useShortNames, customExerciseTitles);
  };

  const handleCreateGym = async (labelOverride?: string, basePresetId = "hotel-50lb-10stack") => {
    const name = (labelOverride ?? newGymName).trim();
    if (!name) {
      setBanner({ kind: "err", text: "Enter a name for your new gym first." });
      return;
    }
    const base = DEFAULT_GYMS.find((g) => g.id === basePresetId) ?? DEFAULT_GYMS[0]!;
    const created: GymProfile = {
      ...base,
      id: `custom-${Date.now().toString(36)}`,
      name: name.slice(0, 64),
      source: "custom"
    };
    setNewGymName("");
    await persistGymUpdate(created, true);
    setBanner({
      kind: "ok",
      text: `Added "${created.name}". Uncheck any missing equipment below.`
    });
  };

  const handleToggleHardware = async (key: HardwareKey) => {
    const updated: GymProfile = {
      ...activeGym,
      id: activeGym.source === "preset" ? `custom-${activeGym.id}` : activeGym.id,
      source: "custom",
      specificHardware: {
        ...activeGym.specificHardware,
        [key]: !activeGym.specificHardware[key]
      }
    };
    await persistGymUpdate(updated, true);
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
    await persistGymUpdate(updated, true);
  };

  const handleRenameGym = async () => {
    const clean = gymRenameDraft.trim();
    if (!clean) return;
    setIsRenamingGym(false);
    const updated: GymProfile = {
      ...activeGym,
      id: activeGym.source === "preset" ? `custom-${activeGym.id}` : activeGym.id,
      name: clean.slice(0, 64),
      source: "custom"
    };
    await persistGymUpdate(updated, true);
    setBanner({ kind: "ok", text: `Renamed gym to "${updated.name}".` });
  };

  const handleDeleteGym = async () => {
    if (gyms.length <= 1) return;
    const removedId = activeGym.id;
    const removedName = activeGym.name;
    const nextCustom = customGyms.filter((g) => g.id !== removedId);
    const nextDeleted = Array.from(new Set([...deletedGymIds, removedId]));
    const remaining = gyms.filter((g) => g.id !== removedId);
    const fallback = remaining[0] ?? DEFAULT_GYMS[0]!;
    setCustomGyms(nextCustom);
    setDeletedGymIds(nextDeleted);
    setActiveGymId(fallback.id);
    await persistLocalState({
      customGyms: nextCustom,
      deletedGymIds: nextDeleted,
      activeGymId: fallback.id
    });
    await recompileDeterministic(extract, fallback, slotOverrides, useShortNames, customExerciseTitles);
    setBanner({ kind: "ok", text: `Removed "${removedName}".` });
  };

  // Activity Tab Handlers
  const handleSimulateProgression = async (
    scenario: "bridge_milestone" | "clear_bridge_level_up"
  ) => {
    setBanner(null);
    setBusyMessage("Evaluating post-workout stack progression...");
    try {
      const res = await fetch(`${API_BASE}/api/hevy/webhook/simulate`, {
        method: "POST",
        headers: buildHeaders(true),
        body: JSON.stringify({ scenario })
      });
      const data = await res.json();
      if (!res.ok) {
        setBanner({ kind: "err", text: data.error ?? "Progression check failed." });
        return;
      }
      await refreshSession();
      const summary = Array.isArray(data.decisions)
        ? data.decisions.map((d: { summary?: string }) => cleanArrows(d.summary ?? "")).join(" · ")
        : "Updated next session target.";
      setBanner({ kind: "ok", text: summary });
    } catch {
      setBanner({ kind: "err", text: "Network error running progression." });
    } finally {
      setBusyMessage(null);
    }
  };

  const handleRestoreSnapshot = async (snap: SnapshotItem) => {
    setBanner(null);
    setBusyMessage("Restoring previous routine snapshot...");
    try {
      const res = await fetch(`${API_BASE}/api/hevy/routines/undo`, {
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
        setBanner({ kind: "err", text: data.error ?? "Restore failed." });
        return;
      }
      await refreshSession();
      setBanner({ kind: "ok", text: cleanArrows(data.summary ?? "Restored routine backup.") });
    } catch {
      setBanner({ kind: "err", text: "Network error restoring backup." });
    } finally {
      setBusyMessage(null);
    }
  };

  const mergedSnapshots = useMemo(() => {
    const map = new Map<string, SnapshotItem>();
    for (const s of localSnapshots) map.set(s.snapshotId, s);
    for (const s of serverSnapshots) {
      if (!map.has(s.snapshotId)) map.set(s.snapshotId, s);
    }
    return Array.from(map.values()).sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso));
  }, [localSnapshots, serverSnapshots]);

  const folderById = useMemo(
    () => new Map(existingFolders.map((f) => [f.id, f.title])),
    [existingFolders]
  );

  const compiledTotalSets = useMemo(
    () =>
      plan?.hevyPostRoutinePayload.routine.exercises.reduce((s, ex) => s + ex.sets.length, 0) ?? 0,
    [plan]
  );
  const swapCount = useMemo(
    () => plan?.slots.filter((s) => Boolean(s.gymSwapApplied)).length ?? 0,
    [plan]
  );
  const shortActiveGymName = activeGym.name.split("(")[0]!.trim();

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.bg }]}>
      <StatusBar style={isDark ? "light" : "dark"} />

      {/* Top Header (Matched to PWA: Brand · Active Gym · Theme · Quota · Hevy OAuth) */}
      <View style={[styles.header, { backgroundColor: colors.card, borderBottomColor: colors.border }]}>
        <View style={styles.headerTopRow}>
          <View style={styles.brandWrap}>
            <View style={[styles.logoBox, { backgroundColor: colors.accent }]}>
              <Text style={styles.logoText}>R2R</Text>
            </View>
            <Text style={[styles.brandTitle, { color: colors.ink }]} numberOfLines={1}>
              ReelToRack
            </Text>
          </View>

          <View style={styles.headerRightRow}>
            <Pressable
              testID="theme-toggle"
              onPress={() => {
                const next = isDark ? "light" : "dark";
                setThemeOverride(next);
                void persistLocalState({ themeOverride: next });
              }}
              style={[styles.iconBtn, { backgroundColor: colors.elevated, borderColor: colors.border }]}
            >
              {isDark ? (
                <Svg width={15} height={15} viewBox="0 0 24 24" fill="none" stroke={colors.ink} strokeWidth={2}>
                  <Circle cx={12} cy={12} r={5} />
                  <Path d="M12 1v2m0 18v2M4.22 4.22l1.42 1.42m12.72 12.72 1.42 1.42M1 12h2m18 0h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42" />
                </Svg>
              ) : (
                <Svg width={15} height={15} viewBox="0 0 24 24" fill="none" stroke={colors.ink} strokeWidth={2}>
                  <Path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
                </Svg>
              )}
            </Pressable>

            <Pressable
              testID="quota-byok-btn"
              onPress={() => {
                setByokDraft(byokKey);
                setShowByokModal(true);
              }}
              style={[styles.smallBtn, { backgroundColor: colors.elevated, borderColor: colors.border }]}
            >
              <Text style={[styles.smallBtnText, { color: colors.ink }]}>
                {byokKey.trim() ? "API Key" : `${remainingPool} left`}
              </Text>
            </Pressable>

            {hevyConnected ? (
              <View style={styles.connectedCluster}>
                <View
                  testID="hevy-connected-pill"
                  style={[styles.connectedPill, { backgroundColor: colors.okBg, borderColor: colors.okBorder }]}
                >
                  <View style={[styles.liveDot, { backgroundColor: colors.ok }]} />
                  <Text style={[styles.connectedText, { color: colors.ok }]} numberOfLines={1}>
                    @{hevyUsername ?? "connected"}
                  </Text>
                </View>
                <Pressable testID="hevy-signout-btn" onPress={() => void handleSignOutHevy()}>
                  <Text style={[styles.signOutText, { color: colors.secondary }]}>Sign out</Text>
                </Pressable>
              </View>
            ) : (
              <Pressable
                testID="connect-hevy-btn"
                onPress={() => void handleConnectHevy()}
                style={[styles.connectBtn, { backgroundColor: colors.accent }]}
              >
                <Text style={styles.connectBtnText}>Connect Hevy</Text>
              </Pressable>
            )}
          </View>
        </View>

        <Pressable
          testID="header-gym-pill"
          onPress={() => setActiveTab("gyms")}
          style={[styles.gymBarBtn, { backgroundColor: colors.elevated, borderColor: colors.border }]}
        >
          <Text style={[styles.gymBarText, { color: colors.ink }]} numberOfLines={1}>
            Gym: {shortActiveGymName}
          </Text>
          <Text
            style={[
              styles.gymBarMeta,
              { color: missingHardwareList.length > 0 ? colors.warn : colors.secondary }
            ]}
          >
            {missingHardwareList.length > 0
              ? `${missingHardwareList.length} missing · Edit →`
              : `Max ${activeGym.increments.dumbbellMax} ${activeGym.unitSystem} DB · Edit →`}
          </Text>
        </Pressable>
      </View>

      {/* Single Mutually-Exclusive Status Banner */}
      {busyMessage ? (
        <View style={[styles.banner, { backgroundColor: colors.accentSoft, borderColor: colors.border }]}>
          <ActivityIndicator size="small" color={colors.accent} />
          <Text style={[styles.bannerText, { color: colors.ink }]}>{busyMessage}</Text>
        </View>
      ) : banner ? (
        <View
          testID="status-banner"
          style={[
            styles.banner,
            {
              backgroundColor: banner.kind === "ok" ? colors.okBg : colors.errBg,
              borderColor: banner.kind === "ok" ? colors.okBorder : colors.border
            }
          ]}
        >
          <Text
            style={[
              styles.bannerText,
              { color: banner.kind === "ok" ? colors.ok : colors.err }
            ]}
          >
            {banner.text}
          </Text>
          {banner.openHevy && (
            <Pressable
              testID="open-hevy-app-btn"
              onPress={async () => {
                const can = await RNLinking.canOpenURL("hevy://");
                await RNLinking.openURL(can ? "hevy://" : "https://hevy.com");
              }}
              style={[styles.bannerAction, { backgroundColor: colors.accent }]}
            >
              <Text style={styles.connectBtnText}>Open Hevy →</Text>
            </Pressable>
          )}
          <Pressable onPress={() => setBanner(null)} hitSlop={8}>
            <Text style={[styles.closeGlyph, { color: colors.secondary }]}>×</Text>
          </Pressable>
        </View>
      ) : null}

      <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
        {/* =============================================================== */}
        {/* TAB 1: BUILD                                                    */}
        {/* =============================================================== */}
        {activeTab === "build" && (
          <View style={styles.sectionStack}>
            <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <View style={[styles.segmentBar, { backgroundColor: colors.subtle, borderColor: colors.border }]}>
                <Pressable
                  testID="mode-video"
                  onPress={() => setBuildMode("video")}
                  style={[styles.segmentItem, buildMode === "video" && { backgroundColor: colors.card }]}
                >
                  <Text
                    style={[
                      styles.segmentText,
                      { color: buildMode === "video" ? colors.ink : colors.secondary }
                    ]}
                  >
                    From Video or Reel
                  </Text>
                </Pressable>
                <Pressable
                  testID="mode-plan"
                  onPress={() => setBuildMode("plan")}
                  style={[styles.segmentItem, buildMode === "plan" && { backgroundColor: colors.card }]}
                >
                  <Text
                    style={[
                      styles.segmentText,
                      { color: buildMode === "plan" ? colors.ink : colors.secondary }
                    ]}
                    numberOfLines={1}
                  >
                    Plan for {shortActiveGymName}
                  </Text>
                </Pressable>
              </View>

              {buildMode === "video" ? (
                <View style={styles.innerStack}>
                  <Text style={[styles.cardHeading, { color: colors.ink }]}>
                    Import a workout video into Hevy
                  </Text>
                  <Text style={[styles.cardSub, { color: colors.secondary }]}>
                    Paste a YouTube video, Short, or Instagram Reel. Lifts match to Hevy&apos;s library first, missing movements become Custom Exercises, and equipment adapts to {activeGym.name}.
                  </Text>

                  <TextInput
                    testID="url-input"
                    style={[
                      styles.input,
                      { backgroundColor: colors.bg, borderColor: colors.borderStrong, color: colors.ink }
                    ]}
                    placeholder="Paste YouTube, Shorts, Instagram Reel, or TikTok link…"
                    placeholderTextColor={colors.muted}
                    value={videoUrl}
                    onChangeText={setVideoUrl}
                    autoCapitalize="none"
                    autoCorrect={false}
                  />

                  <Pressable
                    testID="compile-btn"
                    onPress={() => void handleImportUrl()}
                    style={[styles.primaryBtn, { backgroundColor: colors.accent }]}
                  >
                    <Text style={styles.primaryBtnText}>Import Video →</Text>
                  </Pressable>

                  <Pressable
                    testID="toggle-more-import-btn"
                    onPress={() => setShowMoreImport((v) => !v)}
                    style={[styles.secondaryBtn, { backgroundColor: colors.elevated, borderColor: colors.border }]}
                  >
                    <Text style={[styles.secondaryBtnText, { color: colors.ink }]}>
                      {showMoreImport
                        ? "Hide .mp4 upload & text flow"
                        : "Upload saved .mp4 Reel or type compound flow"}
                    </Text>
                  </Pressable>

                  {showMoreImport && (
                    <View
                      style={[
                        styles.subBox,
                        { backgroundColor: colors.elevated, borderColor: colors.border }
                      ]}
                    >
                      <Text style={[styles.fieldLabel, { color: colors.secondary }]}>
                        SAVED REEL VIDEO (.MP4 / .MOV)
                      </Text>
                      <Pressable
                        testID="pick-reel-video-btn"
                        onPress={() => void handlePickSavedReelVideo()}
                        style={[styles.secondaryBtn, { backgroundColor: colors.card, borderColor: colors.borderStrong }]}
                      >
                        <Text style={[styles.secondaryBtnText, { color: colors.ink }]}>
                          {selectedClip ? "Change Selected Video Clip" : "Select Saved Reel Video from Phone"}
                        </Text>
                      </Pressable>

                      {selectedClip && (
                        <View
                          style={[
                            styles.selectedMediaCard,
                            { backgroundColor: colors.card, borderColor: colors.accent }
                          ]}
                        >
                          <View style={{ flex: 1 }}>
                            <Text style={[styles.exerciseTitle, { color: colors.ink }]} numberOfLines={1}>
                              {selectedClip.fileName}
                            </Text>
                            <Text style={[styles.exerciseNote, { color: colors.secondary }]}>
                              Ready to analyze
                              {selectedClip.durationSec ? ` · ${selectedClip.durationSec}s clip` : ""}
                            </Text>
                          </View>
                          <Pressable onPress={() => setSelectedClip(null)}>
                            <Text style={[styles.signOutText, { color: colors.err }]}>Remove</Text>
                          </Pressable>
                        </View>
                      )}

                      {selectedClip && (
                        <Pressable
                          testID="analyze-selected-video-btn"
                          onPress={() => void handleExtractSelectedVideo()}
                          style={[styles.primaryBtn, { backgroundColor: colors.accent }]}
                        >
                          <Text style={styles.primaryBtnText}>Extract Workout from Video →</Text>
                        </Pressable>
                      )}

                      <Text style={[styles.fieldLabel, { color: colors.secondary, marginTop: 6 }]}>
                        OR PASTE / TYPE WORKOUT OR COMPOUND FLOW
                      </Text>
                      <TextInput
                        testID="flow-text-input"
                        style={[
                          styles.input,
                          {
                            backgroundColor: colors.card,
                            borderColor: colors.borderStrong,
                            color: colors.ink,
                            minHeight: 74,
                            textAlignVertical: "top"
                          }
                        ]}
                        multiline
                        placeholder="e.g. BB Deadlift -> Hang Clean -> OHP 4x5; KB Around the World 3x12"
                        placeholderTextColor={colors.muted}
                        value={flowText}
                        onChangeText={setFlowText}
                      />
                      <Pressable
                        testID="compile-flow-btn"
                        onPress={() => void handleCompileTextFlow()}
                        style={[styles.secondaryBtn, { backgroundColor: colors.card, borderColor: colors.borderStrong }]}
                      >
                        <Text style={[styles.secondaryBtnText, { color: colors.ink }]}>
                          Compile Exercise Flow →
                        </Text>
                      </Pressable>
                    </View>
                  )}

                  <Text style={[styles.fieldLabel, { color: colors.muted }]}>SAMPLE WORKOUTS</Text>
                  {SAMPLE_WORKOUTS.map((sample) => (
                    <Pressable
                      key={sample.id}
                      testID={`sample-${sample.id}`}
                      onPress={() => void compileFromSample(sample.id)}
                      style={[
                        styles.sampleCard,
                        { backgroundColor: colors.elevated, borderColor: colors.border }
                      ]}
                    >
                      <View
                        style={[
                          styles.tagPill,
                          { backgroundColor: colors.subtle, borderColor: colors.border }
                        ]}
                      >
                        <Text style={[styles.tagText, { color: colors.secondary }]}>{sample.tag}</Text>
                      </View>
                      <Text style={[styles.sampleTitle, { color: colors.ink }]}>{sample.title}</Text>
                      <Text style={[styles.exerciseNote, { color: colors.secondary }]}>
                        {sample.desc}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              ) : (
                <View style={styles.innerStack}>
                  <Text style={[styles.cardHeading, { color: colors.ink }]}>
                    Generate a routine for {shortActiveGymName}
                  </Text>
                  <Text style={[styles.cardSub, { color: colors.secondary }]}>
                    Uses only stations marked Available at {shortActiveGymName} (Max{" "}
                    {activeGym.increments.dumbbellMax} {activeGym.unitSystem} DB,{" "}
                    {activeGym.increments.cableStackStep}-{activeGym.unitSystem} stack steps).
                  </Text>

                  <Text style={[styles.fieldLabel, { color: colors.muted }]}>TRAINING SPLIT</Text>
                  <View style={styles.wrapRow}>
                    {(
                      [
                        ["full_body", "Full Body"],
                        ["upper", "Upper"],
                        ["lower", "Lower"],
                        ["push", "Push"],
                        ["pull", "Pull"],
                        ["conditioning", "Complex & Core"]
                      ] as const
                    ).map(([id, label]) => {
                      const active = planFocus === id;
                      return (
                        <Pressable
                          key={id}
                          testID={`plan-focus-${id}`}
                          onPress={() => setPlanFocus(id)}
                          style={[
                            styles.chip,
                            {
                              backgroundColor: active ? colors.accentSoft : colors.elevated,
                              borderColor: active ? colors.accent : colors.border
                            }
                          ]}
                        >
                          <Text
                            style={[
                              styles.chipText,
                              { color: active ? colors.accentText : colors.ink }
                            ]}
                          >
                            {label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>

                  <Text style={[styles.fieldLabel, { color: colors.muted }]}>SESSION LENGTH</Text>
                  <View style={styles.wrapRow}>
                    {([30, 45, 60] as const).map((mins) => {
                      const active = planDuration === mins;
                      return (
                        <Pressable
                          key={mins}
                          testID={`plan-duration-${mins}`}
                          onPress={() => setPlanDuration(mins)}
                          style={[
                            styles.chip,
                            {
                              backgroundColor: active ? colors.accentSoft : colors.elevated,
                              borderColor: active ? colors.accent : colors.border
                            }
                          ]}
                        >
                          <Text
                            style={[
                              styles.chipText,
                              { color: active ? colors.accentText : colors.ink }
                            ]}
                          >
                            {mins} min
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>

                  <Pressable
                    testID="plan-generate-btn"
                    onPress={() => void handleGenerateGymPlan()}
                    style={[styles.primaryBtn, { backgroundColor: colors.accent }]}
                  >
                    <Text style={styles.primaryBtnText}>Build {planDuration}-Min Gym Plan →</Text>
                  </Pressable>
                </View>
              )}
            </View>

            {/* Compiled Routine Blueprint */}
            {plan && (
              <View
                testID="routine-preview-card"
                style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}
              >
                <View style={styles.wrapRow}>
                  <View style={[styles.tagPill, { backgroundColor: colors.subtle, borderColor: colors.border }]}>
                    <Text style={[styles.tagText, { color: colors.secondary }]}>
                      {plan.slots.length} exercises · {compiledTotalSets}/{HEVY_MAX_SETS} sets
                    </Text>
                  </View>
                  <View style={[styles.tagPill, { backgroundColor: colors.subtle, borderColor: colors.border }]}>
                    <Text style={[styles.tagText, { color: colors.secondary }]}>
                      Custom: {plan.newCustomMintCount} new ({plan.existingCustomCount}/{HEVY_FREE_CUSTOM_CAP} Free cap)
                    </Text>
                  </View>
                  {swapCount > 0 && (
                    <View
                      style={[
                        styles.tagPill,
                        { backgroundColor: colors.warnBg, borderColor: colors.warnBorder }
                      ]}
                    >
                      <Text style={[styles.tagText, { color: colors.warn }]}>
                        {swapCount} adapted for {shortActiveGymName}
                      </Text>
                    </View>
                  )}
                </View>

                <View style={styles.rowBetween}>
                  <Text style={[styles.fieldLabel, { color: colors.muted }]}>ROUTINE NAME</Text>
                  <Pressable
                    testID="toggle-short-names"
                    onPress={() => {
                      const next = !useShortNames;
                      setUseShortNames(next);
                      void recompileDeterministic(
                        extract,
                        activeGym,
                        slotOverrides,
                        next,
                        customExerciseTitles
                      );
                    }}
                  >
                    <Text style={[styles.linkText, { color: colors.accentText }]}>
                      Short Names: {useShortNames ? "On" : "Off"}
                    </Text>
                  </Pressable>
                </View>

                <TextInput
                  testID="routine-title-input"
                  style={[
                    styles.input,
                    {
                      backgroundColor: colors.bg,
                      borderColor: colors.borderStrong,
                      color: colors.ink,
                      fontWeight: "700"
                    }
                  ]}
                  value={editableRoutineTitle}
                  onChangeText={setEditableRoutineTitle}
                  placeholder="Routine name in Hevy"
                  placeholderTextColor={colors.muted}
                />

                {plan.slots.map((slot) => {
                  const routineEx =
                    plan.hevyPostRoutinePayload.routine.exercises[slot.slotIndex];
                  const workingSets =
                    routineEx?.sets.filter((s) => s.type !== "warmup") ?? [];
                  const firstSet = workingSets[0];
                  const repText = firstSet?.rep_range
                    ? `${firstSet.rep_range.start ?? firstSet.reps ?? 8}-${firstSet.rep_range.end ?? 12}`
                    : `${firstSet?.reps ?? 10}`;
                  const weightLabel = formatKgForUnit(firstSet?.weight_kg, activeGym.unitSystem);

                  return (
                    <View
                      key={slot.slotIndex}
                      style={[
                        styles.exerciseCard,
                        {
                          backgroundColor: colors.elevated,
                          borderColor: slot.gymSwapApplied ? colors.warnBorder : colors.border
                        }
                      ]}
                    >
                      {editingSlotIdx === slot.slotIndex ? (
                        <View style={styles.inlineEditRow}>
                          <TextInput
                            style={[
                              styles.input,
                              {
                                flex: 1,
                                backgroundColor: colors.card,
                                borderColor: colors.borderStrong,
                                color: colors.ink
                              }
                            ]}
                            value={slotTitleDraft}
                            onChangeText={setSlotTitleDraft}
                          />
                          <Pressable
                            onPress={() => {
                              const nextTitles = {
                                ...customExerciseTitles,
                                [slot.slotIndex]: slotTitleDraft.trim()
                              };
                              setCustomExerciseTitles(nextTitles);
                              setEditingSlotIdx(null);
                              void recompileDeterministic(
                                extract,
                                activeGym,
                                slotOverrides,
                                useShortNames,
                                nextTitles
                              );
                            }}
                            style={[styles.smallBtn, { backgroundColor: colors.accent, borderColor: colors.accent }]}
                          >
                            <Text style={{ color: "#FFF", fontSize: 12, fontWeight: "700" }}>Save</Text>
                          </Pressable>
                        </View>
                      ) : (
                        <View style={styles.rowBetween}>
                          <Text style={[styles.exerciseTitle, { color: colors.ink }]}>
                            {slot.slotIndex + 1}. {cleanArrows(slot.finalDisplayName)}
                          </Text>
                          {slot.resolution === "CUSTOM_MINT" && (
                            <Pressable
                              onPress={() => {
                                setEditingSlotIdx(slot.slotIndex);
                                setSlotTitleDraft(cleanArrows(slot.finalDisplayName));
                              }}
                            >
                              <Text style={[styles.linkText, { color: colors.accentText }]}>
                                Rename
                              </Text>
                            </Pressable>
                          )}
                        </View>
                      )}

                      <View style={styles.wrapRow}>
                        <View
                          style={[
                            styles.tagPill,
                            {
                              backgroundColor:
                                slot.resolution === "CUSTOM_MINT" ? colors.accentSoft : colors.subtle,
                              borderColor: colors.border
                            }
                          ]}
                        >
                          <Text
                            style={[
                              styles.tagText,
                              {
                                color:
                                  slot.resolution === "CUSTOM_MINT"
                                    ? colors.accentText
                                    : colors.secondary
                              }
                            ]}
                          >
                            {slot.resolution === "NATIVE_MATCH"
                              ? "Hevy Library"
                              : slot.resolution === "CUSTOM_MINT"
                                ? "Custom Move"
                                : "Library Fallback"}
                          </Text>
                        </View>
                        <View style={[styles.tagPill, { backgroundColor: colors.subtle, borderColor: colors.border }]}>
                          <Text style={[styles.tagText, { color: colors.ink }]}>
                            {workingSets.length} sets × {repText} reps · {weightLabel}
                          </Text>
                        </View>
                      </View>

                      {slot.gymSwapApplied && (
                        <View
                          style={[
                            styles.swapCallout,
                            { backgroundColor: colors.warnBg, borderColor: colors.warnBorder }
                          ]}
                        >
                          <Text style={[styles.swapText, { color: colors.warn }]}>
                            Adapted for missing equipment: {cleanArrows(slot.gymSwapApplied.reason)}
                          </Text>
                        </View>
                      )}

                      <Text style={[styles.exerciseNote, { color: colors.secondary }]}>
                        {cleanArrows(slot.pinnedExerciseNotes)}
                      </Text>

                      {slot.resolution === "CUSTOM_MINT" && slot.fallbackNativeTemplate && (
                        <Pressable
                          onPress={() => {
                            const next: Record<number, "CUSTOM_MINT" | "NATIVE_FALLBACK"> = {
                              ...slotOverrides,
                              [slot.slotIndex]: "NATIVE_FALLBACK"
                            };
                            setSlotOverrides(next);
                            void recompileDeterministic(
                              extract,
                              activeGym,
                              next,
                              useShortNames,
                              customExerciseTitles
                            );
                          }}
                          style={[styles.secondaryBtn, { backgroundColor: colors.card, borderColor: colors.border }]}
                        >
                          <Text style={[styles.secondaryBtnText, { color: colors.ink }]}>
                            Use Hevy Library: {slot.fallbackNativeTemplate.title}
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
                            setSlotOverrides(next);
                            void recompileDeterministic(
                              extract,
                              activeGym,
                              next,
                              useShortNames,
                              customExerciseTitles
                            );
                          }}
                          style={[styles.secondaryBtn, { backgroundColor: colors.card, borderColor: colors.border }]}
                        >
                          <Text style={[styles.secondaryBtnText, { color: colors.accentText }]}>
                            Create Custom Exercise Instead
                          </Text>
                        </Pressable>
                      )}
                    </View>
                  );
                })}

                <Pressable
                  testID="sync-btn"
                  onPress={() => openSaveReviewModal("create", null)}
                  style={[styles.primaryBtn, { backgroundColor: colors.accent }]}
                >
                  <Text style={styles.primaryBtnText}>
                    {hevyConnected ? "Save to Hevy →" : "Preview Sync / Connect Hevy →"}
                  </Text>
                </Pressable>
              </View>
            )}
          </View>
        )}

        {/* =============================================================== */}
        {/* TAB 2: ROUTINES (4-Tab Parity with PWA)                         */}
        {/* =============================================================== */}
        {activeTab === "routines" && (
          <View style={styles.sectionStack}>
            <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <View style={styles.rowBetween}>
                <Text style={[styles.cardHeading, { color: colors.ink }]}>Your Hevy Routines</Text>
                {hevyConnected ? (
                  <Pressable
                    testID="refresh-routines-btn"
                    onPress={() => void refreshSession()}
                    style={[styles.smallBtn, { backgroundColor: colors.elevated, borderColor: colors.border }]}
                  >
                    <Text style={[styles.smallBtnText, { color: colors.ink }]}>Refresh</Text>
                  </Pressable>
                ) : null}
              </View>
              <Text style={[styles.cardSub, { color: colors.secondary }]}>
                Rename routines in-place, append newly imported exercises while keeping previous lifts, or organize routines into Hevy folders.
              </Text>

              {!hevyConnected ? (
                <View style={[styles.subBox, { backgroundColor: colors.elevated, borderColor: colors.border }]}>
                  <Text style={[styles.exerciseNote, { color: colors.secondary }]}>
                    Connect your Hevy account to view, rename, and append directly into your live routines.
                  </Text>
                  <Pressable
                    testID="routines-connect-hevy-btn"
                    onPress={() => void handleConnectHevy()}
                    style={[styles.primaryBtn, { backgroundColor: colors.accent }]}
                  >
                    <Text style={styles.primaryBtnText}>Connect Hevy Account</Text>
                  </Pressable>
                </View>
              ) : existingRoutines.length === 0 ? (
                <View style={[styles.subBox, { backgroundColor: colors.elevated, borderColor: colors.border }]}>
                  <Text style={[styles.exerciseNote, { color: colors.secondary }]}>
                    No routines found in your Hevy account yet. Build or import a workout on the Build tab.
                  </Text>
                </View>
              ) : (
                existingRoutines.map((r) => {
                  const locked = isProtectedRoutine(r);
                  const folderName = r.folderId ? folderById.get(r.folderId) : null;
                  return (
                    <View
                      key={r.id}
                      style={[
                        styles.exerciseCard,
                        { backgroundColor: colors.elevated, borderColor: colors.border }
                      ]}
                    >
                      <View style={styles.wrapRow}>
                        <View style={[styles.tagPill, { backgroundColor: colors.subtle, borderColor: colors.border }]}>
                          <Text style={[styles.tagText, { color: colors.secondary }]}>
                            {folderName ? `Folder: ${folderName}` : "My Routines"}
                          </Text>
                        </View>
                        <View style={[styles.tagPill, { backgroundColor: colors.subtle, borderColor: colors.border }]}>
                          <Text style={[styles.tagText, { color: colors.secondary }]}>
                            {r.exerciseCount} exercises · {r.totalSets}/{HEVY_MAX_SETS} sets
                          </Text>
                        </View>
                        {locked && (
                          <View
                            style={[
                              styles.tagPill,
                              { backgroundColor: colors.warnBg, borderColor: colors.warnBorder }
                            ]}
                          >
                            <Text style={[styles.tagText, { color: colors.warn }]}>Protected</Text>
                          </View>
                        )}
                      </View>

                      {renamingRoutineId === r.id ? (
                        <View style={styles.inlineEditRow}>
                          <TextInput
                            style={[
                              styles.input,
                              {
                                flex: 1,
                                backgroundColor: colors.card,
                                borderColor: colors.borderStrong,
                                color: colors.ink
                              }
                            ]}
                            value={routineRenameDraft}
                            onChangeText={setRoutineRenameDraft}
                          />
                          <Pressable
                            onPress={() => void handleRenameHevyRoutine(r.id)}
                            style={[styles.smallBtn, { backgroundColor: colors.accent, borderColor: colors.accent }]}
                          >
                            <Text style={{ color: "#FFF", fontSize: 12, fontWeight: "700" }}>Save</Text>
                          </Pressable>
                          <Pressable
                            onPress={() => setRenamingRoutineId(null)}
                            style={[styles.smallBtn, { backgroundColor: colors.card, borderColor: colors.border }]}
                          >
                            <Text style={[styles.smallBtnText, { color: colors.ink }]}>Cancel</Text>
                          </Pressable>
                        </View>
                      ) : (
                        <View style={styles.rowBetween}>
                          <Text style={[styles.sampleTitle, { color: colors.ink }]}>{r.title}</Text>
                          <Pressable
                            onPress={() => {
                              setRenamingRoutineId(r.id);
                              setRoutineRenameDraft(r.title);
                            }}
                          >
                            <Text style={[styles.linkText, { color: colors.accentText }]}>Rename</Text>
                          </Pressable>
                        </View>
                      )}

                      <View style={styles.wrapRow}>
                        <Pressable
                          onPress={() => openSaveReviewModal("append", r.id)}
                          style={[styles.smallBtn, { backgroundColor: colors.accent, borderColor: colors.accent }]}
                        >
                          <Text style={{ color: "#FFF", fontSize: 12.5, fontWeight: "700" }}>
                            + Append Active Routine
                          </Text>
                        </Pressable>
                        {!locked && (
                          <Pressable
                            onPress={() => openSaveReviewModal("replace", r.id)}
                            style={[styles.smallBtn, { backgroundColor: colors.card, borderColor: colors.borderStrong }]}
                          >
                            <Text style={[styles.smallBtnText, { color: colors.ink }]}>
                              Replace Slot
                            </Text>
                          </Pressable>
                        )}
                      </View>
                    </View>
                  );
                })
              )}
            </View>

            <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Text style={[styles.cardHeading, { color: colors.ink }]}>
                Folders vs. Routines vs. Exercises
              </Text>
              <Text style={[styles.exerciseNote, { color: colors.secondary }]}>
                • Folders group routines into training blocks (e.g., Main Split, Office/Travel, Finishers).{"\n"}
                • Routines represent 1 gym session (up to 150 sets; 4 routines on Hevy Free, unlimited on Pro).{"\n"}
                • Custom Exercises add movements missing from Hevy&apos;s 400+ catalog (7 on Free, unlimited on Pro).
              </Text>
            </View>
          </View>
        )}

        {/* =============================================================== */}
        {/* TAB 3: GYMS (Missing-Equipment Checklist First)                 */}
        {/* =============================================================== */}
        {activeTab === "gyms" && (
          <View style={styles.sectionStack}>
            <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Text style={[styles.cardHeading, { color: colors.ink }]}>My Gyms</Text>
              <Text style={[styles.cardSub, { color: colors.secondary }]}>
                Keep profiles for your Primary Gym, Office Gym, or Hotel Gym. Switching gyms immediately adapts imported Reels to your available stations.
              </Text>

              <View style={styles.wrapRow}>
                {gyms.map((g) => {
                  const selected = g.id === activeGym.id;
                  return (
                    <Pressable
                      key={g.id}
                      testID={`select-gym-${g.id}`}
                      onPress={() => void handleSelectGym(g.id)}
                      style={[
                        styles.chip,
                        {
                          backgroundColor: selected ? colors.accentSoft : colors.elevated,
                          borderColor: selected ? colors.accent : colors.border
                        }
                      ]}
                    >
                      <Text
                        style={[
                          styles.chipText,
                          { color: selected ? colors.accentText : colors.ink }
                        ]}
                      >
                        {g.name.split("(")[0]!.trim()}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <View style={[styles.subBox, { backgroundColor: colors.elevated, borderColor: colors.border }]}>
                <Text style={[styles.fieldLabel, { color: colors.secondary }]}>
                  QUICK-ADD A GYM PROFILE
                </Text>
                <View style={styles.wrapRow}>
                  <Pressable
                    testID="add-office-gym"
                    onPress={() => void handleCreateGym("Office Gym", "hotel-50lb-10stack")}
                    style={[styles.smallBtn, { backgroundColor: colors.card, borderColor: colors.borderStrong }]}
                  >
                    <Text style={[styles.smallBtnText, { color: colors.ink }]}>+ Office Gym</Text>
                  </Pressable>
                  <Pressable
                    testID="add-regular-gym"
                    onPress={() => void handleCreateGym("Regular Gym", "commercial-full")}
                    style={[styles.smallBtn, { backgroundColor: colors.card, borderColor: colors.borderStrong }]}
                  >
                    <Text style={[styles.smallBtnText, { color: colors.ink }]}>+ Regular Gym</Text>
                  </Pressable>
                  <Pressable
                    testID="add-hotel-gym"
                    onPress={() => void handleCreateGym("Temp Hotel Gym", "hotel-50lb-10stack")}
                    style={[styles.smallBtn, { backgroundColor: colors.card, borderColor: colors.borderStrong }]}
                  >
                    <Text style={[styles.smallBtnText, { color: colors.ink }]}>+ Temp Hotel Gym</Text>
                  </Pressable>
                  <Pressable
                    testID="add-garage-gym"
                    onPress={() => void handleCreateGym("Home Garage", "garage-rack")}
                    style={[styles.smallBtn, { backgroundColor: colors.card, borderColor: colors.borderStrong }]}
                  >
                    <Text style={[styles.smallBtnText, { color: colors.ink }]}>+ Home Garage</Text>
                  </Pressable>
                </View>

                <View style={styles.inlineEditRow}>
                  <TextInput
                    testID="new-gym-name-input"
                    style={[
                      styles.input,
                      {
                        flex: 1,
                        backgroundColor: colors.card,
                        borderColor: colors.borderStrong,
                        color: colors.ink
                      }
                    ]}
                    placeholder="Custom gym name (e.g. Equinox Soma)…"
                    placeholderTextColor={colors.muted}
                    value={newGymName}
                    onChangeText={setNewGymName}
                  />
                  <Pressable
                    testID="create-custom-gym-btn"
                    onPress={() => void handleCreateGym()}
                    style={[styles.smallBtn, { backgroundColor: colors.accent, borderColor: colors.accent }]}
                  >
                    <Text style={{ color: "#FFF", fontSize: 13, fontWeight: "700" }}>Add</Text>
                  </Pressable>
                </View>
              </View>
            </View>

            {/* Active Gym Missing-Equipment Checklist */}
            <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
              {isRenamingGym ? (
                <View style={styles.inlineEditRow}>
                  <TextInput
                    testID="gym-rename-input"
                    style={[
                      styles.input,
                      {
                        flex: 1,
                        backgroundColor: colors.bg,
                        borderColor: colors.borderStrong,
                        color: colors.ink
                      }
                    ]}
                    value={gymRenameDraft}
                    onChangeText={setGymRenameDraft}
                  />
                  <Pressable
                    testID="save-gym-rename-btn"
                    onPress={() => void handleRenameGym()}
                    style={[styles.smallBtn, { backgroundColor: colors.accent, borderColor: colors.accent }]}
                  >
                    <Text style={{ color: "#FFF", fontSize: 12.5, fontWeight: "700" }}>Save</Text>
                  </Pressable>
                  <Pressable
                    onPress={() => setIsRenamingGym(false)}
                    style={[styles.smallBtn, { backgroundColor: colors.elevated, borderColor: colors.border }]}
                  >
                    <Text style={[styles.smallBtnText, { color: colors.ink }]}>Cancel</Text>
                  </Pressable>
                </View>
              ) : (
                <View style={styles.rowBetween}>
                  <View style={{ flex: 1, gap: 4 }}>
                    <Text style={[styles.cardHeading, { color: colors.ink }]}>{activeGym.name}</Text>
                    <View
                      style={[
                        styles.tagPill,
                        {
                          backgroundColor:
                            missingHardwareList.length > 0 ? colors.warnBg : colors.okBg,
                          borderColor:
                            missingHardwareList.length > 0 ? colors.warnBorder : colors.okBorder
                        }
                      ]}
                    >
                      <Text
                        style={[
                          styles.tagText,
                          { color: missingHardwareList.length > 0 ? colors.warn : colors.ok }
                        ]}
                      >
                        {missingHardwareList.length > 0
                          ? `${missingHardwareList.length} missing · auto-swapped in Reels`
                          : "All 14 stations available"}
                      </Text>
                    </View>
                  </View>
                  <View style={styles.wrapRow}>
                    <Pressable
                      testID="start-rename-gym-btn"
                      onPress={() => {
                        setGymRenameDraft(activeGym.name);
                        setIsRenamingGym(true);
                      }}
                      style={[styles.smallBtn, { backgroundColor: colors.elevated, borderColor: colors.border }]}
                    >
                      <Text style={[styles.smallBtnText, { color: colors.ink }]}>Rename</Text>
                    </Pressable>
                    {gyms.length > 1 && (
                      <Pressable
                        testID="delete-gym-btn"
                        onPress={() => void handleDeleteGym()}
                        style={[styles.smallBtn, { backgroundColor: colors.errBg, borderColor: colors.border }]}
                      >
                        <Text style={[styles.smallBtnText, { color: colors.err }]}>Delete</Text>
                      </Pressable>
                    )}
                  </View>
                </View>
              )}

              <Text style={[styles.cardSub, { color: colors.secondary }]}>
                Tap any station below to mark it Missing. Imported Reels &amp; videos using missing stations automatically adapt to your available equipment.
              </Text>

              {missingHardwareList.length > 0 && (
                <View
                  style={[
                    styles.swapCallout,
                    { backgroundColor: colors.warnBg, borderColor: colors.warnBorder }
                  ]}
                >
                  <Text style={[styles.swapText, { color: colors.warn }]}>
                    Marked missing ({missingHardwareList.length}):{" "}
                    {missingHardwareList.map((m) => m.label).join(" · ")}
                  </Text>
                </View>
              )}

              <Text style={[styles.fieldLabel, { color: colors.muted }]}>
                EQUIPMENT CHECKLIST (TAP TO TOGGLE AVAILABLE / MISSING)
              </Text>

              {HARDWARE_LABELS.map((hw) => {
                const available = activeGym.specificHardware[hw.key];
                return (
                  <Pressable
                    key={hw.key}
                    testID={`hw-toggle-${hw.key}`}
                    onPress={() => void handleToggleHardware(hw.key)}
                    style={[
                      styles.checklistRow,
                      {
                        backgroundColor: available ? colors.elevated : colors.warnBg,
                        borderColor: available ? colors.border : colors.warnBorder
                      }
                    ]}
                  >
                    <View style={styles.checklistLeft}>
                      <View
                        style={[
                          styles.checkBox,
                          {
                            backgroundColor: available ? colors.accent : "transparent",
                            borderColor: available ? colors.accent : colors.warn
                          }
                        ]}
                      >
                        <Text
                          style={{
                            color: available ? "#FFF" : colors.warn,
                            fontSize: 11,
                            fontWeight: "800"
                          }}
                        >
                          {available ? "✓" : "✕"}
                        </Text>
                      </View>
                      <Text style={[styles.checklistLabel, { color: colors.ink }]}>{hw.label}</Text>
                    </View>
                    <Text
                      style={[
                        styles.checklistStatus,
                        { color: available ? colors.muted : colors.warn }
                      ]}
                    >
                      {available ? "Available" : "Missing"}
                    </Text>
                  </Pressable>
                );
              })}

              <Text style={[styles.fieldLabel, { color: colors.muted, marginTop: 6 }]}>
                MAX DUMBBELL ({activeGym.unitSystem.toUpperCase()})
              </Text>
              <View style={styles.wrapRow}>
                {[35, 50, 60, 75, 80, 100, 120].map((cap) => {
                  const selected = activeGym.increments.dumbbellMax === cap;
                  return (
                    <Pressable
                      key={cap}
                      testID={`db-cap-${cap}`}
                      onPress={() => void handleUpdateIncrement("dumbbellMax", cap)}
                      style={[
                        styles.chip,
                        {
                          backgroundColor: selected ? colors.accentSoft : colors.elevated,
                          borderColor: selected ? colors.accent : colors.border
                        }
                      ]}
                    >
                      <Text
                        style={[
                          styles.chipText,
                          { color: selected ? colors.accentText : colors.ink }
                        ]}
                      >
                        {cap} {activeGym.unitSystem}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <Text style={[styles.fieldLabel, { color: colors.muted }]}>
                CABLE STACK PIN STEP ({activeGym.unitSystem.toUpperCase()})
              </Text>
              <View style={styles.wrapRow}>
                {[5, 10, 15].map((step) => {
                  const selected = activeGym.increments.cableStackStep === step;
                  return (
                    <Pressable
                      key={step}
                      onPress={() => void handleUpdateIncrement("cableStackStep", step)}
                      style={[
                        styles.chip,
                        {
                          backgroundColor: selected ? colors.accentSoft : colors.elevated,
                          borderColor: selected ? colors.accent : colors.border
                        }
                      ]}
                    >
                      <Text
                        style={[
                          styles.chipText,
                          { color: selected ? colors.accentText : colors.ink }
                        ]}
                      >
                        {step} {activeGym.unitSystem}
                      </Text>
                    </Pressable>
                  );
                })}
                <Pressable
                  onPress={() =>
                    void handleUpdateIncrement(
                      "cableHasAddOnMicroWeight",
                      !activeGym.increments.cableHasAddOnMicroWeight
                    )
                  }
                  style={[
                    styles.chip,
                    {
                      backgroundColor: activeGym.increments.cableHasAddOnMicroWeight
                        ? colors.accentSoft
                        : colors.elevated,
                      borderColor: activeGym.increments.cableHasAddOnMicroWeight
                        ? colors.accent
                        : colors.border
                    }
                  ]}
                >
                  <Text
                    style={[
                      styles.chipText,
                      {
                        color: activeGym.increments.cableHasAddOnMicroWeight
                          ? colors.accentText
                          : colors.ink
                      }
                    ]}
                  >
                    5-{activeGym.unitSystem} Micro-Weight:{" "}
                    {activeGym.increments.cableHasAddOnMicroWeight ? "Yes" : "No"}
                  </Text>
                </Pressable>
              </View>

              <Pressable
                testID="gyms-prepare-routine-btn"
                onPress={() => {
                  setActiveTab("build");
                  setBuildMode("plan");
                  void handleGenerateGymPlan(activeGym);
                }}
                style={[styles.primaryBtn, { backgroundColor: colors.accent }]}
              >
                <Text style={styles.primaryBtnText}>
                  Prepare a Routine for {shortActiveGymName} →
                </Text>
              </Pressable>
            </View>
          </View>
        )}

        {/* =============================================================== */}
        {/* TAB 4: ACTIVITY (Progression Receipts & Undo History)           */}
        {/* =============================================================== */}
        {activeTab === "activity" && (
          <View style={styles.sectionStack}>
            <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <View style={[styles.tagPill, { backgroundColor: colors.accentSoft, borderColor: colors.border }]}>
                <Text style={[styles.tagText, { color: colors.accentText }]}>
                  Post-Workout Progression
                </Text>
              </View>
              <Text style={[styles.cardHeading, { color: colors.ink }]}>Progression Receipts</Text>
              <Text style={[styles.cardSub, { color: colors.secondary }]}>
                When you log a workout in Hevy, ReelToRack bridges 10-lb stack jumps with rep milestones and paces chained complexes by your bottleneck lift.
              </Text>

              <View style={styles.wrapRow}>
                <Pressable
                  testID="sim-progression-btn"
                  onPress={() => void handleSimulateProgression("bridge_milestone")}
                  style={[styles.secondaryBtn, { backgroundColor: colors.elevated, borderColor: colors.borderStrong }]}
                >
                  <Text style={[styles.secondaryBtnText, { color: colors.ink }]}>
                    Test +1 Rep Stack Milestone
                  </Text>
                </Pressable>
                <Pressable
                  testID="sim-levelup-btn"
                  onPress={() => void handleSimulateProgression("clear_bridge_level_up")}
                  style={[styles.primaryBtn, { backgroundColor: colors.accent, paddingVertical: 10 }]}
                >
                  <Text style={styles.primaryBtnText}>Test Pin Level-Up &amp; 3× Complex</Text>
                </Pressable>
              </View>

              {webhookReceipts.length === 0 ? (
                <View style={[styles.subBox, { backgroundColor: colors.elevated, borderColor: colors.border }]}>
                  <Text style={[styles.exerciseNote, { color: colors.secondary }]}>
                    No completed workout webhooks yet. Complete a routine in Hevy or run a test progression above.
                  </Text>
                </View>
              ) : (
                webhookReceipts.map((r) => (
                  <View
                    key={r.workoutId}
                    style={[styles.exerciseCard, { backgroundColor: colors.elevated, borderColor: colors.border }]}
                  >
                    <View style={styles.rowBetween}>
                      <View style={[styles.tagPill, { backgroundColor: colors.okBg, borderColor: colors.okBorder }]}>
                        <Text style={[styles.tagText, { color: colors.ok }]}>Routine Updated</Text>
                      </View>
                      <Text style={[styles.exerciseNote, { color: colors.secondary }]}>
                        Volume: {r.totalMechanicalTonnageKg} kg
                      </Text>
                    </View>
                    {r.changesSummary.map((line, idx) => (
                      <Text key={idx} style={[styles.exerciseNote, { color: colors.ink }]}>
                        • {cleanArrows(line)}
                      </Text>
                    ))}
                  </View>
                ))
              )}
            </View>

            <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <View style={[styles.tagPill, { backgroundColor: colors.subtle, borderColor: colors.border }]}>
                <Text style={[styles.tagText, { color: colors.secondary }]}>Backups</Text>
              </View>
              <Text style={[styles.cardHeading, { color: colors.ink }]}>Undo History</Text>
              <Text style={[styles.cardSub, { color: colors.secondary }]}>
                Every routine rename, append, slot replacement, and progression update saves a snapshot first so you can restore the previous state in one tap.
              </Text>

              {mergedSnapshots.length === 0 ? (
                <View style={[styles.subBox, { backgroundColor: colors.elevated, borderColor: colors.border }]}>
                  <Text style={[styles.exerciseNote, { color: colors.secondary }]}>
                    Backups appear here automatically whenever you rename, append, or update a routine.
                  </Text>
                </View>
              ) : (
                mergedSnapshots.map((snap) => (
                  <View
                    key={snap.snapshotId}
                    style={[styles.exerciseCard, { backgroundColor: colors.elevated, borderColor: colors.border }]}
                  >
                    <View style={styles.rowBetween}>
                      <View style={{ flex: 1, gap: 3 }}>
                        <Text style={[styles.exerciseTitle, { color: colors.ink }]}>
                          {cleanArrows(snap.summary)}
                        </Text>
                        <Text style={[styles.exerciseNote, { color: colors.muted }]}>
                          {snap.reason.replace(/_/g, " ")} ·{" "}
                          {new Date(snap.createdAtIso).toLocaleTimeString()}
                        </Text>
                      </View>
                      <Pressable
                        testID="undo-restore-btn"
                        onPress={() => void handleRestoreSnapshot(snap)}
                        style={[styles.smallBtn, { backgroundColor: colors.card, borderColor: colors.borderStrong }]}
                      >
                        <Text style={[styles.smallBtnText, { color: colors.ink }]}>Restore</Text>
                      </Pressable>
                    </View>
                  </View>
                ))
              )}
            </View>
          </View>
        )}
      </ScrollView>

      {/* Fixed 4-Tab Bottom Navigation Bar (100% Matched to PWA) */}
      <View style={[styles.tabBar, { backgroundColor: colors.card, borderTopColor: colors.borderStrong }]}>
        {(
          [
            ["build", "Build"],
            ["routines", "Routines"],
            ["gyms", "Gyms"],
            ["activity", "Activity"]
          ] as const
        ).map(([id, label]) => {
          const active = activeTab === id;
          const tone = active ? colors.accent : colors.muted;
          return (
            <Pressable
              key={id}
              testID={`tab-${id}`}
              onPress={() => setActiveTab(id)}
              style={styles.tabItem}
            >
              <TabIcon id={id} color={tone} />
              <Text style={[styles.tabLabel, { color: tone }]}>
                {label}
                {id === "routines" && existingRoutines.length > 0
                  ? ` (${existingRoutines.length})`
                  : ""}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {/* Save to Hevy Modal (Create / Append / Replace + Folder Picker + "All" Protection) */}
      <Modal
        visible={showSaveModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowSaveModal(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalSheet, { backgroundColor: colors.card, borderColor: colors.borderStrong }]}>
            <View style={styles.rowBetween}>
              <Text style={[styles.cardHeading, { color: colors.ink }]}>Save to Hevy</Text>
              <Pressable onPress={() => setShowSaveModal(false)}>
                <Text style={[styles.closeGlyph, { color: colors.secondary }]}>×</Text>
              </Pressable>
            </View>

            {!hevyConnected && (
              <View style={[styles.subBox, { backgroundColor: colors.accentSoft, borderColor: colors.accent }]}>
                <Text style={[styles.exerciseNote, { color: colors.ink }]}>
                  You are currently in Sandbox Preview. Connect Hevy to push directly into your Hevy app.
                </Text>
                <Pressable
                  onPress={() => {
                    setShowSaveModal(false);
                    void handleConnectHevy();
                  }}
                  style={[styles.smallBtn, { backgroundColor: colors.accent, borderColor: colors.accent, alignSelf: "flex-start" }]}
                >
                  <Text style={{ color: "#FFF", fontSize: 12.5, fontWeight: "700" }}>
                    Connect Hevy Now
                  </Text>
                </Pressable>
              </View>
            )}

            <Text style={[styles.fieldLabel, { color: colors.muted }]}>ROUTINE TITLE</Text>
            <TextInput
              style={[
                styles.input,
                { backgroundColor: colors.bg, borderColor: colors.borderStrong, color: colors.ink }
              ]}
              value={editableRoutineTitle}
              onChangeText={setEditableRoutineTitle}
            />

            <Text style={[styles.fieldLabel, { color: colors.muted }]}>SYNC MODE</Text>
            <View style={styles.wrapRow}>
              {(
                [
                  ["create", "+ Create New"],
                  ["append", "Append to Existing"],
                  ["replace", "Replace Slot"]
                ] as const
              ).map(([m, label]) => {
                const active = syncMode === m;
                return (
                  <Pressable
                    key={m}
                    onPress={() => setSyncMode(m)}
                    style={[
                      styles.chip,
                      {
                        backgroundColor: active ? colors.accentSoft : colors.elevated,
                        borderColor: active ? colors.accent : colors.border
                      }
                    ]}
                  >
                    <Text style={[styles.chipText, { color: active ? colors.accentText : colors.ink }]}>
                      {label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {syncMode === "create" ? (
              <View style={styles.innerStack}>
                <Text style={[styles.fieldLabel, { color: colors.muted }]}>HEVY FOLDER</Text>
                <View style={styles.wrapRow}>
                  <Pressable
                    onPress={() => setFolderMode("none")}
                    style={[
                      styles.chip,
                      {
                        backgroundColor: folderMode === "none" ? colors.accentSoft : colors.elevated,
                        borderColor: folderMode === "none" ? colors.accent : colors.border
                      }
                    ]}
                  >
                    <Text style={[styles.chipText, { color: colors.ink }]}>My Routines</Text>
                  </Pressable>
                  {existingFolders.map((f) => {
                    const selected = folderMode === "existing" && selectedFolderId === f.id;
                    return (
                      <Pressable
                        key={f.id}
                        onPress={() => {
                          setFolderMode("existing");
                          setSelectedFolderId(f.id);
                        }}
                        style={[
                          styles.chip,
                          {
                            backgroundColor: selected ? colors.accentSoft : colors.elevated,
                            borderColor: selected ? colors.accent : colors.border
                          }
                        ]}
                      >
                        <Text style={[styles.chipText, { color: colors.ink }]}>{f.title}</Text>
                      </Pressable>
                    );
                  })}
                  <Pressable
                    onPress={() => setFolderMode("new")}
                    style={[
                      styles.chip,
                      {
                        backgroundColor: folderMode === "new" ? colors.accentSoft : colors.elevated,
                        borderColor: folderMode === "new" ? colors.accent : colors.border
                      }
                    ]}
                  >
                    <Text style={[styles.chipText, { color: colors.ink }]}>+ New Folder</Text>
                  </Pressable>
                </View>
                {folderMode === "new" && (
                  <TextInput
                    style={[
                      styles.input,
                      { backgroundColor: colors.bg, borderColor: colors.borderStrong, color: colors.ink }
                    ]}
                    value={newFolderTitle}
                    onChangeText={setNewFolderTitle}
                    placeholder="New folder name (e.g. ReelToRack)"
                    placeholderTextColor={colors.muted}
                  />
                )}
              </View>
            ) : (
              <ScrollView style={{ maxHeight: 180 }}>
                {existingRoutines.map((r) => {
                  const locked = syncMode === "replace" && isProtectedRoutine(r);
                  const selected = targetRoutineId === r.id;
                  return (
                    <Pressable
                      key={r.id}
                      disabled={locked}
                      onPress={() => setTargetRoutineId(r.id)}
                      style={[
                        styles.checklistRow,
                        {
                          marginBottom: 6,
                          opacity: locked ? 0.45 : 1,
                          backgroundColor: selected ? colors.accentSoft : colors.elevated,
                          borderColor: selected ? colors.accent : colors.border
                        }
                      ]}
                    >
                      <Text style={[styles.checklistLabel, { color: colors.ink }]}>
                        {r.title} ({r.exerciseCount} lifts)
                      </Text>
                      <Text style={[styles.checklistStatus, { color: locked ? colors.warn : colors.secondary }]}>
                        {locked ? "Protected" : selected ? "Selected" : "Choose"}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            )}

            <Pressable
              testID="confirm-sync-btn"
              onPress={() => void handleExecuteSync()}
              style={[styles.primaryBtn, { backgroundColor: colors.accent }]}
            >
              <Text style={styles.primaryBtnText}>
                {hevyConnected ? "Confirm & Push to Hevy" : "Run Sandbox Sync"}
              </Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      {/* Optional BYOK Gemini API Key Modal */}
      <Modal
        visible={showByokModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowByokModal(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalSheet, { backgroundColor: colors.card, borderColor: colors.borderStrong }]}>
            <View style={styles.rowBetween}>
              <Text style={[styles.cardHeading, { color: colors.ink }]}>Gemini API Key (Optional)</Text>
              <Pressable onPress={() => setShowByokModal(false)}>
                <Text style={[styles.closeGlyph, { color: colors.secondary }]}>×</Text>
              </Pressable>
            </View>
            <Text style={[styles.cardSub, { color: colors.secondary }]}>
              Shared daily pool remaining: {remainingPool}. Add your own Google AI Studio key for unlimited video &amp; Reel extractions stored privately on your device.
            </Text>
            <TextInput
              style={[
                styles.input,
                { backgroundColor: colors.bg, borderColor: colors.borderStrong, color: colors.ink }
              ]}
              placeholder="AIzaSy..."
              placeholderTextColor={colors.muted}
              value={byokDraft}
              onChangeText={setByokDraft}
              autoCapitalize="none"
              autoCorrect={false}
              secureTextEntry
            />
            <View style={styles.wrapRow}>
              <Pressable
                onPress={async () => {
                  const clean = byokDraft.trim();
                  setByokKey(clean);
                  await writeSecureItem(SECURE_BYOK_KEY, clean || null);
                  setShowByokModal(false);
                  setBanner({
                    kind: "ok",
                    text: clean ? "Saved your Gemini API key on this device." : "Cleared custom API key."
                  });
                }}
                style={[styles.primaryBtn, { flex: 1, backgroundColor: colors.accent }]}
              >
                <Text style={styles.primaryBtnText}>Save Key</Text>
              </Pressable>
              {byokKey ? (
                <Pressable
                  onPress={async () => {
                    setByokDraft("");
                    setByokKey("");
                    await writeSecureItem(SECURE_BYOK_KEY, null);
                    setShowByokModal(false);
                  }}
                  style={[styles.secondaryBtn, { backgroundColor: colors.elevated, borderColor: colors.border }]}
                >
                  <Text style={[styles.secondaryBtnText, { color: colors.err }]}>Clear</Text>
                </Pressable>
              ) : null}
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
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
  safe: {
    flex: 1
  },
  header: {
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 10,
    borderBottomWidth: 1,
    gap: 8
  },
  headerTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8
  },
  brandWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    flexShrink: 1
  },
  logoBox: {
    width: 32,
    height: 32,
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center"
  },
  logoText: {
    color: "#FFFFFF",
    fontWeight: "800",
    fontSize: 12.5,
    letterSpacing: -0.3
  },
  brandTitle: {
    fontSize: 16.5,
    fontWeight: "700",
    letterSpacing: -0.3
  },
  headerRightRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    flexShrink: 0
  },
  iconBtn: {
    width: 34,
    height: 34,
    borderRadius: 9,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center"
  },
  smallBtn: {
    minHeight: 34,
    paddingHorizontal: 10,
    borderRadius: 9,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center"
  },
  smallBtnText: {
    fontSize: 12,
    fontWeight: "600"
  },
  connectBtn: {
    minHeight: 34,
    paddingHorizontal: 12,
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center"
  },
  connectBtnText: {
    color: "#FFFFFF",
    fontSize: 12.5,
    fontWeight: "700"
  },
  connectedCluster: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6
  },
  connectedPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
    maxWidth: 120
  },
  liveDot: {
    width: 6,
    height: 6,
    borderRadius: 3
  },
  connectedText: {
    fontSize: 11.5,
    fontWeight: "700"
  },
  signOutText: {
    fontSize: 12,
    fontWeight: "600"
  },
  gymBarBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 9,
    borderWidth: 1,
    gap: 8
  },
  gymBarText: {
    fontSize: 12.5,
    fontWeight: "600",
    flex: 1
  },
  gymBarMeta: {
    fontSize: 11.5,
    fontWeight: "600"
  },
  banner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginHorizontal: 14,
    marginTop: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1
  },
  bannerText: {
    fontSize: 13,
    fontWeight: "500",
    flex: 1
  },
  bannerAction: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8
  },
  closeGlyph: {
    fontSize: 18,
    fontWeight: "600",
    paddingHorizontal: 4
  },
  scrollContent: {
    padding: 14,
    paddingBottom: 32
  },
  sectionStack: {
    gap: 14
  },
  innerStack: {
    gap: 10
  },
  card: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 15,
    gap: 11
  },
  cardHeading: {
    fontSize: 17.5,
    fontWeight: "700",
    letterSpacing: -0.2
  },
  cardSub: {
    fontSize: 13,
    lineHeight: 19
  },
  segmentBar: {
    flexDirection: "row",
    padding: 3,
    borderRadius: 10,
    borderWidth: 1,
    gap: 4
  },
  segmentItem: {
    flex: 1,
    minHeight: 38,
    paddingHorizontal: 8,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center"
  },
  segmentText: {
    fontSize: 12.5,
    fontWeight: "600"
  },
  fieldLabel: {
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 0.5
  },
  input: {
    minHeight: 44,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14
  },
  primaryBtn: {
    minHeight: 45,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 16
  },
  primaryBtnText: {
    color: "#FFFFFF",
    fontSize: 14.5,
    fontWeight: "700"
  },
  secondaryBtn: {
    minHeight: 41,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 12
  },
  secondaryBtnText: {
    fontSize: 13,
    fontWeight: "600"
  },
  subBox: {
    borderRadius: 11,
    borderWidth: 1,
    padding: 12,
    gap: 9
  },
  selectedMediaCard: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    padding: 11,
    borderRadius: 10,
    borderWidth: 1
  },
  sampleCard: {
    borderRadius: 11,
    borderWidth: 1,
    padding: 12,
    gap: 5
  },
  sampleTitle: {
    fontSize: 15,
    fontWeight: "700"
  },
  wrapRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 7
  },
  rowBetween: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8
  },
  inlineEditRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7
  },
  chip: {
    minHeight: 37,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 9,
    borderWidth: 1,
    justifyContent: "center"
  },
  chipText: {
    fontSize: 12.5,
    fontWeight: "600"
  },
  tagPill: {
    alignSelf: "flex-start",
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1
  },
  tagText: {
    fontSize: 11,
    fontWeight: "600"
  },
  linkText: {
    fontSize: 12.5,
    fontWeight: "600"
  },
  exerciseCard: {
    borderRadius: 11,
    borderWidth: 1,
    padding: 12,
    gap: 7
  },
  exerciseTitle: {
    fontSize: 14.5,
    fontWeight: "700",
    flex: 1
  },
  exerciseNote: {
    fontSize: 12.5,
    lineHeight: 18
  },
  swapCallout: {
    borderRadius: 8,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 7
  },
  swapText: {
    fontSize: 12,
    fontWeight: "600",
    lineHeight: 17
  },
  checklistRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 11,
    paddingVertical: 10,
    borderRadius: 9,
    borderWidth: 1,
    gap: 8
  },
  checklistLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    flex: 1
  },
  checkBox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center"
  },
  checklistLabel: {
    fontSize: 13.5,
    fontWeight: "600",
    flex: 1
  },
  checklistStatus: {
    fontSize: 11.5,
    fontWeight: "700"
  },
  tabBar: {
    flexDirection: "row",
    borderTopWidth: 1,
    paddingTop: 5,
    paddingBottom: 6
  },
  tabItem: {
    flex: 1,
    minHeight: 50,
    alignItems: "center",
    justifyContent: "center",
    gap: 3
  },
  tabLabel: {
    fontSize: 11,
    fontWeight: "700"
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.52)",
    justifyContent: "flex-end"
  },
  modalSheet: {
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    borderTopWidth: 1,
    padding: 18,
    gap: 11
  }
});
