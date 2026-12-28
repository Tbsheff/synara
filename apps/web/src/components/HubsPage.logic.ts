import type { ProjectAgentSummary, ProjectId } from "@synara/contracts";
import { groupThreadNeedsAttention } from "@synara/shared/groupThreadState";
import * as Schema from "effect/Schema";

import { t } from "~/i18n";
import type { Project, SidebarThreadSummary } from "~/types";
import { collectGroupThreadSummaries } from "./chat/project/groupOverview.logic";

export type HubsPageProject = Pick<Project, "id" | "name" | "cwd" | "defaultModelSelection"> &
  Partial<Pick<Project, "createdAt" | "updatedAt">>;

export const HUBS_PAGE_ICON_BUTTON_CLASS =
  "hub-focus relative inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-[8px] text-hub-ink hover:bg-hub-ghost data-popup-open:bg-hub-ghost disabled:cursor-default disabled:text-hub-ink-3 [&_[data-slot=central-icon]]:size-5 [&_svg]:size-5 [&_svg]:stroke-[1.75]";

export const HubsSort = Schema.Literals(["updated", "created", "name"]);
export type HubsSort = typeof HubsSort.Type;

export interface HubRow {
  readonly hub: HubsPageProject;
  readonly summary: ProjectAgentSummary | null;
  readonly archived: boolean;
  readonly coordinator: SidebarThreadSummary | null;
  readonly waiting: readonly SidebarThreadSummary[];
  readonly lastActivityAt: string | null;
}

const latestOf = (threads: readonly SidebarThreadSummary[]) =>
  threads.reduce<string | null>((latest, thread) => {
    const at = thread.updatedAt ?? thread.createdAt;
    return latest === null || at > latest ? at : latest;
  }, null);

export function buildHubRows(input: {
  readonly hubs: readonly HubsPageProject[];
  readonly summariesByProjectId: ReadonlyMap<ProjectId, ProjectAgentSummary>;
  readonly threads: readonly SidebarThreadSummary[];
}): HubRow[] {
  return input.hubs.map((hub): HubRow => {
    const summary = input.summariesByProjectId.get(hub.id) ?? null;
    const coordinatorThreadId = summary?.coordinatorThreadId ?? null;
    const needsYou = new Set(summary?.needsYouThreadIds ?? []);
    const workers = collectGroupThreadSummaries({
      threads: input.threads,
      groupProjectId: hub.id,
      memberThreadIds: new Set(summary?.memberThreadIds ?? []),
      coordinatorThreadId,
    }).filter((thread) => thread.archivedAt == null);
    const coordinator = input.threads.find((thread) => thread.id === coordinatorThreadId) ?? null;
    const threads = coordinator ? [coordinator, ...workers] : workers;
    const archived = summary?.archivedAt != null;
    return {
      hub,
      summary,
      archived,
      coordinator,
      waiting: archived
        ? []
        : threads.filter((thread) =>
            groupThreadNeedsAttention({ ...thread, needsYou: needsYou.has(thread.id) }),
          ),
      lastActivityAt: latestOf(threads) ?? hub.updatedAt ?? hub.createdAt ?? null,
    };
  });
}

const byName = (left: HubRow, right: HubRow) => left.hub.name.localeCompare(right.hub.name);
const byNewest = (left: string | null | undefined, right: string | null | undefined) =>
  (right ?? "").localeCompare(left ?? "");

const SORT_COMPARATORS: Record<HubsSort, (left: HubRow, right: HubRow) => number> = {
  updated: (left, right) =>
    Number(right.waiting.length > 0) - Number(left.waiting.length > 0) ||
    byNewest(left.lastActivityAt, right.lastActivityAt) ||
    byName(left, right),
  created: (left, right) =>
    byNewest(left.hub.createdAt, right.hub.createdAt) || byName(left, right),
  name: byName,
};

export function sortHubRows(rows: readonly HubRow[], sort: HubsSort): HubRow[] {
  return rows.toSorted(
    (left, right) =>
      Number(left.archived) - Number(right.archived) || SORT_COMPARATORS[sort](left, right),
  );
}

export function filterHubRows(
  rows: readonly HubRow[],
  filter: { readonly includeArchived: boolean; readonly query: string },
): HubRow[] {
  const query = filter.query.trim().toLocaleLowerCase();
  return rows.filter(
    (row) =>
      (filter.includeArchived || !row.archived) &&
      [row.hub.name, ...row.waiting.map((thread) => thread.title)].some((text) =>
        text.toLocaleLowerCase().includes(query),
      ),
  );
}

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

export function formatHubTime(iso: string, nowMs: number, locale: string | undefined): string {
  const elapsedMs = Math.max(0, nowMs - Date.parse(iso));
  if (elapsedMs < MINUTE_MS) return t("git:justNow");
  if (elapsedMs < 7 * DAY_MS) {
    const relative = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
    if (elapsedMs < HOUR_MS) return relative.format(-Math.floor(elapsedMs / MINUTE_MS), "minute");
    if (elapsedMs < DAY_MS) return relative.format(-Math.floor(elapsedMs / HOUR_MS), "hour");
    return relative.format(-Math.floor(elapsedMs / DAY_MS), "day");
  }
  const date = new Date(iso);
  const sameYear = date.getFullYear() === new Date(nowMs).getFullYear();
  return new Intl.DateTimeFormat(locale, {
    month: "short",
    day: "numeric",
    ...(sameYear ? {} : { year: "numeric" }),
  }).format(date);
}

export function formatHubTimestamp(iso: string, locale: string | undefined): string {
  return new Intl.DateTimeFormat(locale, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  }).format(new Date(iso));
}
