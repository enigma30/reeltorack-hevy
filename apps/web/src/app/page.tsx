import { SAMPLE_WORKOUT_SCENARIOS } from "@reeltorack/gemini-video";
import { GYM_PRESETS } from "@reeltorack/shared";
import { compileWorkoutToHevyPlan } from "@reeltorack/compiler";
import { ReelToRackStudio } from "@/components/ReelToRackStudio";

export default function HomePage() {
  const defaultScenario = SAMPLE_WORKOUT_SCENARIOS[0]!;
  const defaultGym =
    GYM_PRESETS.find((g) => g.id === defaultScenario.recommendedGymPresetId) ?? GYM_PRESETS[0]!;
  const initialPlan = compileWorkoutToHevyPlan(defaultScenario.extract, defaultGym);

  return (
    <ReelToRackStudio
      demoScenarios={SAMPLE_WORKOUT_SCENARIOS.map((s) => ({
        id: s.id,
        badge: s.badge,
        title: s.title,
        subtitle: s.subtitle,
        recommendedGymPresetId: s.recommendedGymPresetId
      }))}
      initialScenarioId={defaultScenario.id}
      initialGym={defaultGym}
      initialAgenticSteps={[...defaultScenario.agenticStepsPreview]}
      initialExtract={defaultScenario.extract}
      initialPlan={initialPlan}
    />
  );
}
