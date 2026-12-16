import type { Mate, ProjectId, ThreadId } from "@synara/contracts";

import { resolveDelegatedThreadStatus } from "../lib/delegatedThreads";
import type { Project, SidebarThreadSummary } from "../types";

export interface SidebarOrchestratorThreadInput {
  readonly id?: ThreadId | undefined;
  readonly archivedAt?: string | null | undefined;
  readonly session: SidebarThreadSummary["session"];
  readonly latestTurn: SidebarThreadSummary["latestTurn"];
  readonly hasLiveTailWork: boolean;
  readonly hasPendingApprovals: boolean;
  readonly hasPendingUserInput: boolean;
}

export interface SidebarOrchestratorRow {
  readonly id: ProjectId;
  readonly kind: "mate" | "hub";
  readonly name: string;
  readonly coordinatorThreadId: ThreadId | null;
  readonly active: boolean;
  readonly working: boolean;
  readonly needsYou: boolean;
  readonly threadCount: number;
  readonly activeThreadCount: number;
  readonly runningThreadCount: number;
  readonly needsYouThreadCount: number;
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

interface OrchestratorThreadCounts {
  readonly threadCount: number;
  readonly activeThreadCount: number;
  readonly runningThreadCount: number;
  readonly needsYouThreadCount: number;
  readonly hasMemberNeedsYou: boolean;
}

function isArchivedThread(
  threadId: ThreadId,
  threadsById: Readonly<Record<string, SidebarOrchestratorThreadInput>> | undefined,
): boolean {
  return threadsById?.[threadId]?.archivedAt != null;
}

function collectSummaryNeedsYouIds(
  summary: SidebarHubSummaryInput | undefined,
  coordinatorThreadId: ThreadId | null,
  threadsById: Readonly<Record<string, SidebarOrchestratorThreadInput>> | undefined,
): Set<ThreadId> {
  const needsYouIds = new Set<ThreadId>();
  for (const threadId of summary?.needsYouThreadIds ?? []) {
    if (threadId === coordinatorThreadId || isArchivedThread(threadId, threadsById)) continue;
    needsYouIds.add(threadId);
  }
  return needsYouIds;
}

function countOrchestratorThreads(
  summary: SidebarHubSummaryInput | undefined,
  coordinatorThreadId: ThreadId | null,
  threadsById: Readonly<Record<string, SidebarOrchestratorThreadInput>> | undefined,
): OrchestratorThreadCounts {
  const needsYouIds = collectSummaryNeedsYouIds(summary, coordinatorThreadId, threadsById);
  const runningIds = new Set<ThreadId>();
  let threadCount = 0;

  for (const threadId of summary?.memberThreadIds ?? []) {
    if (threadId === coordinatorThreadId || isArchivedThread(threadId, threadsById)) continue;
    threadCount += 1;
    const thread = threadsById?.[threadId];
    const status = resolveDelegatedThreadStatus(thread);
    if (status === "needsYou") {
      needsYouIds.add(threadId);
    } else if (status === "running") {
      runningIds.add(threadId);
    }
  }

  let runningOnlyCount = 0;
  for (const threadId of runningIds) {
    if (!needsYouIds.has(threadId)) runningOnlyCount += 1;
  }

  const legacyNeedsYouCount =
    summary?.needsYouThreadIds === undefined ? Math.max(0, summary?.needsYouCount ?? 0) : 0;
  const needsYouThreadCount = Math.max(needsYouIds.size, legacyNeedsYouCount);
  const activeThreadCount = Math.max(needsYouIds.size + runningOnlyCount, legacyNeedsYouCount);

  return {
    threadCount,
    activeThreadCount,
    runningThreadCount: runningOnlyCount,
    needsYouThreadCount,
    hasMemberNeedsYou: needsYouThreadCount > 0,
  };
}

function hasSummaryNeedsYou(summary: SidebarHubSummaryInput | undefined): boolean {
  return (summary?.needsYouCount ?? 0) > 0 || (summary?.needsYouThreadIds?.length ?? 0) > 0;
}

function buildMateOrchestratorRow(
  mate: Mate,
  summary: SidebarHubSummaryInput | undefined,
  activeThreadId: ThreadId | null,
  activeMateId: ProjectId | null | undefined,
  threadsById: Readonly<Record<string, SidebarOrchestratorThreadInput>> | undefined,
): SidebarOrchestratorRow {
  const counts = countOrchestratorThreads(summary, mate.threadId, threadsById);
  return {
    id: mate.id,
    kind: "mate",
    name: mate.name,
    coordinatorThreadId: mate.threadId,
    active:
      activeMateId === mate.id || (activeThreadId !== null && activeThreadId === mate.threadId),
    working: mate.status === "working" || summary?.coordinatorStatus === "running",
    needsYou: mate.status === "waiting" || hasSummaryNeedsYou(summary) || counts.hasMemberNeedsYou,
    threadCount: counts.threadCount,
    activeThreadCount: counts.activeThreadCount,
    runningThreadCount: counts.runningThreadCount,
    needsYouThreadCount: counts.needsYouThreadCount,
    mate,
  };
}

function buildHubOrchestratorRow(
  project: Pick<Project, "id" | "name">,
  summary: SidebarHubSummaryInput | undefined,
  activeThreadId: ThreadId | null,
  threadsById: Readonly<Record<string, SidebarOrchestratorThreadInput>> | undefined,
): SidebarOrchestratorRow | null {
  if (summary?.archivedAt) return null;
  const coordinatorThreadId = summary?.coordinatorThreadId ?? null;
  const counts = countOrchestratorThreads(summary, coordinatorThreadId, threadsById);
  return {
    id: project.id,
    kind: "hub",
    name: project.name.trim() || summary?.coordinatorName?.trim() || "Hub",
    coordinatorThreadId,
    active: coordinatorThreadId !== null && activeThreadId === coordinatorThreadId,
    working: summary?.coordinatorStatus === "running",
    needsYou: hasSummaryNeedsYou(summary) || counts.hasMemberNeedsYou,
    threadCount: counts.threadCount,
    activeThreadCount: counts.activeThreadCount,
    runningThreadCount: counts.runningThreadCount,
    needsYouThreadCount: counts.needsYouThreadCount,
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
  readonly threadsById?: Readonly<Record<string, SidebarOrchestratorThreadInput>> | undefined;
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
        input.threadsById,
      ),
    );
  }

  for (const project of input.groupProjects) {
    if (mateIds.has(project.id)) continue;
    const row = buildHubOrchestratorRow(
      project,
      input.hubSummariesByProjectId.get(project.id),
      input.activeThreadId,
      input.threadsById,
    );
    if (row) rows.push(row);
  }

  return rows;
}
