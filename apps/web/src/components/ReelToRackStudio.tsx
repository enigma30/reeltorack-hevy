"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BRAND,
  CompiledRoutinePlan,
  GYM_PRESETS,
  GymProfile,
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

const LOCAL_STATE_KEY = "reeltorack_hevy_state_v1";
const BYOK_STORAGE_KEY = "rtr_byok_gemini_key_session";
const THEME_STORAGE_KEY = "rtr_theme_pref_v1";

const DEFAULT_MY_GYM: GymProfile = {
  ...GYM_PRESETS[0]!,
  id: "my-gym-default",
  name: "My Gym",
  source: "custom"
};

const EQUIPMENT_ITEMS: ReadonlyArray<{ key: HardwareKey; label: string; kind: "bar" | "cable" | "machine" | "body" }> = [
  { key: "barbell_olympic", label: "Barbell", kind: "bar" },
  { key: "ez_curl_bar", label: "EZ-Bar", kind: "bar" },
  { key: "trap_bar", label: "Trap Bar", kind: "bar" },
  { key: "adjustable_bench", label: "Bench", kind: "body" },
  { key: "dual_adjustable_cable", label: "Cables", kind: "cable" },
  { key: "lat_pulldown_station", label: "Lat Pulldown", kind: "cable" },
  { key: "seated_row_cable", label: "Cable Row", kind: "cable" },
  { key: "smith_machine", label: "Smith", kind: "machine" },
  { key: "leg_press", label: "Leg Press", kind: "machine" },
  { key: "hack_or_pendulum_squat", label: "Hack Squat", kind: "machine" },
  { key: "leg_extension_curl", label: "Leg Ext / Curl", kind: "machine" },
  { key: "pec_deck_fly", label: "Pec Deck", kind: "machine" },
  { key: "pullup_bar", label: "Pull-Up Bar", kind: "body" },
  { key: "dip_bars", label: "Dip Bars", kind: "body" }
];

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

/** Clean geometric training-split line icons (original ReelToRack Rack aesthetic) */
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

/** Crisp 46x46 Exercise / Equipment Glyph matching movement name */
function ExerciseTileIcon({ name, isComplex }: { name: string; isComplex?: boolean }) {
  const lower = name.toLowerCase();
  if (isComplex || lower.includes("→") || lower.includes("complex")) {
    return (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M17 3h4v4M7 21H3v-4M21 3l-7 7M3 21l7-7" />
      </svg>
    );
  }
  if (lower.includes("cable") || lower.includes("pulldown") || lower.includes("pushdown") || lower.includes("fly")) {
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

  // Generate Mode
  const [focus, setFocus] = useState<GymPlanFocus>("upper");
  const [duration, setDuration] = useState<30 | 45 | 60>(45);

  // Active Compiled Workout (Starts EMPTY — zero fake preloaded data!)
  const [extract, setExtract] = useState<VideoWorkoutExtract | null>(null);
  const [plan, setPlan] = useState<CompiledRoutinePlan | null>(null);
  const [workoutTitle, setWorkoutTitle] = useState("");
  const [slotOverrides, setSlotOverrides] = useState<Record<number, "CUSTOM_MINT" | "NATIVE_FALLBACK">>({});
  const [customExTitles, setCustomExTitles] = useState<Record<number, string>>({});
  const [expandedSlotIdx, setExpandedSlotIdx] = useState<number | null>(null);
  const [editingSlotIdx, setEditingSlotIdx] = useState<number | null>(null);
  const [slotNameDraft, setSlotNameDraft] = useState("");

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
      const merged = sanitizeGymList([
        ...(localGyms ?? []),
        ...(sess?.gyms ?? [])
      ]);
      setGyms(merged);
      const chosen =
        merged.find((g) => g.id === localActiveId) ?? merged[0] ?? DEFAULT_MY_GYM;
      setActiveGymId(chosen.id);
      persistGymsLocally(merged, chosen.id);

      if (hevyParam === "connected") {
        if (sess?.connected) {
          setToast({
            kind: "success",
            text: `Connected as @${sess.username ?? "hevy"}`
          });
        }
        const url = new URL(window.location.href);
        url.searchParams.delete("hevy");
        window.history.replaceState({}, "", url.pathname + url.search);
      } else if (hevyParam) {
        setToast({ kind: "error", text: `Hevy connection error (${hevyParam})` });
      }
    })();
  }, [persistGymsLocally, refreshSession]);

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
      titles: Record<number, string>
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
            customExerciseTitles: titles
          })
        });
        const data = (await res.json()) as { plan?: CompiledRoutinePlan };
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

  const applyWorkout = (nextExtract: VideoWorkoutExtract, nextPlan: CompiledRoutinePlan) => {
    setExtract(nextExtract);
    setPlan(nextPlan);
    setSlotOverrides({});
    setCustomExTitles({});
    setExpandedSlotIdx(null);
    setEditingSlotIdx(null);
    setWorkoutTitle(cleanArrows(nextPlan.hevyPostRoutinePayload.routine.title));
  };

  const handleImportUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValidVideoUrl(urlInput)) {
      setToast({ kind: "error", text: "Enter a YouTube, Shorts, Instagram Reel, or TikTok link." });
      return;
    }
    setToast({ kind: "loading", text: "Importing workout..." });
    try {
      const res = await fetch("/api/video/extract", {
        method: "POST",
        headers: buildHeaders(true),
        body: JSON.stringify({
          url: urlInput.trim(),
          gymProfile: activeGym,
          useShortNames: true
        })
      });
      const data = (await res.json()) as {
        status?: string;
        extract?: VideoWorkoutExtract;
        plan?: CompiledRoutinePlan;
        reason?: string;
        error?: string;
      };
      if (data.status === "NEEDS_CLIP_UPLOAD") {
        setShowTextBox(true);
        setToast({
          kind: "error",
          text: data.reason ?? "Social post requires login — select the saved .mp4 or paste text."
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
    const created: GymProfile = {
      ...base,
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
    persistGymsLocally(remaining, nextActive.id);
    await recompileForGym(extract, nextActive, slotOverrides, customExTitles);
  };

  const isConnected = Boolean(sessionState?.connected);
  const routines = sessionState?.existingHevyRoutines ?? [];
  const folders = sessionState?.existingHevyFolders ?? [];
  const folderMap = useMemo(() => new Map(folders.map((f) => [f.id, f.title])), [folders]);
  const missingCount = useMemo(
    () => EQUIPMENT_ITEMS.filter((i) => !activeGym.specificHardware[i.key]).length,
    [activeGym]
  );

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
        {/* TAB 1: WORKOUT (Import Link/Clip OR Lyfta-Style Generate)       */}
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
                      placeholder="YouTube or Instagram Reel link"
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
                      <span>{pickedVideoFile ? pickedVideoFile.name.slice(0, 22) : "Video file"}</span>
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
                        placeholder="e.g. Deadlift -> Hang Clean -> OHP 4x5, Incline DB Press 3x10"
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
                  {/* Lyfta-Style Compact Filter Pills */}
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
                      <span>{activeGym.name}</span>
                    </button>
                  </div>

                  {/* Split Selector Grid */}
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

            {/* Lyfta-Inspired Clean Exercise List (Only Rendered When Active) */}
            {plan && (
              <section className="card">
                <div className="workout-title-row">
                  <input
                    type="text"
                    aria-label="Workout Title"
                    className="workout-title-input"
                    value={workoutTitle}
                    onChange={(e) => setWorkoutTitle(e.target.value)}
                  />
                  <button
                    type="button"
                    className="circle-btn"
                    aria-label="Clear workout"
                    title="Clear"
                    onClick={() => {
                      setPlan(null);
                      setExtract(null);
                    }}
                  >
                    ×
                  </button>
                </div>

                <div className="count-subtitle">
                  Rack Sheet · {plan.slots.length} Movements
                </div>

                <div className="exercise-rows">
                  {plan.slots.map((slot) => {
                    const ex = plan.hevyPostRoutinePayload.routine.exercises[slot.slotIndex];
                    const sets = ex?.sets.filter((s) => s.type !== "warmup") ?? [];
                    const first = sets[0];
                    const reps = first?.rep_range
                      ? `${first.rep_range.start ?? first.reps ?? 8}–${first.rep_range.end ?? 12}`
                      : `${first?.reps ?? 10}`;
                    const wt = formatWeight(first?.weight_kg, activeGym.unitSystem);
                    const expanded = expandedSlotIdx === slot.slotIndex;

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
                                {sets.length} × {reps}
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

                        {expanded && (
                          <div className="ex-drawer">
                            {slot.gymSwapApplied && (
                              <div style={{ color: "var(--warn)", fontWeight: 600 }}>
                                {cleanArrows(slot.gymSwapApplied.reason)}
                              </div>
                            )}
                            {slot.pinnedExerciseNotes && (
                              <div>{cleanArrows(slot.pinnedExerciseNotes)}</div>
                            )}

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
                                    const next = {
                                      ...customExTitles,
                                      [slot.slotIndex]: slotNameDraft.trim()
                                    };
                                    setCustomExTitles(next);
                                    setEditingSlotIdx(null);
                                    void recompileForGym(extract, activeGym, slotOverrides, next);
                                  }}
                                >
                                  Save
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
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                <div style={{ marginTop: 16 }}>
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
        {/* TAB 2: ROUTINES (Clean Live Hevy List)                          */}
        {/* =============================================================== */}
        {activeTab === "routines" && (
          <section className="card">
            <div className="workout-title-row">
              <h1 style={{ fontSize: 20, fontWeight: 750 }}>Routines</h1>
              {isConnected && (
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
              )}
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
                        <div className="exercise-main">
                          <div className="ex-icon-tile">
                            <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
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
        {/* TAB 3: GYM (Visual Equipment Tiles — Zero Duplicate Spam)       */}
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
                      setIsRenamingGym(false);
                      if (clean) void saveGymUpdate({ ...activeGym, name: clean.slice(0, 48) });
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

            {/* Gym Switcher Pills */}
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

            {/* Compact Dumbbell Cap & Stack Step Pills */}
            <div className="filter-pills" style={{ marginTop: 14 }}>
              <span style={{ fontSize: 12, fontWeight: 700, color: "var(--text-muted)" }}>
                MAX DB
              </span>
              {[50, 60, 75, 80, 100, 120].map((cap) => (
                <button
                  key={cap}
                  type="button"
                  className={`pill-chip tnum ${activeGym.increments.dumbbellMax === cap ? "active" : ""}`}
                  style={{ height: 30, padding: "0 10px" }}
                  onClick={() =>
                    void saveGymUpdate({
                      ...activeGym,
                      increments: { ...activeGym.increments, dumbbellMax: cap }
                    })
                  }
                >
                  {cap}
                </button>
              ))}
            </div>

            <div className="filter-pills" style={{ marginTop: 8 }}>
              <span style={{ fontSize: 12, fontWeight: 700, color: "var(--text-muted)" }}>
                CABLE STEP
              </span>
              {[5, 10, 15].map((step) => (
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

            {/* Visual Equipment Grid */}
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
              {EQUIPMENT_ITEMS.map((item) => {
                const on = activeGym.specificHardware[item.key];
                return (
                  <button
                    key={item.key}
                    type="button"
                    className={`equip-tile ${!on ? "missing" : ""}`}
                    onClick={() =>
                      void saveGymUpdate({
                        ...activeGym,
                        specificHardware: {
                          ...activeGym.specificHardware,
                          [item.key]: !on
                        }
                      })
                    }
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

            {/* Weight Units */}
            <div className="settings-row">
              <div className="settings-label">Units</div>
              <div style={{ display: "flex", gap: 6 }}>
                {(["lb", "kg"] as const).map((u) => (
                  <button
                    key={u}
                    type="button"
                    className={`pill-chip ${activeGym.unitSystem === u ? "active" : ""}`}
                    onClick={() => void saveGymUpdate({ ...activeGym, unitSystem: u })}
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
                <button
                  type="button"
                  className="pill-chip primary"
                  style={{ height: 40 }}
                  onClick={() => {
                    if (byokKey.trim()) {
                      window.sessionStorage.setItem(BYOK_STORAGE_KEY, byokKey.trim());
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
              <a href="/privacy" style={{ textDecoration: "underline" }}>Privacy</a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
