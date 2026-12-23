import React, { useMemo, useState } from "react";
import {
  ActivityIndicator,
  Linking,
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
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";

const API_BASE =
  process.env.EXPO_PUBLIC_API_BASE_URL ??
  "https://reeltorack-hevy-544992690643.us-central1.run.app";

type TabId = "build" | "gyms" | "activity";
type BuildMode = "video" | "plan";
type PlanFocus = "full_body" | "upper" | "lower" | "push" | "pull" | "conditioning";

interface GymProfile {
  id: string;
  name: string;
  source: "preset" | "video_scan" | "custom";
  unitSystem: "lb" | "kg";
  availableCategories: string[];
  specificHardware: Record<string, boolean>;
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
  finalDisplayName: string;
  resolution: string;
  pinnedExerciseNotes: string;
  equipmentCategory?: string;
}

interface RoutinePreview {
  title: string;
  slots: CompiledSlot[];
  rawExtract: Record<string, unknown>;
}

interface ProgressionReceipt {
  id: string;
  routineId: string;
  routineTitle: string;
  summary: string;
  snapshotId: string;
}

const INITIAL_GYMS: GymProfile[] = [
  {
    id: "commercial-full",
    name: "Regular Gym",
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
    id: "commercial-no-ez-10stack",
    name: "Neighborhood Gym (No EZ-Bar)",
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
    scanNotes: ["No EZ curl bar; cable stacks jump in 10-lb steps without micro-weights."]
  },
  {
    id: "office-gym",
    name: "Office Gym",
    source: "custom",
    unitSystem: "lb",
    availableCategories: ["none", "dumbbell", "machine", "kettlebell", "resistance_band"],
    specificHardware: {
      barbell_olympic: false,
      ez_curl_bar: false,
      trap_bar: false,
      smith_machine: false,
      dual_adjustable_cable: true,
      lat_pulldown_station: true,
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
      dumbbellMax: 60,
      dumbbellStep: 5,
      cableStackStep: 10,
      cableHasAddOnMicroWeight: false,
      barbellMinPlatePair: 5,
      machineStackStep: 10
    },
    scanNotes: ["Dumbbells 5-60 lb, dual cable stack (10-lb jumps), lat pulldown, pull-up bar, bench."]
  },
  {
    id: "hotel-50lb-10stack",
    name: "Temp Hotel Gym",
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
    scanNotes: ["Dumbbells up to 50 lb, dual cable station (10-lb pin steps), adjustable bench."]
  }
];

const SUPPORTED_VIDEO_HOSTS = [
  "youtube.com",
  "youtu.be",
  "instagram.com",
  "tiktok.com"
];

function isValidVideoUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw.trim());
    const host = parsed.hostname.toLowerCase();
    return SUPPORTED_VIDEO_HOSTS.some((d) => host === d || host.endsWith(`.${d}`));
  } catch {
    return false;
  }
}

function formatResolutionLabel(res: string): string {
  if (res === "NATIVE_MATCH" || res === "native_hevy") return "Hevy Library";
  if (res === "NATIVE_FALLBACK" || res === "equipment_swap") return "Gym Adapted";
  if (res === "CUSTOM_MINT" || res === "custom_mint") return "Custom Move";
  return "Hevy Match";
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
            subtle: "#22242A",
            border: "#2A2D35",
            ink: "#F3F4F6",
            muted: "#9CA3AF",
            accent: "#1D7AFC",
            accentSoft: "#17253B",
            successBg: "#14291E",
            successInk: "#4ADE80",
            errorBg: "#2C1618",
            errorInk: "#F87171"
          }
        : {
            bg: "#F4F5F7",
            card: "#FFFFFF",
            subtle: "#EEF0F4",
            border: "#E2E5EC",
            ink: "#111318",
            muted: "#5A6070",
            accent: "#1D7AFC",
            accentSoft: "#EBF3FF",
            successBg: "#ECFDF3",
            successInk: "#15803D",
            errorBg: "#FEF2F2",
            errorInk: "#B91C1C"
          },
    [isDark]
  );

  const [activeTab, setActiveTab] = useState<TabId>("build");
  const [buildMode, setBuildMode] = useState<BuildMode>("video");
  const [gyms, setGyms] = useState<GymProfile[]>(INITIAL_GYMS);
  const [activeGymId, setActiveGymId] = useState<string>("commercial-no-ez-10stack");
  const activeGym = useMemo(
    () => gyms.find((g) => g.id === activeGymId) ?? gyms[0]!,
    [gyms, activeGymId]
  );

  const [videoUrl, setVideoUrl] = useState("");
  const [planFocus, setPlanFocus] = useState<PlanFocus>("upper");
  const [planDuration, setPlanDuration] = useState<30 | 45 | 60>(45);

  const [busyMessage, setBusyMessage] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const [routinePreview, setRoutinePreview] = useState<RoutinePreview | null>(null);
  const [editableTitle, setEditableTitle] = useState<string>("");

  const [renameInput, setRenameInput] = useState<string>("");
  const [receipt, setReceipt] = useState<ProgressionReceipt | null>(null);

  const applyCompiledResult = (data: {
    plan: {
      hevyPostRoutinePayload: { routine: { title: string } };
      slots: CompiledSlot[];
    };
    extract: Record<string, unknown>;
  }) => {
    const cleanTitle = data.plan.hevyPostRoutinePayload.routine.title;
    setRoutinePreview({
      title: cleanTitle,
      slots: data.plan.slots,
      rawExtract: data.extract
    });
    setEditableTitle(cleanTitle);
  };

  const compileVideo = async (opts: { demoId?: string; url?: string }) => {
    if (opts.url) {
      if (!isValidVideoUrl(opts.url)) {
        setBanner({
          kind: "err",
          text: "Enter a valid YouTube, YouTube Short, Instagram Reel, or TikTok link."
        });
        return;
      }
    } else {
      setVideoUrl("");
    }

    setBanner(null);
    setBusyMessage("Building routine for your selected gym...");
    try {
      const payload = opts.demoId
        ? { demoScenarioId: opts.demoId, gymProfile: activeGym, useShortNames: true }
        : { url: opts.url!.trim(), gymProfile: activeGym, useShortNames: true };

      const res = await fetch(`${API_BASE}/api/video/extract`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok || !data.plan) {
        setBanner({ kind: "err", text: data.error ?? "Could not compile workout video." });
        return;
      }
      applyCompiledResult(data);
      setBanner({
        kind: "ok",
        text: `Adapted ${data.plan.slots.length} exercises for ${activeGym.name}.`
      });
    } catch (err) {
      setBanner({
        kind: "err",
        text: err instanceof Error ? err.message : "Network connection failed."
      });
    } finally {
      setBusyMessage(null);
    }
  };

  const generateGymPlan = async () => {
    setBanner(null);
    setBusyMessage(`Designing ${planDuration}-min ${planFocus.replace("_", " ")} plan...`);
    try {
      const res = await fetch(`${API_BASE}/api/routines/plan`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          gymProfile: activeGym,
          focus: planFocus,
          durationMinutes: planDuration,
          useShortNames: true
        })
      });
      const data = await res.json();
      if (!res.ok || !data.plan) {
        setBanner({ kind: "err", text: data.error ?? "Could not build gym plan." });
        return;
      }
      applyCompiledResult(data);
      setBanner({
        kind: "ok",
        text: `Built ${planDuration}-min routine for ${activeGym.name}.`
      });
    } catch (err) {
      setBanner({
        kind: "err",
        text: err instanceof Error ? err.message : "Network connection failed."
      });
    } finally {
      setBusyMessage(null);
    }
  };

  const syncToHevy = async () => {
    if (!routinePreview) return;
    setBanner(null);
    setBusyMessage("Syncing routine & custom exercises...");
    try {
      const customTitle = editableTitle.trim() || routinePreview.title;
      const res = await fetch(`${API_BASE}/api/hevy/routines/sync`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          extract: {
            ...routinePreview.rawExtract,
            routineTitle: customTitle
          },
          gymProfile: activeGym,
          routineTitleOverride: customTitle,
          syncMode: "create",
          useShortNames: true
        })
      });
      const data = await res.json();
      if (!res.ok) {
        setBanner({ kind: "err", text: data.error ?? "Sync failed." });
        return;
      }
      setBanner({
        kind: "ok",
        text: data.message ?? `Prepared "${customTitle}" for Hevy.`
      });
      const canOpen = await Linking.canOpenURL("hevy://");
      if (canOpen) {
        await Linking.openURL("hevy://");
      }
    } catch {
      setBanner({ kind: "err", text: "Could not reach ReelToRack sync service." });
    } finally {
      setBusyMessage(null);
    }
  };

  const addQuickGym = (presetType: "office" | "hotel" | "garage") => {
    const stamp = Date.now().toString(36).slice(-4);
    const base =
      presetType === "office"
        ? INITIAL_GYMS[2]!
        : presetType === "hotel"
          ? INITIAL_GYMS[3]!
          : INITIAL_GYMS[1]!;
    const label =
      presetType === "office"
        ? "Office Gym"
        : presetType === "hotel"
          ? "Temp Hotel Gym"
          : "Home Garage Gym";
    const created: GymProfile = {
      ...base,
      id: `custom-${presetType}-${stamp}`,
      name: label,
      source: "custom"
    };
    setGyms((prev) => [created, ...prev]);
    setActiveGymId(created.id);
    setRenameInput(created.name);
    setBanner({ kind: "ok", text: `Added "${created.name}". Rename or scan equipment below.` });
  };

  const renameActiveGym = async () => {
    const nextName = renameInput.trim();
    if (!nextName) {
      setBanner({ kind: "err", text: "Enter a gym name before saving." });
      return;
    }
    const updated: GymProfile = { ...activeGym, name: nextName };
    setGyms((prev) => prev.map((g) => (g.id === activeGym.id ? updated : g)));
    setBanner({ kind: "ok", text: `Renamed gym to "${nextName}".` });
    try {
      await fetch(`${API_BASE}/api/gyms/scan`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ saveCustomGym: updated })
      });
    } catch {
      // Local state update still succeeds offline
    }
  };

  const runSampleHotelScan = async () => {
    setBanner(null);
    setBusyMessage("Scanning 15s hotel gym equipment walkthrough...");
    try {
      const targetName = renameInput.trim() || "Scanned Hotel Gym";
      const res = await fetch(`${API_BASE}/api/gyms/scan`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ demoScan: true, gymName: targetName })
      });
      const data = await res.json();
      if (!res.ok || !data.gym) {
        setBanner({ kind: "err", text: data.error ?? "Scan failed." });
        return;
      }
      const scanned = data.gym as GymProfile;
      setGyms((prev) => [scanned, ...prev.filter((g) => g.id !== scanned.id)]);
      setActiveGymId(scanned.id);
      setRenameInput(scanned.name);
      setBanner({
        kind: "ok",
        text: `Scanned "${scanned.name}" (Max DB ${scanned.increments.dumbbellMax} ${scanned.unitSystem}, ${scanned.increments.cableStackStep}-${scanned.unitSystem} cable steps).`
      });
    } catch {
      setBanner({ kind: "err", text: "Network error during gym scan." });
    } finally {
      setBusyMessage(null);
    }
  };

  const runCameraPhotoScan = async () => {
    setBanner(null);
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      setBanner({ kind: "err", text: "Camera permission is required to scan gym equipment." });
      return;
    }
    const shot = await ImagePicker.launchCameraAsync({
      mediaTypes: ["images"],
      quality: 0.65,
      base64: true
    });
    if (shot.canceled || !shot.assets?.[0]?.base64) return;

    setBusyMessage("Extracting dumbbell rack & cable stack increments...");
    try {
      const targetName = renameInput.trim() || "Camera Scanned Gym";
      const res = await fetch(`${API_BASE}/api/gyms/scan`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          liveFrames: [shot.assets[0].base64],
          gymName: targetName,
          unitSystem: activeGym.unitSystem
        })
      });
      const data = await res.json();
      if (!res.ok || !data.gym) {
        setBanner({ kind: "err", text: data.error ?? "Could not scan photo." });
        return;
      }
      const scanned = data.gym as GymProfile;
      setGyms((prev) => [scanned, ...prev.filter((g) => g.id !== scanned.id)]);
      setActiveGymId(scanned.id);
      setRenameInput(scanned.name);
      setBanner({
        kind: "ok",
        text: `Updated "${scanned.name}" from camera scan. Switch to Build to generate a plan.`
      });
    } catch {
      setBanner({ kind: "err", text: "Could not upload camera frame." });
    } finally {
      setBusyMessage(null);
    }
  };

  const testProgression = async () => {
    setBanner(null);
    setBusyMessage("Running post-workout +1 rep stack progression...");
    try {
      const res = await fetch(`${API_BASE}/api/hevy/webhook/simulate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scenario: "bridge_milestone" })
      });
      const data = await res.json();
      if (!res.ok) {
        setBanner({ kind: "err", text: data.error ?? "Simulation failed." });
        return;
      }
      const decisionText = Array.isArray(data.decisions)
        ? data.decisions.map((d: { summary?: string }) => d.summary).filter(Boolean).join(" · ")
        : "";
      setReceipt({
        id: data.receipt?.workoutId ?? "evt-demo",
        routineId: data.receipt?.hevyRoutineId ?? "sandbox-routine",
        routineTitle:
          data.putRoutinePayload?.routine?.title ?? "Hotel Push & DB Bear Complex (Demo)",
        summary: decisionText || "Progressed target reps by +1 on 10-lb cable stack.",
        snapshotId: typeof data.snapshotId === "string" ? data.snapshotId : ""
      });
      setBanner({ kind: "ok", text: "Updated next session target on 10-lb cable stack." });
    } catch {
      setBanner({ kind: "err", text: "Network error testing progression." });
    } finally {
      setBusyMessage(null);
    }
  };

  const restoreSnapshot = async () => {
    if (!receipt?.snapshotId) return;
    setBanner(null);
    setBusyMessage("Restoring previous routine snapshot...");
    try {
      const res = await fetch(`${API_BASE}/api/hevy/routines/undo`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ snapshotId: receipt.snapshotId })
      });
      const data = await res.json();
      if (!res.ok) {
        setBanner({ kind: "err", text: data.error ?? "Restore failed." });
        return;
      }
      setBanner({
        kind: "ok",
        text: data.message ?? `Restored "${receipt.routineTitle}" to previous snapshot.`
      });
      setReceipt(null);
    } catch {
      setBanner({ kind: "err", text: "Network error restoring snapshot." });
    } finally {
      setBusyMessage(null);
    }
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.bg }]}>
      <StatusBar style={isDark ? "light" : "dark"} />

      {/* Header */}
      <View style={[styles.header, { backgroundColor: colors.card, borderBottomColor: colors.border }]}>
        <View style={styles.brandWrap}>
          <View style={[styles.logoBox, { backgroundColor: colors.accent }]}>
            <Text style={styles.logoText}>R2R</Text>
          </View>
          <View style={styles.brandTextCol}>
            <Text style={[styles.brandTitle, { color: colors.ink }]} numberOfLines={1}>
              ReelToRack
            </Text>
            <Text style={[styles.brandSub, { color: colors.muted }]} numberOfLines={1}>
              {activeGym.name} · Max {activeGym.increments.dumbbellMax} {activeGym.unitSystem} DB
            </Text>
          </View>
        </View>

        <View style={styles.headerActions}>
          <Pressable
            testID="theme-toggle"
            onPress={() => setThemeOverride(isDark ? "light" : "dark")}
            style={[styles.smallBtn, { backgroundColor: colors.subtle, borderColor: colors.border }]}
          >
            <Text style={[styles.smallBtnText, { color: colors.ink }]}>
              {isDark ? "Light" : "Dark"}
            </Text>
          </Pressable>
          <Pressable
            testID="open-web-oauth"
            onPress={() => void Linking.openURL(API_BASE)}
            style={[styles.smallBtn, { backgroundColor: colors.accentSoft, borderColor: colors.border }]}
          >
            <Text style={[styles.smallBtnText, { color: colors.accent }]}>Hevy Web</Text>
          </Pressable>
        </View>
      </View>

      {/* Unified Status / Feedback Banner */}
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
              backgroundColor: banner.kind === "ok" ? colors.successBg : colors.errorBg,
              borderColor: colors.border
            }
          ]}
        >
          <Text
            style={[
              styles.bannerText,
              { color: banner.kind === "ok" ? colors.successInk : colors.errorInk }
            ]}
          >
            {banner.text}
          </Text>
        </View>
      ) : null}

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
      >
        {activeTab === "build" && (
          <View style={styles.sectionStack}>
            {/* Segmented Mode Control */}
            <View style={[styles.segmentBar, { backgroundColor: colors.subtle, borderColor: colors.border }]}>
              <Pressable
                testID="mode-video"
                onPress={() => setBuildMode("video")}
                style={[
                  styles.segmentItem,
                  buildMode === "video" && { backgroundColor: colors.card }
                ]}
              >
                <Text
                  style={[
                    styles.segmentText,
                    { color: buildMode === "video" ? colors.ink : colors.muted }
                  ]}
                >
                  From Video / Reel
                </Text>
              </Pressable>
              <Pressable
                testID="mode-plan"
                onPress={() => setBuildMode("plan")}
                style={[
                  styles.segmentItem,
                  buildMode === "plan" && { backgroundColor: colors.card }
                ]}
              >
                <Text
                  style={[
                    styles.segmentText,
                    { color: buildMode === "plan" ? colors.ink : colors.muted }
                  ]}
                >
                  Plan for My Gym
                </Text>
              </Pressable>
            </View>

            {buildMode === "video" ? (
              <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <Text style={[styles.cardHeading, { color: colors.ink }]}>
                  Turn a Workout Video Into a Hevy Routine
                </Text>
                <Text style={[styles.cardSub, { color: colors.muted }]}>
                  Matches Hevy&apos;s exercise library, creates missing custom movements, and adapts equipment for {activeGym.name}.
                </Text>

                <TextInput
                  testID="url-input"
                  style={[
                    styles.input,
                    {
                      backgroundColor: colors.bg,
                      borderColor: colors.border,
                      color: colors.ink
                    }
                  ]}
                  placeholder="Paste YouTube, Short, or Instagram Reel URL..."
                  placeholderTextColor={colors.muted}
                  value={videoUrl}
                  onChangeText={setVideoUrl}
                  autoCapitalize="none"
                  autoCorrect={false}
                />

                <Pressable
                  testID="compile-btn"
                  onPress={() =>
                    void compileVideo(
                      videoUrl.trim()
                        ? { url: videoUrl.trim() }
                        : { demoId: "demo-youtube-science-push" }
                    )
                  }
                  style={[styles.primaryBtn, { backgroundColor: colors.accent }]}
                >
                  <Text style={styles.primaryBtnText}>
                    {videoUrl.trim() ? "Build Routine from Link" : "Load Push & Arms Sample"}
                  </Text>
                </Pressable>

                <View style={styles.presetRow}>
                  <Pressable
                    testID="sample-push"
                    onPress={() => void compileVideo({ demoId: "demo-youtube-science-push" })}
                    style={[styles.chip, { backgroundColor: colors.subtle, borderColor: colors.border }]}
                  >
                    <Text style={[styles.chipText, { color: colors.ink }]}>Sample: Push &amp; Arms</Text>
                  </Pressable>
                  <Pressable
                    testID="sample-complex"
                    onPress={() => void compileVideo({ demoId: "demo-ig-reel-bear-complex" })}
                    style={[styles.chip, { backgroundColor: colors.subtle, borderColor: colors.border }]}
                  >
                    <Text style={[styles.chipText, { color: colors.ink }]}>Sample: Bear Complex</Text>
                  </Pressable>
                  <Pressable
                    testID="sample-legs"
                    onPress={() => void compileVideo({ demoId: "demo-youtube-megagym-legs" })}
                    style={[styles.chip, { backgroundColor: colors.subtle, borderColor: colors.border }]}
                  >
                    <Text style={[styles.chipText, { color: colors.ink }]}>Sample: Legs</Text>
                  </Pressable>
                </View>
              </View>
            ) : (
              <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <Text style={[styles.cardHeading, { color: colors.ink }]}>
                  Generate a Workout for {activeGym.name}
                </Text>
                <Text style={[styles.cardSub, { color: colors.muted }]}>
                  Uses only equipment available in {activeGym.name} (Max {activeGym.increments.dumbbellMax} {activeGym.unitSystem} DB, {activeGym.increments.cableStackStep}-{activeGym.unitSystem} stack steps).
                </Text>

                <Text style={[styles.fieldLabel, { color: colors.muted }]}>TRAINING SPLIT</Text>
                <View style={styles.presetRow}>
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
                    const selected = planFocus === id;
                    return (
                      <Pressable
                        key={id}
                        testID={`plan-focus-${id}`}
                        onPress={() => setPlanFocus(id)}
                        style={[
                          styles.chip,
                          {
                            backgroundColor: selected ? colors.accentSoft : colors.subtle,
                            borderColor: selected ? colors.accent : colors.border
                          }
                        ]}
                      >
                        <Text
                          style={[
                            styles.chipText,
                            { color: selected ? colors.accent : colors.ink }
                          ]}
                        >
                          {label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>

                <Text style={[styles.fieldLabel, { color: colors.muted }]}>SESSION LENGTH</Text>
                <View style={styles.presetRow}>
                  {([30, 45, 60] as const).map((mins) => {
                    const selected = planDuration === mins;
                    return (
                      <Pressable
                        key={mins}
                        testID={`plan-duration-${mins}`}
                        onPress={() => setPlanDuration(mins)}
                        style={[
                          styles.chip,
                          {
                            backgroundColor: selected ? colors.accentSoft : colors.subtle,
                            borderColor: selected ? colors.accent : colors.border
                          }
                        ]}
                      >
                        <Text
                          style={[
                            styles.chipText,
                            { color: selected ? colors.accent : colors.ink }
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
                  onPress={() => void generateGymPlan()}
                  style={[styles.primaryBtn, { backgroundColor: colors.accent }]}
                >
                  <Text style={styles.primaryBtnText}>Build {planDuration}-Min Gym Plan</Text>
                </Pressable>
              </View>
            )}

            {/* Compiled Routine Preview */}
            {routinePreview && (
              <View
                testID="routine-preview-card"
                style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}
              >
                <Text style={[styles.fieldLabel, { color: colors.muted }]}>ROUTINE NAME (EDITABLE)</Text>
                <TextInput
                  testID="routine-title-input"
                  style={[
                    styles.input,
                    {
                      backgroundColor: colors.bg,
                      borderColor: colors.border,
                      color: colors.ink
                    }
                  ]}
                  value={editableTitle}
                  onChangeText={setEditableTitle}
                  placeholder="Routine title in Hevy"
                  placeholderTextColor={colors.muted}
                />

                {routinePreview.slots.map((slot) => (
                  <View
                    key={slot.slotIndex}
                    style={[styles.exerciseRow, { borderTopColor: colors.border }]}
                  >
                    <View style={styles.exerciseHeader}>
                      <Text style={[styles.exerciseTitle, { color: colors.ink }]}>
                        {slot.slotIndex + 1}. {slot.finalDisplayName}
                      </Text>
                      <View
                        style={[
                          styles.badgePill,
                          { backgroundColor: colors.subtle, borderColor: colors.border }
                        ]}
                      >
                        <Text style={[styles.badgeText, { color: colors.muted }]}>
                          {formatResolutionLabel(slot.resolution)}
                        </Text>
                      </View>
                    </View>
                    <Text style={[styles.exerciseNote, { color: colors.muted }]}>
                      {slot.pinnedExerciseNotes}
                    </Text>
                  </View>
                ))}

                <Pressable
                  testID="sync-btn"
                  onPress={() => void syncToHevy()}
                  style={[styles.primaryBtn, { backgroundColor: colors.accent }]}
                >
                  <Text style={styles.primaryBtnText}>Sync Routine to Hevy</Text>
                </Pressable>
              </View>
            )}
          </View>
        )}

        {activeTab === "gyms" && (
          <View style={styles.sectionStack}>
            <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Text style={[styles.cardHeading, { color: colors.ink }]}>Your Gyms</Text>
              <Text style={[styles.cardSub, { color: colors.muted }]}>
                Switch between your Regular Gym, Office Gym, or Temp Hotel Gym so every routine uses weights and machines actually on the floor.
              </Text>

              <View style={styles.presetRow}>
                <Pressable
                  testID="add-office-gym"
                  onPress={() => addQuickGym("office")}
                  style={[styles.chip, { backgroundColor: colors.subtle, borderColor: colors.border }]}
                >
                  <Text style={[styles.chipText, { color: colors.ink }]}>+ Office Gym</Text>
                </Pressable>
                <Pressable
                  testID="add-hotel-gym"
                  onPress={() => addQuickGym("hotel")}
                  style={[styles.chip, { backgroundColor: colors.subtle, borderColor: colors.border }]}
                >
                  <Text style={[styles.chipText, { color: colors.ink }]}>+ Temp Hotel Gym</Text>
                </Pressable>
                <Pressable
                  testID="add-garage-gym"
                  onPress={() => addQuickGym("garage")}
                  style={[styles.chip, { backgroundColor: colors.subtle, borderColor: colors.border }]}
                >
                  <Text style={[styles.chipText, { color: colors.ink }]}>+ Home Garage</Text>
                </Pressable>
              </View>

              {gyms.map((g) => {
                const isSelected = g.id === activeGym.id;
                return (
                  <Pressable
                    key={g.id}
                    testID={`select-gym-${g.id}`}
                    onPress={() => {
                      setActiveGymId(g.id);
                      setRenameInput(g.name);
                    }}
                    style={[
                      styles.gymItem,
                      {
                        backgroundColor: isSelected ? colors.accentSoft : colors.bg,
                        borderColor: isSelected ? colors.accent : colors.border
                      }
                    ]}
                  >
                    <View style={styles.exerciseHeader}>
                      <Text style={[styles.exerciseTitle, { color: colors.ink }]}>{g.name}</Text>
                      <Text style={[styles.badgeText, { color: isSelected ? colors.accent : colors.muted }]}>
                        {isSelected ? "Active" : "Select"}
                      </Text>
                    </View>
                    <Text style={[styles.exerciseNote, { color: colors.muted }]}>
                      Max DB: {g.increments.dumbbellMax} {g.unitSystem} ({g.increments.dumbbellStep}-{g.unitSystem} step) · Cable stack: {g.increments.cableStackStep} {g.unitSystem}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Text style={[styles.cardHeading, { color: colors.ink }]}>
                Rename or Camera-Scan Equipment
              </Text>
              <Text style={[styles.cardSub, { color: colors.muted }]}>
                Give this gym a clear name (e.g., Downtown Office Gym) or snap a quick photo of the dumbbell rack and cable stack.
              </Text>

              <TextInput
                testID="gym-rename-input"
                style={[
                  styles.input,
                  { backgroundColor: colors.bg, borderColor: colors.border, color: colors.ink }
                ]}
                placeholder={activeGym.name}
                placeholderTextColor={colors.muted}
                value={renameInput}
                onChangeText={setRenameInput}
              />

              <View style={styles.presetRow}>
                <Pressable
                  testID="save-gym-rename-btn"
                  onPress={() => void renameActiveGym()}
                  style={[styles.secondaryBtn, { backgroundColor: colors.subtle, borderColor: colors.border }]}
                >
                  <Text style={[styles.secondaryBtnText, { color: colors.ink }]}>Save Gym Name</Text>
                </Pressable>
                <Pressable
                  testID="camera-scan-btn"
                  onPress={() => void runCameraPhotoScan()}
                  style={[styles.secondaryBtn, { backgroundColor: colors.accentSoft, borderColor: colors.accent }]}
                >
                  <Text style={[styles.secondaryBtnText, { color: colors.accent }]}>
                    Scan with Camera
                  </Text>
                </Pressable>
              </View>

              <Pressable
                testID="scan-hotel-demo"
                onPress={() => void runSampleHotelScan()}
                style={[styles.primaryBtn, { backgroundColor: colors.accent }]}
              >
                <Text style={styles.primaryBtnText}>Try 15s Hotel Gym Video Scan</Text>
              </Pressable>
            </View>
          </View>
        )}

        {activeTab === "activity" && (
          <View style={styles.sectionStack}>
            <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Text style={[styles.cardHeading, { color: colors.ink }]}>
                Post-Workout Progression &amp; Undo
              </Text>
              <Text style={[styles.cardSub, { color: colors.muted }]}>
                When a cable stack jumps 10 lb per pin without micro-weights, ReelToRack builds reps first (10 → 12 → 14) before advancing the pin, and saves an immutable snapshot before every update.
              </Text>

              <Pressable
                testID="sim-progression-btn"
                onPress={() => void testProgression()}
                style={[styles.primaryBtn, { backgroundColor: colors.accent }]}
              >
                <Text style={styles.primaryBtnText}>Test +1 Rep Stack Progression</Text>
              </Pressable>

              {receipt && (
                <View
                  testID="progression-receipt"
                  style={[
                    styles.gymItem,
                    { backgroundColor: colors.bg, borderColor: colors.border, marginTop: 12 }
                  ]}
                >
                  <Text style={[styles.exerciseTitle, { color: colors.ink }]}>
                    {receipt.routineTitle}
                  </Text>
                  <Text style={[styles.exerciseNote, { color: colors.muted }]}>
                    {receipt.summary}
                  </Text>
                  {receipt.snapshotId ? (
                    <Pressable
                      testID="undo-restore-btn"
                      onPress={() => void restoreSnapshot()}
                      style={[
                        styles.secondaryBtn,
                        {
                          backgroundColor: colors.subtle,
                          borderColor: colors.border,
                          marginTop: 10,
                          alignSelf: "flex-start"
                        }
                      ]}
                    >
                      <Text style={[styles.secondaryBtnText, { color: colors.ink }]}>
                        Restore Previous Snapshot
                      </Text>
                    </Pressable>
                  ) : null}
                </View>
              )}
            </View>
          </View>
        )}
      </ScrollView>

      {/* Fixed Mobile Bottom Navigation Bar */}
      <View style={[styles.tabBar, { backgroundColor: colors.card, borderTopColor: colors.border }]}>
        {(
          [
            ["build", "Build"],
            ["gyms", "Gyms"],
            ["activity", "Activity"]
          ] as const
        ).map(([id, label]) => {
          const active = activeTab === id;
          return (
            <Pressable
              key={id}
              testID={`tab-${id}`}
              onPress={() => setActiveTab(id)}
              style={styles.tabItem}
            >
              <View
                style={[
                  styles.tabIndicator,
                  { backgroundColor: active ? colors.accent : "transparent" }
                ]}
              />
              <Text
                style={[
                  styles.tabLabel,
                  { color: active ? colors.accent : colors.muted }
                ]}
              >
                {label}
              </Text>
            </Pressable>
          );
        })}
      </View>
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
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    gap: 10
  },
  brandWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    flex: 1,
    minWidth: 0
  },
  brandTextCol: {
    flex: 1,
    minWidth: 0
  },
  logoBox: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center"
  },
  logoText: {
    color: "#FFFFFF",
    fontWeight: "800",
    fontSize: 13,
    letterSpacing: 0.4
  },
  brandTitle: {
    fontSize: 17,
    fontWeight: "700"
  },
  brandSub: {
    fontSize: 12,
    marginTop: 1
  },
  headerActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8
  },
  smallBtn: {
    minHeight: 36,
    paddingHorizontal: 12,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center"
  },
  smallBtnText: {
    fontSize: 12,
    fontWeight: "600"
  },
  banner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginHorizontal: 16,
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
  scrollContent: {
    padding: 16,
    paddingBottom: 32
  },
  sectionStack: {
    gap: 14
  },
  segmentBar: {
    flexDirection: "row",
    padding: 4,
    borderRadius: 10,
    borderWidth: 1,
    gap: 4
  },
  segmentItem: {
    flex: 1,
    minHeight: 40,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center"
  },
  segmentText: {
    fontSize: 13,
    fontWeight: "600"
  },
  card: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 16,
    gap: 10
  },
  cardHeading: {
    fontSize: 17,
    fontWeight: "700"
  },
  cardSub: {
    fontSize: 13,
    lineHeight: 19
  },
  fieldLabel: {
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 0.6,
    marginTop: 4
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
    minHeight: 46,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 16,
    marginTop: 2
  },
  primaryBtnText: {
    color: "#FFFFFF",
    fontSize: 15,
    fontWeight: "700"
  },
  secondaryBtn: {
    minHeight: 42,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 14
  },
  secondaryBtnText: {
    fontSize: 13,
    fontWeight: "600"
  },
  presetRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8
  },
  chip: {
    minHeight: 38,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 9,
    borderWidth: 1,
    justifyContent: "center"
  },
  chipText: {
    fontSize: 13,
    fontWeight: "600"
  },
  exerciseRow: {
    paddingTop: 10,
    borderTopWidth: 1,
    gap: 4
  },
  exerciseHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8
  },
  exerciseTitle: {
    fontSize: 14,
    fontWeight: "700",
    flex: 1
  },
  badgePill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1
  },
  badgeText: {
    fontSize: 11,
    fontWeight: "600"
  },
  exerciseNote: {
    fontSize: 12,
    lineHeight: 17
  },
  gymItem: {
    padding: 12,
    borderRadius: 10,
    borderWidth: 1,
    gap: 4
  },
  tabBar: {
    flexDirection: "row",
    borderTopWidth: 1,
    paddingBottom: 6
  },
  tabItem: {
    flex: 1,
    minHeight: 50,
    alignItems: "center",
    justifyContent: "center",
    gap: 4
  },
  tabIndicator: {
    width: 28,
    height: 3,
    borderRadius: 2
  },
  tabLabel: {
    fontSize: 13,
    fontWeight: "700"
  }
});
