import { GymProfile } from "./workout-ir.js";

export const GYM_PRESETS: readonly GymProfile[] = [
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
    scanNotes: ["Full barbell, cable crossover, plate-loaded squat, and 5-120 lb dumbbells."]
  },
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
    scanNotes: [
      "Missing EZ zig-zag curl bar and Pendulum/Hack squat.",
      "Cable stacks jump in strict 10-lb increments with no 5-lb add-on weight."
    ]
  },
  {
    id: "garage-rack",
    name: "Home Garage Rack (Barbell + Dumbbells)",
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
    scanNotes: ["Power rack with pull-up bar, Olympic barbell, adjustable bench, and 5-75 lb dumbbells. No cables or machines."]
  },
  {
    id: "hotel-50lb-10stack",
    name: "Hotel Fitness Center (DBs <= 50 lb + 10-lb Cable)",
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
    scanNotes: [
      "Dumbbells capped at 50 lb (5-lb steps), dual functional cable trainer (10-lb pin jumps, no micro-weights), adjustable bench."
    ]
  }
] as const;

export function getGymPresetById(id: string): GymProfile {
  const found = GYM_PRESETS.find((g) => g.id === id);
  return found ?? GYM_PRESETS[0]!;
}
