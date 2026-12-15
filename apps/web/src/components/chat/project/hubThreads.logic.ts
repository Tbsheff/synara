import {
  GROUP_THREAD_SECTIONS,
  type GroupThreadRow,
  type GroupThreadSectionId,
} from "./groupOverview.logic";

export type HubThreadGroupBy = "status" | "date" | "none";
export type HubThreadSortBy = "last_activity" | "created" | "name";
export type HubThreadDateBucketId = "today" | "yesterday" | "earlier";

export interface HubThreadStatusBadgeSpec {
  readonly id: GroupThreadSectionId;
  readonly label: string;
  readonly dotClass: string;
  readonly pillClassName: string;
  readonly pulse: boolean;
}

export const HUB_THREAD_STATUS_BADGES: Record<GroupThreadSectionId, HubThreadStatusBadgeSpec> = {
  waiting: {
    id: "waiting",
    label: "Waiting on you",
    dotClass: "bg-amber-500 dark:bg-amber-300/90",
    pillClassName:
      "bg-amber-500/12 text-amber-700 shadow-[0_0_0_1px_oklch(0.75_0.16_75/0.2)] dark:bg-amber-400/14 dark:text-amber-300 dark:shadow-[0_0_0_1px_oklch(0.82_0.15_80/0.24)]",
    pulse: false,
  },
  working: {
    id: "working",
    label: "Working",
    dotClass: "bg-sky-500 dark:bg-sky-300/80",
    pillClassName:
      "bg-sky-500/12 text-sky-700 shadow-[0_0_0_1px_oklch(0.66_0.14_235/0.2)] dark:bg-sky-400/14 dark:text-sky-300 dark:shadow-[0_0_0_1px_oklch(0.76_0.13_235/0.24)]",
    pulse: true,
  },
  review: {
    id: "review",
    label: "Ready for review",
    dotClass: "bg-emerald-500 dark:bg-emerald-300/90",
    pillClassName:
      "bg-emerald-500/12 text-emerald-700 shadow-[0_0_0_1px_oklch(0.65_0.15_160/0.2)] dark:bg-emerald-400/14 dark:text-emerald-300 dark:shadow-[0_0_0_1px_oklch(0.75_0.14_160/0.24)]",
    pulse: false,
  },
  idle: {
    id: "idle",
    label: "Idle",
    dotClass: "bg-muted-foreground/50",
    pillClassName:
      "bg-foreground/[0.05] text-muted-foreground shadow-[0_0_0_1px_oklch(0_0_0/0.06)] dark:bg-foreground/[0.07] dark:shadow-[0_0_0_1px_oklch(1_0_0/0.08)]",
    pulse: false,
  },
  resolved: {
    id: "resolved",
    label: "Resolved",
    dotClass: "bg-muted-foreground/40",
    pillClassName:
      "bg-foreground/[0.04] text-muted-foreground shadow-[0_0_0_1px_oklch(0_0_0/0.05)] dark:bg-foreground/[0.06] dark:shadow-[0_0_0_1px_oklch(1_0_0/0.07)]",
    pulse: false,
  },
};

export function resolveHubThreadStatusBadge(state: GroupThreadSectionId): HubThreadStatusBadgeSpec {
  return HUB_THREAD_STATUS_BADGES[state];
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
  const normalized = query.trim().toLowerCase();
  if (normalized.length === 0) {
    return [...rows];
  }
  return rows.filter((row) => {
    const title = row.thread.title.toLowerCase();
    if (title.includes(normalized)) return true;
    if (row.projectName && row.projectName.toLowerCase().includes(normalized)) return true;
    if (row.taskLine && row.taskLine.toLowerCase().includes(normalized)) return true;
    if (row.thread.branch && row.thread.branch.toLowerCase().includes(normalized)) return true;
    if (row.pullRequest) {
      const prTag = `#${row.pullRequest.number}`;
      if (
        prTag.includes(normalized) ||
        row.pullRequest.title.toLowerCase().includes(normalized) ||
        row.pullRequest.state.toLowerCase().includes(normalized)
      ) {
        return true;
      }
    }
    return false;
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
  readonly label: string;
}> = [
  { id: "today", label: "Today" },
  { id: "yesterday", label: "Yesterday" },
  { id: "earlier", label: "Earlier" },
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
  readonly label: string | null;
  readonly defaultOpen: boolean;
  readonly stateId?: GroupThreadSectionId | undefined;
  readonly rows: readonly GroupThreadRow[];
}

function groupHubThreadRowsByDate(
  rows: readonly GroupThreadRow[],
  sortBy: HubThreadSortBy,
  nowMs: number,
): HubThreadGroup[] {
  const buckets = new Map<HubThreadDateBucketId, GroupThreadRow[]>();
  for (const spec of HUB_THREAD_DATE_BUCKETS) {
    buckets.set(spec.id, []);
  }
  for (const row of rows) {
    const dateIso = sortBy === "created" ? row.thread.createdAt : rowLastActivityIso(row);
    buckets.get(resolveHubThreadDateBucket(dateIso, nowMs))?.push(row);
  }
  return HUB_THREAD_DATE_BUCKETS.flatMap((spec) => {
    const bucketRows = buckets.get(spec.id) ?? [];
    if (bucketRows.length === 0) return [];
    return [
      {
        id: spec.id,
        label: spec.label,
        defaultOpen: true,
        rows: sortHubThreadRows(bucketRows, sortBy),
      },
    ];
  });
}

function groupHubThreadRowsByStatus(
  rows: readonly GroupThreadRow[],
  sortBy: HubThreadSortBy,
  sectionIds?: readonly GroupThreadSectionId[],
): HubThreadGroup[] {
  const visibleSections = sectionIds
    ? GROUP_THREAD_SECTIONS.filter((section) => sectionIds.includes(section.id))
    : GROUP_THREAD_SECTIONS;
  const byState = new Map<GroupThreadSectionId, GroupThreadRow[]>();
  for (const section of visibleSections) {
    byState.set(section.id, []);
  }
  for (const row of rows) {
    byState.get(row.state)?.push(row);
  }
  return visibleSections.flatMap((section) => {
    const sectionRows = byState.get(section.id) ?? [];
    if (sectionRows.length === 0) return [];
    return [
      {
        id: section.id,
        label: section.label,
        defaultOpen: section.defaultOpen,
        stateId: section.id,
        rows: sortHubThreadRows(sectionRows, sortBy),
      },
    ];
  });
}

export function groupHubThreadRows(
  rows: readonly GroupThreadRow[],
  options: {
    readonly groupBy: HubThreadGroupBy;
    readonly sortBy: HubThreadSortBy;
    readonly nowMs?: number | undefined;
    readonly sectionIds?: readonly GroupThreadSectionId[] | undefined;
  },
): HubThreadGroup[] {
  const { groupBy, sortBy, sectionIds } = options;
  const scopedRows = sectionIds ? rows.filter((row) => sectionIds.includes(row.state)) : rows;
  if (scopedRows.length === 0) {
    return [];
  }
  if (groupBy === "none") {
    return [
      { id: "all", label: null, defaultOpen: true, rows: sortHubThreadRows(scopedRows, sortBy) },
    ];
  }
  if (groupBy === "date") {
    return groupHubThreadRowsByDate(scopedRows, sortBy, options.nowMs ?? Date.now());
  }
  return groupHubThreadRowsByStatus(scopedRows, sortBy, sectionIds);
}
