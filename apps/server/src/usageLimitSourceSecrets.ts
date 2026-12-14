import type {
  ServerSettings,
  ServerSettingsPatch,
  UsageLimitSourceConfig,
} from "@synara/contracts";

const textDecoder = new TextDecoder();

export function usageLimitSourceSecretName(id: string): string {
  return `usage-limit-source-${Buffer.from(id, "utf8").toString("base64url")}`;
}

export function preserveRedactedUsageLimitSourcePatch(
  current: ServerSettings,
  patch: ServerSettingsPatch,
): ServerSettingsPatch {
  const sources = patch.usageLimitSources;
  if (sources === undefined) return patch;

  let restored = false;
  const next: Record<string, UsageLimitSourceConfig | null> = {};
  for (const [id, value] of Object.entries(sources)) {
    if (value !== null && value.managementKeyRedacted === true) {
      const saved = current.usageLimitSources[id]?.managementKey ?? "";
      if (saved.length > 0) {
        const { managementKeyRedacted: _redacted, ...rest } = value;
        next[id] = { ...rest, managementKey: saved };
        restored = true;
        continue;
      }
    }
    next[id] = value;
  }
  return restored ? { ...patch, usageLimitSources: next } : patch;
}

export interface UsageLimitSourceSecretPlan {
  readonly sources: ServerSettings["usageLimitSources"];
  readonly writes: ReadonlyArray<{ readonly name: string; readonly value: string }>;
  readonly liveSecretNames: ReadonlyArray<string>;
  readonly obsoleteSecretNames: ReadonlyArray<string>;
}

export function planUsageLimitSourceSecrets(
  current: ServerSettings["usageLimitSources"],
  next: ServerSettings["usageLimitSources"],
): UsageLimitSourceSecretPlan {
  const sources: Record<string, UsageLimitSourceConfig> = {};
  const writes: Array<{ name: string; value: string }> = [];
  const live = new Set<string>();
  const obsolete = new Set<string>();

  for (const [id, config] of Object.entries(next)) {
    const name = usageLimitSourceSecretName(id);
    const key = config.managementKey;
    if (key.length > 0 && config.managementKeyRedacted !== true) {
      writes.push({ name, value: key });
      live.add(name);
      sources[id] = redactedConfig(config);
      continue;
    }
    if (config.managementKeyRedacted === true) {
      live.add(name);
      sources[id] = redactedConfig(config);
      continue;
    }
    obsolete.add(name);
    sources[id] = clearedConfig(config);
  }

  for (const id of Object.keys(current)) {
    if (next[id] === undefined) obsolete.add(usageLimitSourceSecretName(id));
  }
  for (const name of live) obsolete.delete(name);

  return {
    sources: sources as ServerSettings["usageLimitSources"],
    writes,
    liveSecretNames: [...live],
    obsoleteSecretNames: [...obsolete],
  };
}

export function redactUsageLimitSources(
  sources: ServerSettings["usageLimitSources"],
): ServerSettings["usageLimitSources"] {
  const next: Record<string, UsageLimitSourceConfig> = {};
  for (const [id, config] of Object.entries(sources)) {
    next[id] =
      config.managementKey.length > 0 || config.managementKeyRedacted === true
        ? redactedConfig(config)
        : clearedConfig(config);
  }
  return next as ServerSettings["usageLimitSources"];
}

export function usageLimitSourcesHavePlaintextKey(
  sources: ServerSettings["usageLimitSources"],
): boolean {
  return Object.values(sources).some(
    (config) => config.managementKey.length > 0 && config.managementKeyRedacted !== true,
  );
}

export function materializeUsageLimitSourceConfig(
  config: UsageLimitSourceConfig,
  secret: Uint8Array | null,
): UsageLimitSourceConfig {
  if (config.managementKeyRedacted !== true) return clearedFlag(config);
  return { ...clearedFlag(config), managementKey: secret ? textDecoder.decode(secret) : "" };
}

function redactedConfig(config: UsageLimitSourceConfig): UsageLimitSourceConfig {
  return { ...clearedFlag(config), managementKey: "", managementKeyRedacted: true };
}

function clearedConfig(config: UsageLimitSourceConfig): UsageLimitSourceConfig {
  return { ...clearedFlag(config), managementKey: "" };
}

function clearedFlag(config: UsageLimitSourceConfig): UsageLimitSourceConfig {
  const { managementKeyRedacted: _redacted, ...rest } = config;
  return rest;
}
