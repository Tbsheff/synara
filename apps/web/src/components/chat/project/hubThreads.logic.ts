import { formatRelativeTime, formatRelativeTimeAgo } from "~/lib/relativeTime";

import {
  GROUP_THREAD_FAMILY_PRIORITY,
  GROUP_THREAD_SECTIONS,
  orderGroupThreadRowsWithHierarchy,
  type GroupThreadHierarchyEntry,
  type GroupThreadPullRequest,
  type GroupThreadRow,
  type GroupThreadSectionId,
} from "./groupOverview.logic";

export type HubThreadGroupBy = "status" | "date" | "none";
export type HubThreadSortBy = "last_activity" | "created" | "name";
export type HubThreadDateBucketId = "today" | "yesterday" | "earlier";

export interface HubThreadStatusBadgeSpec {
  readonly id: GroupThreadSectionId;
  readonly labelKey: string;
  readonly toneClassName: string;
}

export const HUB_THREAD_STATUS_BADGES: Record<GroupThreadSectionId, HubThreadStatusBadgeSpec> = {
  review: {
    id: "review",
    labelKey: "workspace:hubStateReview",
    toneClassName: "text-status-review",
  },
  waiting: {
    id: "waiting",
    labelKey: "workspace:hubStateWaiting",
    toneClassName: "text-status-waiting",
  },
  working: {
    id: "working",
    labelKey: "workspace:hubStateWorking",
    toneClassName: "text-status-working",
  },
  landing: {
    id: "landing",
    labelKey: "workspace:hubStateLanding",
    toneClassName: "text-status-merged",
  },
  idle: {
    id: "idle",
    labelKey: "workspace:hubStateIdle",
    toneClassName: "text-muted-foreground",
  },
  resolved: {
    id: "resolved",
    labelKey: "workspace:hubStateResolved",
    toneClassName: "text-[var(--color-text-foreground-tertiary)]",
  },
};

export function resolveHubThreadStatusBadge(state: GroupThreadSectionId): HubThreadStatusBadgeSpec {
  return HUB_THREAD_STATUS_BADGES[state];
}

export function countActiveHubThreadRows(rows: readonly GroupThreadRow[]): number {
  let count = 0;
  for (const row of rows) {
    if (row.state !== "resolved") {
      count += 1;
    }
  }
  return count;
}

export function countWaitingHubThreadRows(rows: readonly GroupThreadRow[]): number {
  let count = 0;
  for (const row of rows) {
    if (row.state === "waiting") {
      count += 1;
    }
  }
  return count;
}

function parseTimestampMs(value: string | null | undefined): number {
  if (!value) return 0;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? 0 : parsed;
}

function rowLastActivityIso(row: GroupThreadRow): string {
  return row.thread.updatedAt ?? row.thread.createdAt;
}

export function filterHubThreadRows(
  rows: readonly GroupThreadRow[],
  query: string,
): GroupThreadRow[] {
  const tokens = query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter((token) => token.length > 0);
  if (tokens.length === 0) {
    return [...rows];
  }
  return rows.filter((row) => {
    const fields = [
      row.thread.title,
      row.state,
      row.projectName,
      row.resultLine,
      row.line?.kind === "text" ? row.line.text : null,
      row.taskLine,
      row.thread.branch,
      ...row.pullRequests.flatMap(({ number, title, state }) => [`#${number}`, title, state]),
    ]
      .filter((value): value is string => typeof value === "string" && value.length > 0)
      .map((value) => value.toLowerCase());
    return tokens.every((token) => fields.some((field) => field.includes(token)));
  });
}

export function sortHubThreadRows(
  rows: readonly GroupThreadRow[],
  sortBy: HubThreadSortBy,
): GroupThreadRow[] {
  return [...rows].toSorted((left, right) => {
    if (sortBy === "name") {
      const leftTitle = left.thread.title.trim().toLowerCase();
      const rightTitle = right.thread.title.trim().toLowerCase();
      const cmp = leftTitle.localeCompare(rightTitle);
      if (cmp !== 0) return cmp;
      return left.thread.id.localeCompare(right.thread.id);
    }
    if (sortBy === "created") {
      const diff =
        parseTimestampMs(right.thread.createdAt) - parseTimestampMs(left.thread.createdAt);
      if (diff !== 0) return diff;
      return left.thread.id.localeCompare(right.thread.id);
    }
    const diff =
      parseTimestampMs(rowLastActivityIso(right)) - parseTimestampMs(rowLastActivityIso(left));
    if (diff !== 0) return diff;
    return left.thread.id.localeCompare(right.thread.id);
  });
}

const HUB_THREAD_DATE_BUCKETS: ReadonlyArray<{
  readonly id: HubThreadDateBucketId;
  readonly labelKey: string;
}> = [
  { id: "today", labelKey: "workspace:today" },
  { id: "yesterday", labelKey: "workspace:yesterday" },
  { id: "earlier", labelKey: "workspace:earlier" },
];

export function resolveHubThreadDateBucket(
  iso: string | null | undefined,
  nowMs: number,
): HubThreadDateBucketId {
  const startOfToday = new Date(nowMs);
  startOfToday.setHours(0, 0, 0, 0);
  const startOfYesterday = new Date(startOfToday);
  startOfYesterday.setDate(startOfYesterday.getDate() - 1);
  const ms = parseTimestampMs(iso);
  if (ms >= startOfToday.getTime()) return "today";
  if (ms >= startOfYesterday.getTime()) return "yesterday";
  return "earlier";
}

export interface HubThreadGroup {
  readonly id: string;
  readonly labelKey: string | null;
  readonly defaultOpen: boolean;
  readonly stateId?: GroupThreadSectionId | undefined;
  readonly entries: readonly GroupThreadHierarchyEntry[];
}

const familyPriority = new Map(GROUP_THREAD_FAMILY_PRIORITY.map((id, rank) => [id, rank]));

export function groupHubThreadRows(
  rows: readonly GroupThreadRow[],
  options: {
    readonly groupBy: HubThreadGroupBy;
    readonly sortBy: HubThreadSortBy;
    readonly pinnedIds?: readonly string[] | undefined;
    readonly nowMs?: number | undefined;
  },
): HubThreadGroup[] {
  const { groupBy, sortBy } = options;
  const sorted = sortHubThreadRows(rows, sortBy);
  const entries = orderGroupThreadRowsWithHierarchy(sorted);
  const pinOrder = new Map(options.pinnedIds?.map((id, index) => [id, index]));
  const pinned = new Map<number, GroupThreadHierarchyEntry[]>();
  const buckets = new Map<string, GroupThreadHierarchyEntry[]>();
  const now = options.nowMs ?? Date.now();

  for (let start = 0; start < entries.length; ) {
    const root = entries[start]!.row;
    let priority = Infinity;
    let pin = Infinity;
    let end = start;
    do {
      const { row } = entries[end++]!;
      priority = Math.min(priority, familyPriority.get(row.state) ?? Infinity);
      pin = Math.min(pin, pinOrder.get(row.thread.id) ?? Infinity);
    } while (end < entries.length && entries[end]!.depth > 0);
    const family = entries.slice(start, end);
    start = end;
    if (Number.isFinite(pin)) {
      pinned.set(pin, family);
      continue;
    }

    let key = "all";
    if (groupBy === "status") {
      key = GROUP_THREAD_FAMILY_PRIORITY[priority] ?? root.state;
    } else if (groupBy === "date") {
      key = resolveHubThreadDateBucket(
        sortBy === "created" ? root.thread.createdAt : rowLastActivityIso(root),
        now,
      );
    }
    const bucket = buckets.get(key) ?? [];
    for (const entry of family) bucket.push(entry);
    buckets.set(key, bucket);
  }

  return buildHubThreadGroups(groupBy, pinned, buckets);
}

function buildHubThreadGroups(
  groupBy: HubThreadGroupBy,
  pinned: ReadonlyMap<number, GroupThreadHierarchyEntry[]>,
  buckets: ReadonlyMap<string, GroupThreadHierarchyEntry[]>,
): HubThreadGroup[] {
  const groups: HubThreadGroup[] = [];
  if (pinned.size) {
    const pinnedRows = [...pinned].toSorted(([a], [b]) => a - b).flatMap(([, family]) => family);
    groups.push({
      id: "pinned",
      labelKey: "workspace:hubStatePinned",
      defaultOpen: true,
      entries: pinnedRows,
    });
  }
  const specs =
    groupBy === "status"
      ? GROUP_THREAD_SECTIONS
      : groupBy === "date"
        ? HUB_THREAD_DATE_BUCKETS
        : [{ id: "all", labelKey: null }];
  for (const spec of specs) {
    const bucket = buckets.get(spec.id);
    if (!bucket) continue;
    const status = "defaultOpen" in spec ? spec : undefined;
    groups.push({
      id: spec.id,
      labelKey: spec.labelKey,
      defaultOpen: status?.defaultOpen ?? true,
      stateId: status?.id,
      entries: bucket,
    });
  }
  return groups;
}

export type HubPullRequestChip =
  | { readonly kind: "single"; readonly pullRequest: GroupThreadPullRequest }
  | {
      readonly kind: "group";
      readonly state: GroupThreadPullRequest["state"];
      readonly count: number;
    };

const MAX_SINGLE_CHIPS_PER_STATE = 2;

export function resolveHubPullRequestChips(
  pullRequests: readonly GroupThreadPullRequest[],
): HubPullRequestChip[] {
  return (["open", "merged", "closed"] as const).flatMap((state): HubPullRequestChip[] => {
    const matching = pullRequests.filter((pullRequest) => pullRequest.state === state);
    if (matching.length > MAX_SINGLE_CHIPS_PER_STATE) {
      return [{ kind: "group", state, count: matching.length }];
    }
    return matching.map((pullRequest) => ({ kind: "single", pullRequest }));
  });
}

const HUB_RELATIVE_TIME_LIMIT_MS = 7 * 86_400_000;

export function formatHubDate(iso: string, nowMs: number, locale?: string): string {
  const date = new Date(iso);
  return new Intl.DateTimeFormat(locale, {
    month: "short",
    day: "numeric",
    ...(date.getFullYear() === new Date(nowMs).getFullYear() ? {} : { year: "numeric" }),
  }).format(date);
}

export function formatHubThreadTimeAgo(iso: string, nowMs: number, locale?: string): string {
  return nowMs - Date.parse(iso) < HUB_RELATIVE_TIME_LIMIT_MS
    ? formatRelativeTimeAgo(iso, nowMs, locale)
    : formatHubDate(iso, nowMs, locale);
}

export function formatHubThreadTime(iso: string, nowMs: number, locale?: string): string {
  return nowMs - Date.parse(iso) < HUB_RELATIVE_TIME_LIMIT_MS
    ? formatRelativeTime(iso, nowMs, locale)
    : formatHubDate(iso, nowMs, locale);
}
