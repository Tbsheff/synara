import type { Mate, ProjectId, ThreadId } from "@synara/contracts";

import type { Project } from "../types";

export interface SidebarOrchestratorRow {
  readonly id: ProjectId;
  readonly kind: "mate" | "hub";
  readonly name: string;
  readonly coordinatorThreadId: ThreadId | null;
  readonly active: boolean;
  readonly working: boolean;
  readonly needsYou: boolean;
  readonly threadCount: number;
  readonly coordinatorIcon?: string | null | undefined;
  readonly coordinatorColor?: string | null | undefined;
  readonly mate?: Mate | undefined;
}

export interface SidebarHubSummaryInput {
  readonly coordinatorThreadId?: ThreadId | null | undefined;
  readonly coordinatorName?: string | null | undefined;
  readonly coordinatorIcon?: string | null | undefined;
  readonly coordinatorColor?: string | null | undefined;
  readonly coordinatorStatus?:
    | "unconfigured"
    | "idle"
    | "running"
    | "paused"
    | "stopped"
    | undefined;
  readonly memberThreadIds?: ReadonlyArray<ThreadId> | undefined;
  readonly needsYouCount?: number | undefined;
  readonly needsYouThreadIds?: ReadonlyArray<ThreadId> | undefined;
  readonly archivedAt?: string | null | undefined;
}

function hasSummaryNeedsYou(summary: SidebarHubSummaryInput | undefined): boolean {
  return (summary?.needsYouCount ?? 0) > 0 || (summary?.needsYouThreadIds?.length ?? 0) > 0;
}

function countMemberThreads(
  summary: SidebarHubSummaryInput | undefined,
  coordinatorThreadId: ThreadId | null,
): number {
  if (!summary?.memberThreadIds) return 0;
  return summary.memberThreadIds.filter((id) => id !== coordinatorThreadId).length;
}

function buildMateOrchestratorRow(
  mate: Mate,
  summary: SidebarHubSummaryInput | undefined,
  activeThreadId: ThreadId | null,
  activeMateId: ProjectId | null | undefined,
): SidebarOrchestratorRow {
  return {
    id: mate.id,
    kind: "mate",
    name: mate.name,
    coordinatorThreadId: mate.threadId,
    active:
      activeMateId === mate.id || (activeThreadId !== null && activeThreadId === mate.threadId),
    working: mate.status === "working" || summary?.coordinatorStatus === "running",
    needsYou: mate.status === "waiting" || hasSummaryNeedsYou(summary),
    threadCount: countMemberThreads(summary, mate.threadId),
    mate,
  };
}

function buildHubOrchestratorRow(
  project: Pick<Project, "id" | "name">,
  summary: SidebarHubSummaryInput | undefined,
  activeThreadId: ThreadId | null,
): SidebarOrchestratorRow | null {
  if (summary?.archivedAt) return null;
  const coordinatorThreadId = summary?.coordinatorThreadId ?? null;
  return {
    id: project.id,
    kind: "hub",
    name: project.name.trim() || summary?.coordinatorName?.trim() || "Hub",
    coordinatorThreadId,
    active: coordinatorThreadId !== null && activeThreadId === coordinatorThreadId,
    working: summary?.coordinatorStatus === "running",
    needsYou: hasSummaryNeedsYou(summary),
    threadCount: countMemberThreads(summary, coordinatorThreadId),
    coordinatorIcon: summary?.coordinatorIcon ?? null,
    coordinatorColor: summary?.coordinatorColor ?? null,
  };
}

export function buildSidebarOrchestratorRows(input: {
  readonly mates: ReadonlyArray<Mate>;
  readonly groupProjects: ReadonlyArray<Pick<Project, "id" | "name">>;
  readonly hubSummariesByProjectId: ReadonlyMap<ProjectId, SidebarHubSummaryInput>;
  readonly activeThreadId: ThreadId | null;
  readonly activeMateId?: ProjectId | null | undefined;
}): SidebarOrchestratorRow[] {
  const mateIds = new Set<ProjectId>();
  const rows: SidebarOrchestratorRow[] = [];

  const sortedMates = [...input.mates].toSorted((a, b) => {
    if (a.kind === "main" && b.kind !== "main") return -1;
    if (b.kind === "main" && a.kind !== "main") return 1;
    return a.name.localeCompare(b.name);
  });

  for (const mate of sortedMates) {
    mateIds.add(mate.id);
    rows.push(
      buildMateOrchestratorRow(
        mate,
        input.hubSummariesByProjectId.get(mate.id),
        input.activeThreadId,
        input.activeMateId,
      ),
    );
  }

  for (const project of input.groupProjects) {
    if (mateIds.has(project.id)) continue;
    const row = buildHubOrchestratorRow(
      project,
      input.hubSummariesByProjectId.get(project.id),
      input.activeThreadId,
    );
    if (row) rows.push(row);
  }

  return rows;
}
