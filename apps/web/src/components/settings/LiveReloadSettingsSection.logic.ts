// FILE: LiveReloadSettingsSection.logic.ts
// Purpose: Pure presentation and validation helpers for LiveReloadSettingsSection:
//          overall + Tier 1/2a/2b status badges, loopback URL validation, log counts,
//          and prompt override summaries.
// Layer: Settings UI logic
// Exports: overallStatusPresentation, webTierPresentation, promptTierPresentation,
//          serverTierPresentation, validateLoopbackUrlDraft, formatByteSize,
//          HIBERNATION_OPTIONS, WATCH_MODE_OPTIONS

import type {
  DesktopLiveReloadMode,
  DesktopLiveReloadServerTierStatus,
  DesktopLiveReloadState,
  DesktopLiveReloadWatchMode,
  DesktopLiveReloadWebMode,
  DesktopLiveReloadWebTierStatus,
} from "@synara/contracts";

export interface StatusBadgePresentation {
  readonly label: string;
  readonly dotClassName: string;
  readonly badgeClassName: string;
  readonly pulse?: boolean;
}

export const WEB_MODE_OPTIONS: ReadonlyArray<{
  readonly value: DesktopLiveReloadWebMode;
  readonly label: string;
  readonly description: string;
}> = [
  {
    value: "static-hot-swap",
    label: "Static Hot-Swap",
    description: "Zero idle CPU. Build with bun run hot-swap:web and reload in one click.",
  },
  {
    value: "vite-hmr",
    label: "Vite HMR (Legacy)",
    description: "Always-on Vite dev server and server tsdown watch.",
  },
];

export const WATCH_MODE_OPTIONS: ReadonlyArray<{
  readonly value: DesktopLiveReloadWatchMode;
  readonly label: string;
  readonly description: string;
}> = [
  {
    value: "web-and-server",
    label: "Web + Server",
    description: "Run Vite HMR and server tsdown watch together.",
  },
  {
    value: "web-only",
    label: "Web only",
    description: "Run Vite HMR and prompt overrides only (lower CPU/battery).",
  },
];

export const HIBERNATION_OPTIONS: ReadonlyArray<{
  readonly value: string;
  readonly minutes: number;
  readonly label: string;
}> = [
  { value: "0", minutes: 0, label: "Off" },
  { value: "15", minutes: 15, label: "15 min idle" },
  { value: "30", minutes: 30, label: "30 min idle" },
  { value: "60", minutes: 60, label: "60 min idle" },
];

export function overallStatusPresentation(
  mode: DesktopLiveReloadMode | undefined,
  hibernated = false,
): StatusBadgePresentation {
  if (hibernated) {
    return {
      label: "Hibernated",
      dotClassName: "bg-sky-500",
      badgeClassName: "border-sky-500/30 bg-sky-500/10 text-sky-600 dark:text-sky-400",
    };
  }
  switch (mode) {
    case "active":
      return {
        label: "Active",
        dotClassName: "bg-emerald-500",
        badgeClassName:
          "border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
      };
    case "starting":
      return {
        label: "Starting",
        dotClassName: "bg-amber-500",
        badgeClassName: "border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400",
        pulse: true,
      };
    case "fallback":
      return {
        label: "Fallback",
        dotClassName: "bg-amber-500",
        badgeClassName: "border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400",
      };
    case "off":
    default:
      return {
        label: "Off",
        dotClassName: "bg-muted-foreground/50",
        badgeClassName: "border-border bg-muted/50 text-muted-foreground",
      };
  }
}

export function webTierPresentation(
  status: DesktopLiveReloadWebTierStatus | undefined,
  options?: {
    readonly mode?: DesktopLiveReloadWebMode;
    readonly pendingReload?: boolean;
  },
): StatusBadgePresentation {
  if (options?.mode === "static-hot-swap" && options.pendingReload) {
    return {
      label: "Reload ready",
      dotClassName: "bg-amber-500",
      badgeClassName: "text-amber-600 dark:text-amber-400",
      pulse: true,
    };
  }
  switch (status) {
    case "active":
      return {
        label: options?.mode === "static-hot-swap" ? "Hot-Swap" : "Live HMR",
        dotClassName: "bg-emerald-500",
        badgeClassName: "text-emerald-600 dark:text-emerald-400",
      };
    case "starting":
      return {
        label: "Starting",
        dotClassName: "bg-amber-500",
        badgeClassName: "text-amber-600 dark:text-amber-400",
        pulse: true,
      };
    case "fallback":
      return {
        label: "Bundled UI",
        dotClassName: "bg-amber-500",
        badgeClassName: "text-amber-600 dark:text-amber-400",
      };
    case "hibernated":
      return {
        label: "Paused",
        dotClassName: "bg-sky-500",
        badgeClassName: "text-sky-600 dark:text-sky-400",
      };
    case "error":
      return {
        label: "Error",
        dotClassName: "bg-destructive",
        badgeClassName: "text-destructive",
      };
    case "off":
    default:
      return {
        label: "Off",
        dotClassName: "bg-muted-foreground/45",
        badgeClassName: "text-muted-foreground",
      };
  }
}

export function serverTierPresentation(
  status: DesktopLiveReloadServerTierStatus | undefined,
): StatusBadgePresentation {
  switch (status) {
    case "ready":
      return {
        label: "Ready",
        dotClassName: "bg-emerald-500",
        badgeClassName: "text-emerald-600 dark:text-emerald-400",
      };
    case "pending-reload":
      return {
        label: "Reload ready",
        dotClassName: "bg-amber-500",
        badgeClassName: "text-amber-600 dark:text-amber-400",
        pulse: true,
      };
    case "building":
      return {
        label: "Building",
        dotClassName: "bg-amber-500",
        badgeClassName: "text-amber-600 dark:text-amber-400",
        pulse: true,
      };
    case "watching":
      return {
        label: "Watching",
        dotClassName: "bg-emerald-500",
        badgeClassName: "text-emerald-600 dark:text-emerald-400",
      };
    case "fallback":
      return {
        label: "Bundled",
        dotClassName: "bg-amber-500",
        badgeClassName: "text-amber-600 dark:text-amber-400",
      };
    case "hibernated":
      return {
        label: "Paused",
        dotClassName: "bg-sky-500",
        badgeClassName: "text-sky-600 dark:text-sky-400",
      };
    case "error":
      return {
        label: "Build error",
        dotClassName: "bg-destructive",
        badgeClassName: "text-destructive",
      };
    case "off":
    default:
      return {
        label: "Off",
        dotClassName: "bg-muted-foreground/45",
        badgeClassName: "text-muted-foreground",
      };
  }
}

export function resolveWebMode(state: DesktopLiveReloadState | null): DesktopLiveReloadWebMode {
  const explicit = state?.webMode ?? state?.tiers?.web?.mode;
  if (explicit === "static-hot-swap" || explicit === "vite-hmr") {
    return explicit;
  }
  if (state?.viteManaged) {
    return "vite-hmr";
  }
  return "static-hot-swap";
}

export function resolveWebTierStatus(
  state: DesktopLiveReloadState | null,
): DesktopLiveReloadWebTierStatus {
  const explicit = state?.tiers?.web?.status;
  if (explicit) return explicit;
  if (!state?.enabled) return "off";
  if (state.hibernated) return "hibernated";
  return state.mode ?? "off";
}

export function resolveWebTierUrl(state: DesktopLiveReloadState | null): string | null {
  const explicit = state?.tiers?.web?.url;
  if (explicit !== undefined) return explicit;
  if (!state?.enabled || state.mode === "fallback") return null;
  return state.webDevUrl || null;
}

export function resolveServerTierStatus(
  state: DesktopLiveReloadState | null,
): DesktopLiveReloadServerTierStatus {
  const explicit = state?.tiers?.server?.status;
  if (explicit) return explicit;
  if (!state?.enabled || state.watchMode === "web-only") return "off";
  if (state.hibernated) return "hibernated";
  if (state.mode === "fallback") return "fallback";
  if (state.serverWatcherManaged) return "watching";
  return state.serverEntry ? "ready" : "off";
}

export function promptTierPresentation(
  state: DesktopLiveReloadState | null,
): StatusBadgePresentation & { readonly activeCount: number; readonly totalCount: number } {
  const rawOverrides = state?.tiers?.prompts?.activeOverrides;
  const overrides = Array.isArray(rawOverrides) ? rawOverrides : [];
  const activeCount = overrides.filter((item) => item.exists).length;
  const totalCount = overrides.length;
  if (state?.tiers?.prompts?.status !== "active") {
    return {
      label: "Off",
      dotClassName: "bg-muted-foreground/45",
      badgeClassName: "text-muted-foreground",
      activeCount: 0,
      totalCount,
    };
  }
  return {
    label: activeCount > 0 ? `${activeCount} active` : "Watching",
    dotClassName: "bg-emerald-500",
    badgeClassName: "text-emerald-600 dark:text-emerald-400",
    activeCount,
    totalCount,
  };
}

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

export function validateLoopbackUrlDraft(
  raw: string,
):
  | { readonly ok: true; readonly origin: string }
  | { readonly ok: false; readonly reason: string } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, reason: "Enter a loopback URL such as http://localhost:5733." };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, reason: "Invalid URL format." };
  }
  if (
    parsed.protocol !== "http:" ||
    parsed.username !== "" ||
    parsed.password !== "" ||
    parsed.pathname !== "/" ||
    parsed.search !== "" ||
    parsed.hash !== "" ||
    !LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase())
  ) {
    return {
      ok: false,
      reason: "Must be a loopback HTTP origin (http://localhost:*, 127.0.0.1, or [::1]).",
    };
  }
  return { ok: true, origin: parsed.origin };
}

export function formatByteSize(bytes: number | null | undefined): string {
  if (typeof bytes !== "number" || !Number.isFinite(bytes) || bytes < 0) return "—";
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}
