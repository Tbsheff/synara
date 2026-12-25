import type { ProjectAgentSummary, ProjectId } from "@synara/contracts";
import { groupThreadNeedsAttention } from "@synara/shared/groupThreadState";

import type { Project, SidebarThreadSummary } from "~/types";
import { collectGroupThreadSummaries } from "./chat/project/groupOverview.logic";

export type HubsPageProject = Pick<Project, "id" | "name" | "cwd" | "defaultModelSelection">;

export interface HubRow {
  readonly hub: HubsPageProject;
  readonly summary: ProjectAgentSummary | null;
  readonly archived: boolean;
  readonly threadCount: number;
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
  const rows = input.hubs.map((hub): HubRow => {
    const summary = input.summariesByProjectId.get(hub.id) ?? null;
    const coordinatorThreadId = summary?.coordinatorThreadId ?? null;
    const needsYou = new Set(summary?.needsYouThreadIds ?? []);
    const workers = collectGroupThreadSummaries({
      threads: input.threads,
      groupProjectId: hub.id,
      memberThreadIds: new Set(summary?.memberThreadIds ?? []),
      coordinatorThreadId,
    }).filter((thread) => thread.archivedAt == null);
    const coordinator = input.threads.find((thread) => thread.id === coordinatorThreadId);
    const threads = coordinator ? [coordinator, ...workers] : workers;
    const archived = summary?.archivedAt != null;
    return {
      hub,
      summary,
      archived,
      threadCount: workers.length,
      waiting: archived
        ? []
        : threads.filter((thread) =>
            groupThreadNeedsAttention({ ...thread, needsYou: needsYou.has(thread.id) }),
          ),
      lastActivityAt: latestOf(threads),
    };
  });
  return rows.toSorted(
    (left, right) =>
      Number(right.waiting.length > 0) - Number(left.waiting.length > 0) ||
      (right.lastActivityAt ?? "").localeCompare(left.lastActivityAt ?? "") ||
      left.hub.name.localeCompare(right.hub.name),
  );
}

export function filterHubRows(
  rows: readonly HubRow[],
  filter: { readonly archived: boolean; readonly query: string },
): HubRow[] {
  const query = filter.query.trim().toLocaleLowerCase();
  return rows.filter(
    (row) =>
      row.archived === filter.archived &&
      [row.hub.name, ...row.waiting.map((thread) => thread.title)].some((text) =>
        text.toLocaleLowerCase().includes(query),
      ),
  );
}
