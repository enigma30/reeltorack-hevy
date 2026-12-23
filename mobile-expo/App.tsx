import React, { useState } from "react";
import {
  Linking,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View
} from "react-native";

const API_BASE =
  process.env.EXPO_PUBLIC_API_BASE_URL ?? "http://localhost:3000";

const GYM_OPTIONS = [
  { id: "commercial-full", label: "Commercial Gym" },
  { id: "commercial-no-ez-10stack", label: "No EZ-Bar · 10-lb Stack" },
  { id: "garage-rack", label: "Garage Rack" },
  { id: "hotel-50lb-10stack", label: "Hotel <=50 lb DBs" }
];

/**
 * Cross-Platform iOS & Android Native Companion (Expo / React Native TypeScript).
 * Connects directly to the shared ReelToRack Cloud Run API & opens the native Hevy app via hevy://.
 */
export default function ReelToRackMobileApp() {
  const [videoUrl, setVideoUrl] = useState("");
  const [gymId, setGymId] = useState("hotel-50lb-10stack");
  const [statusText, setStatusText] = useState<string | null>(null);
  const [routinePreview, setRoutinePreview] = useState<{
    title: string;
    slots: Array<{
      slotIndex: number;
      finalDisplayName: string;
      resolution: string;
      pinnedExerciseNotes: string;
    }>;
    rawExtract: unknown;
    rawGym: unknown;
  } | null>(null);

  const compileFromBackend = async (payload: Record<string, unknown>) => {
    setStatusText("Gemini 4 Hydrogen compiling workout for your gym...");
    try {
      const res = await fetch(`${API_BASE}/api/video/extract`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok || !data.plan) {
        setStatusText(data.error ?? "Could not compile video.");
        return;
      }
      setRoutinePreview({
        title: data.plan.hevyPostRoutinePayload.routine.title,
        slots: data.plan.slots,
        rawExtract: data.extract,
        rawGym: payload.gymProfile
      });
      setStatusText(null);
    } catch (err) {
      setStatusText(err instanceof Error ? err.message : "Network error.");
    }
  };

  const syncAndOpenHevy = async () => {
    if (!routinePreview) return;
    setStatusText("Syncing routine & custom exercises to Hevy...");
    try {
      const res = await fetch(`${API_BASE}/api/hevy/routines/sync`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          extract: routinePreview.rawExtract,
          gymProfile: routinePreview.rawGym
        })
      });
      const data = await res.json();
      setStatusText(data.message ?? "Synced to Hevy!");
      const canOpen = await Linking.canOpenURL("hevy://");
      if (canOpen) {
        await Linking.openURL("hevy://");
      }
    } catch {
      setStatusText("Failed to sync to Hevy.");
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.container}>
        <Text style={styles.badge}>REELTORACK FOR HEVY · iOS &amp; ANDROID</Text>
        <Text style={styles.title}>Video &amp; Reel → Hevy Routine</Text>
        <Text style={styles.subtitle}>
          Paste a YouTube / Short / Reel link, adapt to your active gym, and open straight in Hevy.
        </Text>

        <View style={styles.chipRow}>
          {GYM_OPTIONS.map((g) => (
            <TouchableOpacity
              key={g.id}
              style={[styles.chip, gymId === g.id && styles.chipActive]}
              onPress={() => setGymId(g.id)}
            >
              <Text style={[styles.chipText, gymId === g.id && styles.chipTextActive]}>
                {g.label}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        <TextInput
          style={styles.input}
          placeholder="Paste YouTube, Short, or Reel link..."
          placeholderTextColor="#64748b"
          value={videoUrl}
          onChangeText={setVideoUrl}
          autoCapitalize="none"
        />

        <TouchableOpacity
          style={styles.primaryBtn}
          onPress={() =>
            void compileFromBackend(
              videoUrl.trim()
                ? { url: videoUrl.trim() }
                : { demoScenarioId: "demo-youtube-science-push" }
            )
          }
        >
          <Text style={styles.primaryBtnText}>
            {videoUrl.trim() ? "Compile Video →" : "Try Instant Science Push Demo →"}
          </Text>
        </TouchableOpacity>

        {statusText && <Text style={styles.status}>{statusText}</Text>}

        {routinePreview && (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>{routinePreview.title}</Text>
            {routinePreview.slots.map((s) => (
              <View key={s.slotIndex} style={styles.slotRow}>
                <Text style={styles.slotName}>
                  {s.slotIndex + 1}. {s.finalDisplayName} [{s.resolution}]
                </Text>
                <Text style={styles.slotNote}>{s.pinnedExerciseNotes}</Text>
              </View>
            ))}
            <TouchableOpacity style={styles.primaryBtn} onPress={() => void syncAndOpenHevy()}>
              <Text style={styles.primaryBtnText}>Sync &amp; Open Hevy App →</Text>
            </TouchableOpacity>
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: "#090b10" },
  container: { padding: 20 },
  badge: { color: "#c8ff3d", fontSize: 11, fontWeight: "700", letterSpacing: 1 },
  title: { color: "#f1f5f9", fontSize: 24, fontWeight: "800", marginTop: 4 },
  subtitle: { color: "#94a3b8", fontSize: 14, marginTop: 6, marginBottom: 16 },
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 14 },
  chip: {
    paddingVertical: 7,
    paddingHorizontal: 11,
    borderRadius: 8,
    backgroundColor: "#111622",
    borderWidth: 1,
    borderColor: "#2e3b56"
  },
  chipActive: { borderColor: "#c8ff3d" },
  chipText: { color: "#94a3b8", fontSize: 12, fontWeight: "600" },
  chipTextActive: { color: "#c8ff3d" },
  input: {
    backgroundColor: "#0c1019",
    borderColor: "#2e3b56",
    borderWidth: 1,
    borderRadius: 10,
    color: "#f1f5f9",
    padding: 13,
    fontSize: 14,
    marginBottom: 12
  },
  primaryBtn: {
    backgroundColor: "#c8ff3d",
    borderRadius: 10,
    paddingVertical: 13,
    alignItems: "center",
    marginTop: 4
  },
  primaryBtnText: { color: "#090b10", fontWeight: "800", fontSize: 15 },
  status: { color: "#38bdf8", marginTop: 14, fontSize: 13 },
  card: {
    backgroundColor: "#111622",
    borderRadius: 14,
    borderColor: "#20293c",
    borderWidth: 1,
    padding: 16,
    marginTop: 18
  },
  cardTitle: { color: "#f1f5f9", fontSize: 18, fontWeight: "800", marginBottom: 10 },
  slotRow: { marginBottom: 12, paddingBottom: 10, borderBottomColor: "#20293c", borderBottomWidth: 1 },
  slotName: { color: "#e2e8f0", fontWeight: "700", fontSize: 14 },
  slotNote: { color: "#94a3b8", fontSize: 12, marginTop: 3 }
});
