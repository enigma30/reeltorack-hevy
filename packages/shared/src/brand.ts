export const BRAND = {
  name: "ReelToRack",
  slug: "reeltorack-hevy",
  tagline: "Turn any YouTube workout or saved Reel into a gym-adapted Hevy Routine.",
  hevyDefaultFolderTitle: "ReelToRack",
  firestorePrefix: "rtr_" as const,
  localStorageKey: "reeltorack_hevy_state_v1" as const,
  cloudRunService: "reeltorack-hevy" as const,
  hevyDeepLinkUri: "hevy://" as const
} as const;

export const ISOLATED_COLLECTIONS = {
  hevyTokens: "rtr_hevy_tokens",
  users: "rtr_users",
  gyms: "rtr_gyms",
  routines: "rtr_routines",
  snapshots: "rtr_snapshots",
  webhooks: "rtr_webhooks",
  videoCache: "rtr_video_cache",
  usage: "rtr_usage"
} as const;

export type IsolatedCollectionName =
  (typeof ISOLATED_COLLECTIONS)[keyof typeof ISOLATED_COLLECTIONS];

/**
 * Runtime guardrail ensuring all Firestore persistence stays strictly inside the rtr_* namespace.
 */
export function assertIsolatedCollection(name: string): IsolatedCollectionName {
  if (!name.startsWith(BRAND.firestorePrefix)) {
    throw new Error(
      `Namespace violation: Firestore collection "${name}" must start with "${BRAND.firestorePrefix}".`
    );
  }
  const allowed = Object.values(ISOLATED_COLLECTIONS) as string[];
  if (!allowed.includes(name)) {
    throw new Error(`Unknown rtr_ collection "${name}". Register it in ISOLATED_COLLECTIONS.`);
  }
  return name as IsolatedCollectionName;
}
