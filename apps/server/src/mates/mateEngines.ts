import { DEFAULT_MODEL_BY_PROVIDER, type ProviderKind } from "@synara/contracts";

export const STRONG_MATE_PROVIDERS: readonly ProviderKind[] = ["codex", "claudeAgent"];

/** Without the fallback tail a machine with neither Codex nor Claude could not set up SynMate; unknown status counts only for strong providers. */
export function rankMateProviders(input: {
  readonly isEnabled: (provider: ProviderKind) => boolean;
  readonly statuses: ReadonlyArray<{
    readonly provider: string;
    readonly available: boolean;
    readonly authStatus?: "authenticated" | "unauthenticated" | "unknown" | undefined;
  }>;
}): ProviderKind[] {
  // One provider can have several instances (a disabled default plus an enabled custom one).
  // Rank on its best instance, not whichever status happens to come first.
  const status = (provider: ProviderKind) => {
    const entries = input.statuses.filter((entry) => entry.provider === provider);
    return (
      entries.find((entry) => entry.available && entry.authStatus === "authenticated") ??
      entries.find((entry) => entry.available && entry.authStatus !== "unauthenticated") ??
      entries.find((entry) => entry.available) ??
      entries[0]
    );
  };
  // A signed-out provider fails the first message so it never ranks; fallbacks must be known healthy.
  const runnable = (provider: ProviderKind) => {
    const health = status(provider);
    if (!input.isEnabled(provider) || health === undefined) return false;
    return health.available && health.authStatus !== "unauthenticated";
  };
  const verifiedFirst = (providers: readonly ProviderKind[]) =>
    providers.toSorted((left, right) => {
      const auth = (provider: ProviderKind) => status(provider)?.authStatus === "authenticated";
      return Number(auth(right)) - Number(auth(left));
    });
  const strong = STRONG_MATE_PROVIDERS.filter((provider) => {
    const health = status(provider);
    return (
      input.isEnabled(provider) &&
      (health === undefined || (health.available && health.authStatus !== "unauthenticated"))
    );
  });
  const fallbacks = (Object.keys(DEFAULT_MODEL_BY_PROVIDER) as ProviderKind[]).filter(
    (provider) => !STRONG_MATE_PROVIDERS.includes(provider) && runnable(provider),
  );
  return [...verifiedFirst(strong), ...verifiedFirst(fallbacks)];
}
