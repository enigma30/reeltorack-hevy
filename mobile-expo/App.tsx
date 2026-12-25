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
import Svg, { Circle, Path, Polygon, Rect } from "react-native-svg";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";

WebBrowser.maybeCompleteAuthSession();

const API_BASE =
  process.env.EXPO_PUBLIC_API_BASE_URL ??
  "https://reeltorack-hevy-544992690643.us-central1.run.app";

const STORAGE_KEY = "reeltorack_mobile_state_v3";
const SECURE_VAULT_KEY = "rtr_hevy_vault_v1";
const SECURE_BYOK_KEY = "rtr_gemini_byok_v1";
const HEVY_MAX_SETS = 150;

type TabId = "workout" | "routines" | "gym";
type SourceMode = "link" | "generate";
type PlanFocus = "push" | "pull" | "lower" | "upper" | "full_body" | "conditioning";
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
  pinnedExerciseNotes: string;
  complexMultiplier?: number;
  fallbackNativeTemplate?: { id: string; title: string } | null;
  gymSwapApplied?: { reason: string } | null;
}

interface RoutineSetWrite {
  type: string;
  weight_kg: number | null;
  reps: number | null;
  rep_range?: { start: number | null; end: number | null } | null;
}

interface CompiledPlan {
  slots: CompiledSlot[];
  hevyPostRoutinePayload: {
    routine: {
      title: string;
      exercises: Array<{
        exercise_template_id: string;
        sets: RoutineSetWrite[];
      }>;
    };
  };
}

interface VideoExtract {
  routineTitle: string;
  [key: string]: unknown;
}

interface ExistingHevyRoutine {
  id: string;
  title: string;
  folderId: number | null;
  exerciseCount: number;
  totalSets: number;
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

interface PersistedState {
  themeOverride?: "light" | "dark" | null;
  activeGymId?: string;
  gyms?: GymProfile[];
}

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

const EQUIPMENT_ITEMS: ReadonlyArray<{ key: HardwareKey; label: string }> = [
  { key: "barbell_olympic", label: "Barbell" },
  { key: "ez_curl_bar", label: "EZ-Bar" },
  { key: "trap_bar", label: "Trap Bar" },
  { key: "adjustable_bench", label: "Bench" },
  { key: "dual_adjustable_cable", label: "Cables" },
  { key: "lat_pulldown_station", label: "Lat Pulldown" },
  { key: "seated_row_cable", label: "Cable Row" },
  { key: "smith_machine", label: "Smith" },
  { key: "leg_press", label: "Leg Press" },
  { key: "hack_or_pendulum_squat", label: "Hack Squat" },
  { key: "leg_extension_curl", label: "Leg Ext / Curl" },
  { key: "pec_deck_fly", label: "Pec Deck" },
  { key: "pullup_bar", label: "Pull-Up Bar" },
  { key: "dip_bars", label: "Dip Bars" }
];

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

function isProtectedRoutine(r: ExistingHevyRoutine): boolean {
  return r.title.trim().toLowerCase() === "all" || r.exerciseCount >= 25;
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

async function fetchWithTimeout(
  url: string,
  init?: RequestInit,
  timeoutMs = 15000
): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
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

/** Clean geometric training-split line icons (original ReelToRack Rack aesthetic) */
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
  if (id === "workout") {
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
            muscleHi: "#EF5344",
            muscleBase: "#3A3E4A",
            ok: "#4ADE80",
            okBg: "rgba(22, 163, 74, 0.15)",
            okBorder: "rgba(74, 222, 128, 0.3)",
            warn: "#FBBF24",
            warnBg: "rgba(217, 119, 6, 0.15)",
            err: "#F87171",
            errBg: "rgba(220, 38, 38, 0.16)"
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
            muscleHi: "#D93829",
            muscleBase: "#D4D8E1",
            ok: "#15803D",
            okBg: "#EEFBF3",
            okBorder: "#BBF7D0",
            warn: "#B45309",
            warnBg: "#FFF9EB",
            err: "#B91C1C",
            errBg: "#FEF2F2"
          },
    [isDark]
  );

  const [activeTab, setActiveTab] = useState<TabId>("workout");
  const [sourceMode, setSourceMode] = useState<SourceMode>("link");

  // Auth & BYOK
  const [vaultToken, setVaultToken] = useState<string | null>(null);
  const [hevyConnected, setHevyConnected] = useState(false);
  const [hevyUsername, setHevyUsername] = useState<string | null>(null);
  const [routines, setRoutines] = useState<ExistingHevyRoutine[]>([]);
  const [folders, setFolders] = useState<ExistingHevyFolder[]>([]);
  const [byokKey, setByokKey] = useState("");
  const [byokDraft, setByokDraft] = useState("");
  const [showSettingsModal, setShowSettingsModal] = useState(false);

  // Gyms (Starts with 1 clean "My Gym" — zero fake preset spam)
  const [gyms, setGyms] = useState<GymProfile[]>([DEFAULT_MY_GYM]);
  const [activeGymId, setActiveGymId] = useState<string>(DEFAULT_MY_GYM.id);
  const activeGym = useMemo(
    () => gyms.find((g) => g.id === activeGymId) ?? gyms[0] ?? DEFAULT_MY_GYM,
    [gyms, activeGymId]
  );
  const missingCount = useMemo(
    () => EQUIPMENT_ITEMS.filter((i) => !activeGym.specificHardware[i.key]).length,
    [activeGym]
  );

  // Workout Inputs (Starts completely empty — zero fake sample workout!)
  const [urlInput, setUrlInput] = useState("");
  const [selectedClip, setSelectedClip] = useState<SelectedClipAsset | null>(null);
  const [showTextBox, setShowTextBox] = useState(false);
  const [textInput, setTextInput] = useState("");
  const [focus, setFocus] = useState<PlanFocus>("upper");
  const [duration, setDuration] = useState<30 | 45 | 60>(45);

  // Compiled Workout
  const [extract, setExtract] = useState<VideoExtract | null>(null);
  const [plan, setPlan] = useState<CompiledPlan | null>(null);
  const [workoutTitle, setWorkoutTitle] = useState("");
  const [slotOverrides, setSlotOverrides] = useState<Record<number, "CUSTOM_MINT" | "NATIVE_FALLBACK">>({});
  const [customExTitles, setCustomExTitles] = useState<Record<number, string>>({});
  const [expandedSlotIdx, setExpandedSlotIdx] = useState<number | null>(null);
  const [editingSlotIdx, setEditingSlotIdx] = useState<number | null>(null);
  const [slotNameDraft, setSlotNameDraft] = useState("");

  // Save Sheet
  const [showSaveModal, setShowSaveModal] = useState(false);
  const [syncMode, setSyncMode] = useState<SyncMode>("create");
  const [targetRoutineId, setTargetRoutineId] = useState<string | null>(null);
  const [folderMode, setFolderMode] = useState<"none" | "existing" | "new">("none");
  const [selectedFolderId, setSelectedFolderId] = useState<number | null>(null);
  const [newFolderTitle, setNewFolderTitle] = useState("Workouts");

  // Routines & Gym Edit
  const [renamingRoutineId, setRenamingRoutineId] = useState<string | null>(null);
  const [routineNameDraft, setRoutineNameDraft] = useState("");
  const [showAddGym, setShowAddGym] = useState(false);
  const [newGymName, setNewGymName] = useState("");
  const [isRenamingGym, setIsRenamingGym] = useState(false);
  const [gymNameDraft, setGymNameDraft] = useState("");

  // Toast
  const [busyText, setBusyText] = useState<string | null>(null);
  const [toast, setToast] = useState<{
    kind: "ok" | "err";
    text: string;
    undoSnapshot?: SnapshotItem;
    openHevy?: boolean;
  } | null>(null);

  const persistLocal = useCallback(async (patch: Partial<PersistedState>) => {
    try {
      const raw = await AsyncStorage.getItem(STORAGE_KEY);
      const cur: PersistedState = raw ? JSON.parse(raw) : {};
      await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify({ ...cur, ...patch }));
    } catch {
      // Ignore storage error
    }
  }, []);

  const buildHeaders = useCallback(
    (json = true, explicitVault?: string | null): Record<string, string> => {
      const h: Record<string, string> = {};
      if (json) h["Content-Type"] = "application/json";
      const v = explicitVault !== undefined ? explicitVault : vaultToken;
      if (v) h["Authorization"] = `Bearer ${v}`;
      if (byokKey.trim()) h["x-gemini-key"] = byokKey.trim();
      return h;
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
        setRoutines(Array.isArray(data.existingHevyRoutines) ? data.existingHevyRoutines : []);
        setFolders(Array.isArray(data.existingHevyFolders) ? data.existingHevyFolders : []);
        if (typeof data.mobileVaultToken === "string" && data.mobileVaultToken) {
          setVaultToken(data.mobileVaultToken);
          await writeSecureItem(SECURE_VAULT_KEY, data.mobileVaultToken);
        }
      } catch {
        // Offline tolerant
      }
    },
    [buildHeaders]
  );

  useEffect(() => {
    void (async () => {
      try {
        const [savedRaw, savedVault, savedByok] = await Promise.all([
          AsyncStorage.getItem(STORAGE_KEY),
          readSecureItem(SECURE_VAULT_KEY),
          readSecureItem(SECURE_BYOK_KEY)
        ]);
        if (savedRaw) {
          const parsed: PersistedState = JSON.parse(savedRaw);
          if (parsed.themeOverride) setThemeOverride(parsed.themeOverride);
          if (Array.isArray(parsed.gyms) && parsed.gyms.length > 0) {
            const clean = sanitizeGymList(parsed.gyms);
            setGyms(clean);
            const chosen = clean.find((g) => g.id === parsed.activeGymId) ?? clean[0]!;
            setActiveGymId(chosen.id);
          }
        }
        if (savedByok) {
          setByokKey(savedByok);
          setByokDraft(savedByok);
        }
        if (savedVault) setVaultToken(savedVault);
        await refreshSession(savedVault);
      } catch {
        // Continue cleanly
      }
    })();
  }, []);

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
          setToast({ kind: "ok", text: `Connected${username ? ` as @${username}` : ""}` });
        } else if (status && status !== "connected") {
          setToast({ kind: "err", text: `Sign-in failed (${status})` });
        }
      } catch {
        // Ignore
      }
    },
    [refreshSession]
  );

  useEffect(() => {
    const sub = Linking.addEventListener("url", (ev) => {
      void consumeOAuthReturnUrl(ev.url);
    });
    return () => sub.remove();
  }, [consumeOAuthReturnUrl]);

  const handleConnectHevy = async () => {
    setToast(null);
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

  const handleSignOut = async () => {
    setVaultToken(null);
    setHevyConnected(false);
    setHevyUsername(null);
    setRoutines([]);
    setFolders([]);
    await writeSecureItem(SECURE_VAULT_KEY, null);
    setToast({ kind: "ok", text: "Signed out" });
  };

  const recompileForGym = useCallback(
    async (
      targetExtract: VideoExtract | null,
      targetGym: GymProfile,
      overrides: Record<number, "CUSTOM_MINT" | "NATIVE_FALLBACK">,
      titles: Record<number, string>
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
            useShortNames: true,
            customExerciseTitles: titles
          })
        });
        const data = await res.json();
        if (res.ok && data.plan) {
          setPlan(data.plan);
          setWorkoutTitle(cleanArrows(data.plan.hevyPostRoutinePayload.routine.title));
        }
      } catch {
        // Keep current plan
      }
    },
    [buildHeaders]
  );

  const applyWorkout = (nextExtract: VideoExtract, nextPlan: CompiledPlan) => {
    setExtract(nextExtract);
    setPlan(nextPlan);
    setSlotOverrides({});
    setCustomExTitles({});
    setExpandedSlotIdx(null);
    setEditingSlotIdx(null);
    setWorkoutTitle(cleanArrows(nextPlan.hevyPostRoutinePayload.routine.title));
  };

  const handleImportUrl = async () => {
    if (!isValidVideoUrl(urlInput)) {
      setToast({ kind: "err", text: "Enter a YouTube, Shorts, Instagram Reel, or TikTok link." });
      return;
    }
    setToast(null);
    setBusyText("Importing workout...");
    try {
      const res = await fetch(`${API_BASE}/api/video/extract`, {
        method: "POST",
        headers: buildHeaders(true),
        body: JSON.stringify({
          url: urlInput.trim(),
          gymProfile: activeGym,
          useShortNames: true
        })
      });
      const data = await res.json();
      if (data.status === "NEEDS_CLIP_UPLOAD") {
        setShowTextBox(true);
        setToast({
          kind: "err",
          text: data.reason ?? "Social post requires login — pick the saved .mp4 or paste text."
        });
        return;
      }
      if (!res.ok || !data.plan || !data.extract) {
        setToast({ kind: "err", text: data.error ?? "Could not import link." });
        return;
      }
      applyWorkout(data.extract, data.plan);
    } catch {
      setToast({ kind: "err", text: "Network error." });
    } finally {
      setBusyText(null);
    }
  };

  const handlePickVideo = async () => {
    setToast(null);
    const picked = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["videos"],
      quality: 0.8
    });
    if (picked.canceled || !picked.assets?.[0]) return;
    const asset = picked.assets[0];
    setSelectedClip({
      uri: asset.uri,
      fileName: asset.fileName || `workout-${Date.now().toString(36)}.mp4`,
      mimeType: asset.mimeType || "video/mp4"
    });
  };

  const handleExtractVideo = async () => {
    if (!selectedClip) return;
    setToast(null);
    setBusyText(`Analyzing ${selectedClip.fileName}...`);
    try {
      const form = new FormData();
      form.append("file", {
        uri: selectedClip.uri,
        name: selectedClip.fileName,
        type: selectedClip.mimeType
      } as unknown as Blob);
      form.append("gymProfile", JSON.stringify(activeGym));
      if (textInput.trim()) form.append("captionHint", textInput.trim());

      const res = await fetch(`${API_BASE}/api/video/extract`, {
        method: "POST",
        headers: buildHeaders(false),
        body: form
      });
      const data = await res.json();
      if (!res.ok || !data.plan || !data.extract) {
        setToast({ kind: "err", text: data.error ?? "Could not analyze video." });
        return;
      }
      applyWorkout(data.extract, data.plan);
      setSelectedClip(null);
    } catch {
      setToast({ kind: "err", text: "Upload failed." });
    } finally {
      setBusyText(null);
    }
  };

  const handleImportText = async () => {
    if (!textInput.trim()) return;
    setToast(null);
    setBusyText("Building workout...");
    try {
      const res = await fetch(`${API_BASE}/api/video/extract`, {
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
      applyWorkout(data.extract, data.plan);
      setShowTextBox(false);
    } catch {
      setToast({ kind: "err", text: "Network error." });
    } finally {
      setBusyText(null);
    }
  };

  const handleGenerateWorkout = async () => {
    setToast(null);
    setBusyText("Generating workout...");
    try {
      const res = await fetchWithTimeout(`${API_BASE}/api/routines/plan`, {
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
        setToast({ kind: "err", text: data.error ?? "Could not generate workout." });
        return;
      }
      applyWorkout(data.extract, data.plan);
    } catch {
      setToast({ kind: "err", text: "Network error." });
    } finally {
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
    setBusyText("Saving to Hevy...");
    try {
      const title = workoutTitle.trim() || plan.hevyPostRoutinePayload.routine.title;
      const res = await fetch(`${API_BASE}/api/hevy/routines/sync`, {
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
      const data = await res.json();
      if (res.status === 403 && data.reasonCode === "HEVY_ROUTINE_LIMIT_REACHED") {
        const list: ExistingHevyRoutine[] = Array.isArray(data.existingRoutines)
          ? data.existingRoutines
          : routines;
        setRoutines(list);
        const firstSafe = list.find((r) => !isProtectedRoutine(r));
        setSyncMode("append");
        setTargetRoutineId(firstSafe?.id ?? list[0]?.id ?? null);
        setShowSaveModal(true);
        setToast({
          kind: "err",
          text: "Hevy Free limit (4 routines) — add to or replace an existing routine."
        });
        return;
      }
      if (!res.ok) {
        setToast({ kind: "err", text: data.error ?? "Save failed." });
        return;
      }
      await refreshSession();
      setToast({
        kind: "ok",
        text: data.message ?? `Saved "${title}" to Hevy`,
        undoSnapshot: data.backupSnapshot,
        openHevy: true
      });
    } catch {
      setToast({ kind: "err", text: "Network error." });
    } finally {
      setBusyText(null);
    }
  };

  const handleUndo = async (snap: SnapshotItem) => {
    setToast(null);
    setBusyText("Restoring previous routine...");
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
        setToast({ kind: "err", text: data.error ?? "Restore failed." });
        return;
      }
      await refreshSession();
      setToast({ kind: "ok", text: cleanArrows(data.summary ?? "Restored previous routine.") });
    } catch {
      setToast({ kind: "err", text: "Network error." });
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
      const res = await fetch(`${API_BASE}/api/hevy/routines/rename`, {
        method: "POST",
        headers: buildHeaders(true),
        body: JSON.stringify({ routineId, newTitle: clean })
      });
      const data = await res.json();
      if (!res.ok) {
        setToast({ kind: "err", text: data.error ?? "Rename failed." });
        return;
      }
      await refreshSession();
      setToast({
        kind: "ok",
        text: data.message ?? `Renamed to "${clean}"`,
        undoSnapshot: data.backupSnapshot
      });
    } catch {
      setToast({ kind: "err", text: "Network error." });
    } finally {
      setBusyText(null);
    }
  };

  // Gym Helpers (Deduplicated by Name)
  const saveGymUpdate = async (updated: GymProfile) => {
    const next = gyms.some((g) => g.id === updated.id)
      ? gyms.map((g) => (g.id === updated.id ? updated : g))
      : [...gyms, updated];
    setGyms(next);
    setActiveGymId(updated.id);
    await persistLocal({ gyms: next, activeGymId: updated.id });
    await recompileForGym(extract, updated, slotOverrides, customExTitles);
    fetch(`${API_BASE}/api/gyms/scan`, {
      method: "POST",
      headers: buildHeaders(true),
      body: JSON.stringify({ saveCustomGym: updated })
    }).catch(() => undefined);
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
    const created: GymProfile = {
      ...DEFAULT_MY_GYM,
      ...tpl,
      id: `gym-${Date.now().toString(36)}`,
      name: clean.slice(0, 48),
      source: "custom"
    };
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

  const folderMap = useMemo(() => new Map(folders.map((f) => [f.id, f.title])), [folders]);

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.bg }]}>
      <StatusBar style={isDark ? "light" : "dark"} />

      {/* Minimal Top Bar */}
      <View style={[styles.topBar, { backgroundColor: colors.card, borderBottomColor: colors.border }]}>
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

      {/* Single Minimal Toast */}
      {busyText ? (
        <View style={[styles.toastBar, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <ActivityIndicator size="small" color={colors.accent} />
          <Text style={[styles.toastText, { color: colors.ink }]}>{busyText}</Text>
        </View>
      ) : toast ? (
        <View
          testID="toast-banner"
          style={[
            styles.toastBar,
            {
              backgroundColor: toast.kind === "ok" ? colors.okBg : colors.errBg,
              borderColor: toast.kind === "ok" ? colors.okBorder : colors.border
            }
          ]}
        >
          <Text
            style={[styles.toastText, { color: toast.kind === "ok" ? colors.ok : colors.err }]}
            numberOfLines={2}
          >
            {toast.text}
          </Text>
          {toast.undoSnapshot && (
            <Pressable
              onPress={() => void handleUndo(toast.undoSnapshot!)}
              style={[styles.pillChip, { height: 28, backgroundColor: colors.card, borderColor: colors.border }]}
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
              style={[styles.pillChip, { height: 28, backgroundColor: colors.accent, borderColor: colors.accent }]}
            >
              <Text style={styles.primaryChipText}>Open Hevy</Text>
            </Pressable>
          )}
          <Pressable onPress={() => setToast(null)} hitSlop={8}>
            <Text style={{ fontSize: 18, color: colors.secondary, paddingHorizontal: 4 }}>×</Text>
          </Pressable>
        </View>
      ) : null}

      <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
        {/* =============================================================== */}
        {/* TAB 1: WORKOUT                                                  */}
        {/* =============================================================== */}
        {activeTab === "workout" && (
          <View style={styles.stack}>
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
                      placeholder="YouTube or Instagram Reel link"
                      placeholderTextColor={colors.muted}
                      value={urlInput}
                      onChangeText={setUrlInput}
                      autoCapitalize="none"
                      autoCorrect={false}
                    />
                    <Pressable
                      testID="import-url-btn"
                      onPress={() => void handleImportUrl()}
                      style={[styles.compactBtn, { backgroundColor: colors.accent }]}
                    >
                      <Text style={styles.compactBtnText}>Import</Text>
                    </Pressable>
                  </View>

                  <View style={styles.pillsRow}>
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
                        {selectedClip ? selectedClip.fileName.slice(0, 18) : "Video file"}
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
                        placeholder="e.g. Deadlift -> Hang Clean -> OHP 4x5, Incline DB Press 3x10"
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
                </View>
              ) : (
                <View style={styles.innerStack}>
                  {/* Lyfta-Style Compact Filter Pills */}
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
                        {activeGym.name}
                        {missingCount > 0 ? ` · ${missingCount} off` : ""}
                      </Text>
                    </Pressable>
                  </View>

                  {/* 2-Column Original ReelToRack Split Cards */}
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

            {/* Lyfta-Inspired Clean Exercise List (Only Rendered When Active) */}
            {plan && (
              <View
                testID="workout-result-card"
                style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}
              >
                <View style={styles.titleRow}>
                  <TextInput
                    testID="workout-title-input"
                    style={[styles.workoutTitleInput, { color: colors.ink }]}
                    value={workoutTitle}
                    onChangeText={setWorkoutTitle}
                  />
                  <Pressable
                    testID="clear-workout-btn"
                    onPress={() => {
                      setPlan(null);
                      setExtract(null);
                    }}
                    style={[styles.circleBtn, { backgroundColor: colors.tile, borderColor: colors.border }]}
                  >
                    <Text style={{ fontSize: 17, color: colors.secondary }}>×</Text>
                  </Pressable>
                </View>

                <Text style={[styles.countSubtitle, { color: colors.muted }]}>
                  RACK SHEET · {plan.slots.length} MOVEMENTS
                </Text>

                {plan.slots.map((slot, idx) => {
                  const ex = plan.hevyPostRoutinePayload.routine.exercises[slot.slotIndex];
                  const sets = ex?.sets.filter((s) => s.type !== "warmup") ?? [];
                  const first = sets[0];
                  const reps = first?.rep_range
                    ? `${first.rep_range.start ?? first.reps ?? 8}–${first.rep_range.end ?? 12}`
                    : `${first?.reps ?? 10}`;
                  const wt = formatWeight(first?.weight_kg, activeGym.unitSystem);
                  const expanded = expandedSlotIdx === slot.slotIndex;

                  return (
                    <View
                      key={slot.slotIndex}
                      style={[
                        styles.exRow,
                        idx > 0 && { borderTopWidth: 1, borderTopColor: colors.border }
                      ]}
                    >
                      <Pressable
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
                              {sets.length} × {reps}
                              {wt ? ` · ${wt}` : ""}
                            </Text>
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
                                  ✦ Custom
                                </Text>
                              </View>
                            )}
                          </View>
                        </View>

                        <Svg width={15} height={15} viewBox="0 0 24 24" fill="none" stroke={colors.muted} strokeWidth={2}>
                          <Path d={expanded ? "m18 15-6-6-6 6" : "m6 9 6 6 6-6"} />
                        </Svg>
                      </Pressable>

                      {expanded && (
                        <View style={[styles.exDrawer, { backgroundColor: colors.tile }]}>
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
                                  const next = {
                                    ...customExTitles,
                                    [slot.slotIndex]: slotNameDraft.trim()
                                  };
                                  setCustomExTitles(next);
                                  setEditingSlotIdx(null);
                                  void recompileForGym(extract, activeGym, slotOverrides, next);
                                }}
                                style={[styles.pillChip, { backgroundColor: colors.accent, borderColor: colors.accent }]}
                              >
                                <Text style={styles.primaryChipText}>Save</Text>
                              </Pressable>
                            </View>
                          ) : (
                            <View style={styles.pillsRow}>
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
                                    setSlotOverrides(next);
                                    void recompileForGym(extract, activeGym, next, customExTitles);
                                  }}
                                  style={[styles.pillChip, { backgroundColor: colors.card, borderColor: colors.border }]}
                                >
                                  <Text style={[styles.pillText, { color: colors.ink }]}>
                                    Use {slot.fallbackNativeTemplate.title}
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
                                    void recompileForGym(extract, activeGym, next, customExTitles);
                                  }}
                                  style={[styles.pillChip, { backgroundColor: colors.card, borderColor: colors.border }]}
                                >
                                  <Text style={[styles.pillText, { color: colors.ink }]}>
                                    Use Custom Move
                                  </Text>
                                </Pressable>
                              )}
                            </View>
                          )}
                        </View>
                      )}
                    </View>
                  );
                })}

                <Pressable
                  testID="save-to-hevy-btn"
                  onPress={() => {
                    if (hevyConnected) {
                      setSyncMode("create");
                      setTargetRoutineId(null);
                      setShowSaveModal(true);
                    } else {
                      void handleConnectHevy();
                    }
                  }}
                  style={[styles.primaryPillBtn, { backgroundColor: colors.accent, marginTop: 14 }]}
                >
                  <Text style={styles.primaryPillText}>
                    {hevyConnected ? "Save to Hevy" : "Connect Hevy to Save"}
                  </Text>
                </Pressable>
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
                <Pressable
                  testID="refresh-routines-btn"
                  onPress={() => void refreshSession()}
                  style={[styles.circleBtn, { backgroundColor: colors.tile, borderColor: colors.border }]}
                >
                  <Svg width={15} height={15} viewBox="0 0 24 24" fill="none" stroke={colors.ink} strokeWidth={2}>
                    <Path d="M21 12a9 9 0 1 1-2.64-6.36M21 3v6h-6" />
                  </Svg>
                </Pressable>
              )}
            </View>

            {!hevyConnected ? (
              <View style={styles.emptyWrap}>
                <Pressable
                  testID="routines-connect-btn"
                  onPress={() => void handleConnectHevy()}
                  style={[styles.primaryPillBtn, { backgroundColor: colors.accent, maxWidth: 220 }]}
                >
                  <Text style={styles.primaryPillText}>Connect Hevy</Text>
                </Pressable>
              </View>
            ) : routines.length === 0 ? (
              <View style={styles.emptyWrap}>
                <Text style={{ color: colors.muted, fontSize: 13.5 }}>No routines in Hevy yet.</Text>
              </View>
            ) : (
              routines.map((r, idx) => {
                const locked = isProtectedRoutine(r);
                const folder = r.folderId ? folderMap.get(r.folderId) : null;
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
                      <View style={styles.exMain}>
                        <View
                          style={[
                            styles.exIconTile,
                            { backgroundColor: colors.tile, borderColor: colors.border }
                          ]}
                        >
                          <NavTabIcon id="routines" color={colors.ink} />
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
                          {plan && (
                            <Pressable
                              onPress={() => {
                                setSyncMode("append");
                                setTargetRoutineId(r.id);
                                setShowSaveModal(true);
                              }}
                              style={[
                                styles.pillChip,
                                { backgroundColor: colors.accentSoft, borderColor: colors.accent }
                              ]}
                            >
                              <Text style={[styles.pillText, { color: colors.accentText }]}>+ Add</Text>
                            </Pressable>
                          )}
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
                        </View>
                      </View>
                    )}
                  </View>
                );
              })
            )}
          </View>
        )}

        {/* =============================================================== */}
        {/* TAB 3: GYM (Visual Equipment Grid — Zero Duplicate Spam)        */}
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
                      setIsRenamingGym(false);
                      if (clean) void saveGymUpdate({ ...activeGym, name: clean.slice(0, 48) });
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

            {/* Gym Switcher Pills */}
            <View style={styles.pillsRow}>
              {gyms.map((g) => {
                const active = g.id === activeGym.id;
                return (
                  <Pressable
                    key={g.id}
                    testID={`select-gym-${g.id}`}
                    onPress={() => {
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

            {/* Max DB & Stack Step Pills */}
            <View style={[styles.pillsRow, { marginTop: 6 }]}>
              <Text style={[styles.microLabel, { color: colors.muted }]}>MAX DB</Text>
              {[50, 60, 75, 80, 100, 120].map((cap) => {
                const active = activeGym.increments.dumbbellMax === cap;
                return (
                  <Pressable
                    key={cap}
                    onPress={() =>
                      void saveGymUpdate({
                        ...activeGym,
                        increments: { ...activeGym.increments, dumbbellMax: cap }
                      })
                    }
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
                      {cap}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <View style={styles.pillsRow}>
              <Text style={[styles.microLabel, { color: colors.muted }]}>CABLE STEP</Text>
              {[5, 10, 15].map((step) => {
                const active = activeGym.increments.cableStackStep === step;
                return (
                  <Pressable
                    key={step}
                    onPress={() =>
                      void saveGymUpdate({
                        ...activeGym,
                        increments: { ...activeGym.increments, cableStackStep: step }
                      })
                    }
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
                      {step} {activeGym.unitSystem}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {/* Visual 2-Column Equipment Tiles Grid */}
            <Text style={[styles.microLabel, { color: colors.muted, marginTop: 4 }]}>EQUIPMENT</Text>
            <View style={styles.equipGrid}>
              {EQUIPMENT_ITEMS.map((item) => {
                const on = activeGym.specificHardware[item.key];
                return (
                  <Pressable
                    key={item.key}
                    testID={`equip-${item.key}`}
                    onPress={() =>
                      void saveGymUpdate({
                        ...activeGym,
                        specificHardware: {
                          ...activeGym.specificHardware,
                          [item.key]: !on
                        }
                      })
                    }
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

      {/* Fixed Minimal 3-Tab Bottom Navigation Bar */}
      <View style={[styles.bottomBar, { backgroundColor: colors.card, borderTopColor: colors.border }]}>
        {(
          [
            ["workout", "Workout"],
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

      {/* Minimal Save to Hevy Sheet */}
      <Modal
        visible={showSaveModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowSaveModal(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalSheet, { backgroundColor: colors.card, borderColor: colors.border }]}>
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

            <View style={styles.pillsRow}>
              {(
                [
                  ["create", "New Routine"],
                  ["append", "Add to Existing"],
                  ["replace", "Replace"]
                ] as const
              ).map(([m, label]) => {
                const active = syncMode === m;
                return (
                  <Pressable
                    key={m}
                    onPress={() => setSyncMode(m)}
                    style={[
                      styles.pillChip,
                      {
                        backgroundColor: active ? colors.accentSoft : colors.tile,
                        borderColor: active ? colors.accent : colors.border
                      }
                    ]}
                  >
                    <Text style={[styles.pillText, { color: active ? colors.accentText : colors.ink }]}>
                      {label}
                    </Text>
                  </Pressable>
                );
              })}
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
              </View>
            ) : (
              <ScrollView style={{ maxHeight: 190 }}>
                {routines.map((r) => {
                  const locked = syncMode === "replace" && isProtectedRoutine(r);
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
                })}
              </ScrollView>
            )}

            <Pressable
              testID="confirm-save-btn"
              onPress={() => void handleSaveToHevy()}
              style={[styles.primaryPillBtn, { backgroundColor: colors.accent }]}
            >
              <Text style={styles.primaryPillText}>Confirm &amp; Save</Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      {/* Consolidated Settings & Onboarding Sheet */}
      <Modal
        visible={showSettingsModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowSettingsModal(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalSheet, { backgroundColor: colors.card, borderColor: colors.border }]}>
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
                      onPress={() => void saveGymUpdate({ ...activeGym, unitSystem: u })}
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

            {/* Optional Gemini API Key */}
            <View style={{ borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 11, gap: 8 }}>
              <Text style={[styles.settingsLabel, { color: colors.ink }]}>
                Gemini API Key (Optional)
              </Text>
              <View style={styles.linkRow}>
                <TextInput
                  style={[
                    styles.inputBox,
                    {
                      flex: 1,
                      height: 40,
                      backgroundColor: colors.bg,
                      borderColor: colors.borderStrong,
                      color: colors.ink
                    }
                  ]}
                  placeholder="AIzaSy..."
                  placeholderTextColor={colors.muted}
                  value={byokDraft}
                  onChangeText={setByokDraft}
                  autoCapitalize="none"
                  autoCorrect={false}
                  secureTextEntry
                />
                <Pressable
                  testID="save-byok-btn"
                  onPress={async () => {
                    const clean = byokDraft.trim();
                    setByokKey(clean);
                    await writeSecureItem(SECURE_BYOK_KEY, clean || null);
                    setShowSettingsModal(false);
                  }}
                  style={[
                    styles.pillChip,
                    { height: 40, backgroundColor: colors.accent, borderColor: colors.accent }
                  ]}
                >
                  <Text style={styles.primaryChipText}>Save</Text>
                </Pressable>
              </View>
            </View>

            {/* Active Gym Summary & Privacy */}
            <View style={[styles.titleRow, { paddingTop: 2 }]}>
              <Text style={{ fontSize: 12, color: colors.muted }}>
                Active gym: {activeGym.name}
                {missingCount > 0 ? ` (${missingCount} off)` : ""}
              </Text>
              <Pressable onPress={() => void RNLinking.openURL(`${API_BASE}/privacy`)} hitSlop={8}>
                <Text style={{ fontSize: 12, color: colors.muted, textDecorationLine: "underline" }}>
                  Privacy
                </Text>
              </Pressable>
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
  safe: { flex: 1 },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    paddingVertical: 10,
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
  authBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    height: 34,
    paddingHorizontal: 10,
    borderRadius: 999,
    borderWidth: 1,
    maxWidth: 112
  },
  liveDot: { width: 6, height: 6, borderRadius: 3 },
  authText: { fontSize: 12, fontWeight: "700" },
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
    fontSize: 19,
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
  exIconTile: {
    width: 40,
    height: 40,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center"
  },
  exBody: { flex: 1, gap: 2 },
  exName: { fontSize: 15, fontWeight: "600" },
  exMetaRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 },
  exMetaText: { fontSize: 13 },
  miniBadge: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 999 },
  miniBadgeText: { fontSize: 11, fontWeight: "600" },
  exDrawer: {
    marginLeft: 41,
    padding: 10,
    borderRadius: 10,
    gap: 8
  },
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
    paddingTop: 5,
    paddingBottom: 6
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
