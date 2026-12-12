import type {
  ProviderKind,
  UsageLimitSourceAccountSnapshot,
  UsageLimitSourceConfig,
  UsageLimitSourceKind,
  UsageLimitSourceSnapshot,
  UsageLimitSourceWindow,
} from "@synara/contracts";

import { fetchJson, type FetchJsonResult } from "../providerUsage/http";

const CODEX_USAGE_URL = "https://chatgpt.com/backend-api/wham/usage";
const CLAUDE_USAGE_URL = "https://api.anthropic.com/api/oauth/usage";
const GROK_USAGE_URL = "https://cli-chat-proxy.grok.com/v1/billing?format=credits";
const MAX_ACCOUNTS = 64;
const MAX_WINDOWS = 8;

export interface UsageJsonFetch {
  (input: {
    readonly service: string;
    readonly url: string;
    readonly allowedOrigins: ReadonlyArray<string>;
    readonly method?: "GET" | "POST";
    readonly headers?: Record<string, string>;
    readonly body?: unknown;
    readonly allowLoopbackHttp?: boolean;
    readonly timeoutMs?: number;
  }): Promise<FetchJsonResult>;
}

interface ReadableSource {
  readonly id: string;
  readonly kind: UsageLimitSourceKind;
  readonly label?: string | undefined;
  readonly url: string;
  readonly enabled: boolean;
  readonly managementKey: string;
}

const DRIVERS = new Map<string, ProviderKind>([
  ["codex", "codex"],
  ["claude", "claudeAgent"],
  ["xai", "grok"],
]);

export async function readUsageLimitSource(
  source: ReadableSource,
  fetchImpl: UsageJsonFetch = fetchJson,
): Promise<UsageLimitSourceSnapshot> {
  const checkedAt = new Date().toISOString();
  const base = {
    id: source.id,
    kind: source.kind,
    label: sourceLabel(source),
    url: source.url,
    enabled: source.enabled,
    checkedAt,
    accounts: [] as UsageLimitSourceAccountSnapshot[],
  } satisfies UsageLimitSourceSnapshot;

  if (!source.enabled) return base;

  const target = parseHttpUrl(source.url);
  if (target === null) {
    return { ...base, error: "The source URL must be http or https, with no password in it." };
  }

  try {
    if (source.kind === "http") return { ...base, ...(await readHttpQuota(source, target, fetchImpl)) };
    if (source.managementKey.length === 0) {
      return { ...base, error: "No management key is saved for this hub." };
    }
    return { ...base, ...(await readCliproxyHub(source, target, fetchImpl)) };
  } catch (error) {
    return { ...base, error: publicFetchError(error, source.kind === "http" ? "endpoint" : "hub") };
  }
}

export function cliproxyManagementUrl(hubUrl: string, path: string): string {
  const base = new URL(hubUrl);
  base.username = "";
  base.password = "";
  base.search = "";
  base.hash = "";
  base.pathname = base.pathname.replace(/(\/management\.html)?\/?$/i, "/");
  return new URL(`v0/management/${path}`, base).toString();
}

function sourceLabel(source: Pick<ReadableSource, "id" | "label" | "url">): string {
  const label = source.label?.trim();
  if (label) return label.slice(0, 256);
  try {
    const host = new URL(source.url).host;
    if (host) return host.slice(0, 256);
  } catch {
    return source.id.slice(0, 256);
  }
  return source.id.slice(0, 256);
}

function parseHttpUrl(value: string): URL | null {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if ((url.protocol !== "http:" && url.protocol !== "https:") || url.username || url.password) {
    return null;
  }
  return url;
}

async function readHttpQuota(
  source: ReadableSource,
  target: URL,
  fetchImpl: UsageJsonFetch,
): Promise<Pick<UsageLimitSourceSnapshot, "accounts" | "error">> {
  const response = await fetchImpl({
    service: "usage-limit-source",
    url: target.toString(),
    ...fetchPolicy(target),
    method: "GET",
    ...(source.managementKey.length > 0
      ? { headers: { Authorization: `Bearer ${source.managementKey}` } }
      : {}),
  });
  if (!response.ok) return { accounts: [], error: httpStatusError("endpoint", response.status) };
  const accounts = httpAccounts(response.json);
  if (accounts === null) {
    return { accounts: [], error: "The quota endpoint returned an unexpected response." };
  }
  return { accounts };
}

async function readCliproxyHub(
  source: ReadableSource,
  target: URL,
  fetchImpl: UsageJsonFetch,
): Promise<Pick<UsageLimitSourceSnapshot, "accounts" | "unreadProviders" | "error">> {
  const policy = fetchPolicy(target);
  const listed = await fetchImpl({
    service: "usage-limit-source",
    url: cliproxyManagementUrl(target.toString(), "auth-files"),
    ...policy,
    method: "GET",
    headers: { Authorization: `Bearer ${source.managementKey}` },
  });
  if (!listed.ok) return { accounts: [], error: httpStatusError("hub", listed.status) };
  const files = authFiles(listed.json);
  if (files === null) return { accounts: [], error: "The hub returned an unexpected account list." };

  const unread = new Set<string>();
  const readable: AuthFile[] = [];
  for (const file of files) {
    if (file.disabled) continue;
    if (!DRIVERS.has(file.provider)) {
      if (file.provider) unread.add(file.provider);
      continue;
    }
    readable.push(file);
  }

  const accounts: UsageLimitSourceAccountSnapshot[] = [];
  for (const [index, file] of readable.slice(0, MAX_ACCOUNTS).entries()) {
    accounts.push(await readHubAccount(source, target, file, index, policy, fetchImpl));
  }
  const unreadProviders = [...unread].toSorted().slice(0, 16);
  return {
    accounts,
    ...(unreadProviders.length > 0 ? { unreadProviders } : {}),
  };
}

async function readHubAccount(
  source: ReadableSource,
  target: URL,
  file: AuthFile,
  index: number,
  policy: ReturnType<typeof fetchPolicy>,
  fetchImpl: UsageJsonFetch,
): Promise<UsageLimitSourceAccountSnapshot> {
  const driver = DRIVERS.get(file.provider) ?? "codex";
  const id = safeAccountId(file.id, index);
  const label = accountLabel(driver, file.email, file.id);
  const filePlan = safePlan(file.plan);
  const failed = (detail: string) =>
    accountSnapshot({ id, driver, label, windows: [], plan: filePlan, detail });

  const call = hubCall(driver, file);
  const response = await fetchImpl({
    service: "usage-limit-source",
    url: cliproxyManagementUrl(target.toString(), "api-call"),
    ...policy,
    method: "POST",
    headers: { Authorization: `Bearer ${source.managementKey}` },
    body: {
      auth_index: file.authIndex,
      method: "GET",
      url: call.url,
      header: call.header,
    },
  });
  if (!response.ok) return failed(httpStatusError("hub", response.status));
  const api = apiResponse(response.json);
  if (api === null) return failed("The hub returned an unexpected usage response.");
  if (api.status < 200 || api.status >= 300) {
    return failed(`The provider refused the hub request (HTTP ${api.status}).`);
  }
  const windows =
    driver === "codex"
      ? codexWindows(api.body)
      : driver === "claudeAgent"
        ? claudeWindows(api.body)
        : grokWindows(api.body);
  if (windows === null) return failed("The hub returned an unexpected usage response.");
  const plan = driver === "codex" ? safePlan(codexPlan(api.body) ?? file.plan) : filePlan;
  return accountSnapshot({ id, driver, label, windows, plan });
}

function accountSnapshot(input: {
  readonly id: string;
  readonly driver: ProviderKind;
  readonly label: string;
  readonly windows: ReadonlyArray<UsageLimitSourceWindow>;
  readonly plan?: string | undefined;
  readonly detail?: string | undefined;
}): UsageLimitSourceAccountSnapshot {
  const snapshot: {
    id: string;
    driver: ProviderKind;
    label: string;
    windows: ReadonlyArray<UsageLimitSourceWindow>;
    plan?: string;
    detail?: string;
  } = {
    id: input.id,
    driver: input.driver,
    label: input.label,
    windows: input.windows,
  };
  if (input.plan !== undefined) snapshot.plan = input.plan;
  if (input.detail !== undefined) snapshot.detail = input.detail;
  return snapshot;
}

function hubCall(
  driver: ProviderKind,
  file: AuthFile,
): { readonly url: string; readonly header: Record<string, string> } {
  if (driver === "claudeAgent") {
    return {
      url: CLAUDE_USAGE_URL,
      header: {
        Authorization: "Bearer $TOKEN$",
        "anthropic-beta": "oauth-2025-04-20",
        "User-Agent": "claude-code/2.1.273",
      },
    };
  }
  if (driver === "grok") {
    return {
      url: GROK_USAGE_URL,
      header: {
        Authorization: "Bearer $TOKEN$",
        "x-xai-token-auth": "xai-grok-cli",
        "x-grok-client-version": "1.0.77",
        "User-Agent": "grok-cli/1.0.77",
      },
    };
  }
  return {
    url: CODEX_USAGE_URL,
    header: {
      Authorization: "Bearer $TOKEN$",
      "Content-Type": "application/json",
      "OpenAI-Beta": "codex-1",
      Originator: "Codex Desktop",
      ...(file.workspaceId ? { "Chatgpt-Account-Id": file.workspaceId } : {}),
    },
  };
}

interface AuthFile {
  readonly id: string;
  readonly authIndex: string;
  readonly provider: string;
  readonly email?: string;
  readonly plan?: string;
  readonly workspaceId?: string;
  readonly disabled: boolean;
}

function authFiles(value: unknown): AuthFile[] | null {
  const record = asRecord(value);
  const files = record?.files;
  if (!Array.isArray(files)) return null;
  const parsed: AuthFile[] = [];
  for (const entry of files) {
    const file = asRecord(entry);
    if (!file || typeof file.id !== "string" || typeof file.auth_index !== "string") continue;
    const provider = typeof file.provider === "string" ? file.provider.trim().toLowerCase() : "";
    const token = asRecord(file.id_token);
    const email = typeof file.email === "string" ? file.email.trim() : "";
    const plan = firstString(token?.chatgpt_plan_type, token?.plan_type);
    const workspaceId = firstString(token?.chatgpt_account_id);
    parsed.push({
      id: file.id,
      authIndex: file.auth_index,
      provider,
      disabled: file.disabled === true,
      ...(email ? { email } : {}),
      ...(plan ? { plan } : {}),
      ...(workspaceId && workspaceId.length <= 128 ? { workspaceId } : {}),
    });
  }
  return parsed;
}

function apiResponse(value: unknown): { readonly status: number; readonly body: unknown } | null {
  const record = asRecord(value);
  const status = asNumber(record?.status_code);
  if (record === null || status === null || typeof record.body !== "string") return null;
  try {
    return { status, body: JSON.parse(record.body) as unknown };
  } catch {
    return { status, body: null };
  }
}

function codexWindows(body: unknown): UsageLimitSourceWindow[] | null {
  const record = asRecord(body);
  if (record === null) return null;
  const rateLimit = asRecord(record.rate_limit);
  if (record.rate_limit !== null && rateLimit === null) return null;
  const windows = [
    codexWindow("5h", rateLimit?.primary_window, 300),
    codexWindow("Weekly", rateLimit?.secondary_window, 10_080),
  ].flatMap((window) => (window ? [window] : []));
  return windows.slice(0, MAX_WINDOWS);
}

function codexWindow(
  fallbackLabel: string,
  value: unknown,
  fallbackDuration: number,
): UsageLimitSourceWindow | null {
  if (value === null || value === undefined) return null;
  const record = asRecord(value);
  const used = asNumber(record?.used_percent);
  if (record === null || used === null) return null;
  const durationSeconds = asNumber(record.limit_window_seconds);
  const duration =
    durationSeconds !== null && durationSeconds > 0 ? Math.round(durationSeconds / 60) : fallbackDuration;
  return windowSnapshot(labelForDuration(duration, fallbackLabel), used, epochIso(record.reset_at), duration);
}

function codexPlan(body: unknown): string | undefined {
  const plan = asRecord(body)?.plan_type;
  return typeof plan === "string" ? plan : undefined;
}

function claudeWindows(body: unknown): UsageLimitSourceWindow[] | null {
  const record = asRecord(body);
  if (record === null) return null;
  const windows = [
    claudeWindow("5h", record.five_hour, 300),
    claudeWindow("Weekly", record.seven_day, 10_080),
    ...claudeScopedWindows(record.limits),
  ].flatMap((window) => (window ? [window] : []));
  return windows.slice(0, MAX_WINDOWS);
}

function claudeWindow(
  label: string,
  value: unknown,
  duration: number,
): UsageLimitSourceWindow | null {
  if (value === null || value === undefined) return null;
  const record = asRecord(value);
  const used = asNumber(record?.utilization);
  if (record === null || used === null) return null;
  return windowSnapshot(label, used, isoString(record.resets_at), duration);
}

function claudeScopedWindows(value: unknown): Array<UsageLimitSourceWindow | null> {
  if (!Array.isArray(value)) return [];
  return value.map((entry) => {
    const record = asRecord(entry);
    if (record === null || record.kind !== "weekly_scoped") return null;
    const used = asNumber(record.percent);
    const name = asRecord(asRecord(record.scope)?.model)?.display_name;
    if (used === null || typeof name !== "string" || name.trim().length === 0) return null;
    return windowSnapshot(name.trim(), used, isoString(record.resets_at), 10_080);
  });
}

function grokWindows(body: unknown): UsageLimitSourceWindow[] | null {
  if (asRecord(body) === null) return null;
  const config = asRecord(asRecord(body)?.config);
  if (config === null) return [];
  const used = asNumber(config.creditUsagePercent);
  const period = asRecord(config.currentPeriod);
  const periodType = typeof period?.type === "string" ? period.type.replace(/^USAGE_PERIOD_TYPE_/, "") : "";
  const label = periodType === "WEEKLY" ? "Weekly" : periodType === "MONTHLY" ? "Monthly" : "Subscription";
  const duration = periodType === "WEEKLY" ? 10_080 : periodType === "MONTHLY" ? 43_200 : undefined;
  if (used === null && (label === "Weekly" || label === "Monthly")) {
    const window = windowSnapshot(label, 0, isoString(period?.end), duration);
    return window ? [window] : [];
  }
  if (used === null) return [];
  const window = windowSnapshot(label, used, isoString(period?.end), duration);
  return window ? [window] : [];
}

function httpAccounts(value: unknown): UsageLimitSourceAccountSnapshot[] | null {
  const record = asRecord(value);
  if (record === null || record.version !== 1 || !Array.isArray(record.accounts)) return null;
  const accounts: UsageLimitSourceAccountSnapshot[] = [];
  for (const [index, entry] of record.accounts.slice(0, MAX_ACCOUNTS).entries()) {
    const account = asRecord(entry);
    if (account === null || typeof account.label !== "string" || !Array.isArray(account.windows)) {
      return null;
    }
    const windows: UsageLimitSourceWindow[] = [];
    for (const raw of account.windows.slice(0, MAX_WINDOWS)) {
      const window = asRecord(raw);
      const used = asNumber(window?.usedPercent);
      if (window === null || used === null) return null;
      const label =
        typeof window.label === "string" && window.label.trim().length > 0
          ? window.label.trim()
          : httpKindLabel(window.kind);
      const parsed = windowSnapshot(label, used, isoString(window.resetsAt));
      if (parsed) windows.push(parsed);
    }
    const id = typeof account.id === "string" && account.id.trim().length > 0 ? account.id.trim() : "";
    accounts.push({
      id: safeAccountId(id || `account-${index + 1}`, index),
      label: clip(account.label.trim() || `Account ${index + 1}`, 256),
      windows,
    });
  }
  return accounts;
}

function httpKindLabel(kind: unknown): string {
  if (kind === "session") return "5h";
  if (kind === "weekly") return "Weekly";
  if (kind === "monthly") return "Monthly";
  return "Current";
}

function windowSnapshot(
  label: string,
  usedPercent: number,
  resetsAt: string | undefined,
  windowDurationMins?: number,
): UsageLimitSourceWindow | null {
  if (!Number.isFinite(usedPercent)) return null;
  const used = Math.min(100, Math.max(0, usedPercent));
  const name = clip(label, 64);
  if (name.length === 0) return null;
  return {
    label: name,
    usedPercent: Math.round(used * 10) / 10,
    ...(resetsAt ? { resetsAt } : {}),
    ...(windowDurationMins !== undefined && windowDurationMins > 0
      ? { windowDurationMins: Math.round(windowDurationMins) }
      : {}),
  };
}

function labelForDuration(durationMins: number, fallback: string): string {
  if (durationMins <= 360) return "5h";
  if (durationMins <= 1_440) return "Daily";
  if (durationMins <= 10_080) return "Weekly";
  if (durationMins <= 44_640) return "Monthly";
  return fallback;
}

function epochIso(value: unknown): string | undefined {
  const epoch = asNumber(value);
  if (epoch === null || epoch <= 0) return undefined;
  const millis = epoch > 1_000_000_000_000 ? epoch : epoch * 1000;
  const date = new Date(millis);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

function isoString(value: unknown): string | undefined {
  if (typeof value !== "string" || value.trim().length === 0) return undefined;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

function fetchPolicy(url: URL): { allowedOrigins: string[]; allowLoopbackHttp: boolean } {
  const loopback =
    url.protocol === "http:" &&
    (url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname === "::1");
  return { allowedOrigins: [url.origin], allowLoopbackHttp: loopback };
}

function httpStatusError(kind: "hub" | "endpoint", status: number): string {
  const who = kind === "hub" ? "The hub" : "The quota endpoint";
  const code = Number.isInteger(status) && status >= 100 && status <= 599 ? status : 0;
  return code === 0 ? `${who} request failed.` : `${who} answered with HTTP ${code}.`;
}

function publicFetchError(error: unknown, kind: "hub" | "endpoint"): string {
  const message = error instanceof Error ? error.message : "";
  if (message.startsWith("Outbound destination")) {
    return kind === "hub"
      ? "The hub URL must be HTTPS, or HTTP on this computer."
      : "The endpoint URL must be HTTPS, or HTTP on this computer.";
  }
  if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
    return kind === "hub" ? "The hub did not answer in time." : "The quota endpoint did not answer in time.";
  }
  return kind === "hub" ? "The hub request failed." : "The quota request failed.";
}

function accountLabel(driver: ProviderKind, email: string | undefined, id: string): string {
  if (email && email.length <= 128 && !email.includes("\n")) return email;
  if (id.length <= 80 && /^[\w.@+-]+$/.test(id)) return id;
  if (driver === "claudeAgent") return "Claude account";
  if (driver === "grok") return "Grok account";
  return "Codex account";
}

function safeAccountId(id: string, index: number): string {
  const trimmed = id.trim();
  if (trimmed.length > 0 && trimmed.length <= 80 && /^[\w.@+:/-]+$/.test(trimmed)) return trimmed;
  return `account-${index + 1}`;
}

function safePlan(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const plan = value.trim();
  return /^[A-Za-z0-9][A-Za-z0-9 _+-]{0,63}$/.test(plan) ? plan : undefined;
}

function clip(value: string, max: number): string {
  return value.trim().slice(0, max);
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function firstString(...values: unknown[]): string | undefined {
  for (const value of values) {
    if (typeof value === "string" && value.trim().length > 0) return value.trim();
  }
  return undefined;
}

export function usageSourceFromConfig(
  id: string,
  config: UsageLimitSourceConfig,
): ReadableSource {
  return {
    id,
    kind: config.kind,
    ...(config.label ? { label: config.label } : {}),
    url: config.url,
    enabled: config.enabled,
    managementKey: config.managementKey,
  };
}
