import type { Mate, ProjectId, ThreadId } from "@synara/contracts";
import { describe, expect, it } from "vitest";

import {
  buildSidebarOrchestratorRows,
  type SidebarHubSummaryInput,
  type SidebarOrchestratorThreadInput,
} from "./SidebarOrchestratorsSection.logic";

function makeMate(input: {
  id: string;
  name: string;
  kind?: "main" | "specialist";
  status?: Mate["status"];
}): Mate {
  return {
    id: input.id as ProjectId,
    threadId: `thread-${input.id}` as ThreadId,
    kind: input.kind ?? "specialist",
    name: input.name,
    role: "general",
    status: input.status ?? "idle",
    mascot: { shape: "circle", color: "#3b82f6" },
    modelSelection: { provider: "antigravity", model: "gemini-4-neon" },
    autonomy: "auto",
    projects: "all",
    folders: [],
    pinnedSkills: [],
    createdAt: "2026-12-14T00:00:00.000Z",
    updatedAt: "2026-12-14T00:00:00.000Z",
  } as unknown as Mate;
}

function makeThreadState(
  overrides: Partial<SidebarOrchestratorThreadInput> = {},
): SidebarOrchestratorThreadInput {
  return {
    archivedAt: null,
    session: null,
    latestTurn: null,
    hasLiveTailWork: false,
    hasPendingApprovals: false,
    hasPendingUserInput: false,
    ...overrides,
  };
}

describe("buildSidebarOrchestratorRows", () => {
  it("lists main mate first, other mates alphabetically, then non-archived non-mate hubs", () => {
    const mateMain = makeMate({ id: "mate-main", name: "SynMate", kind: "main", status: "idle" });
    const mateLeo = makeMate({
      id: "mate-leo",
      name: "Leo",
      kind: "specialist",
      status: "waiting",
    });
    const hubId = "hub-1" as ProjectId;
    const archivedHubId = "hub-archived" as ProjectId;
    const coordId = "coord-1" as ThreadId;
    const summaries = new Map<ProjectId, SidebarHubSummaryInput>([
      [
        hubId,
        {
          coordinatorThreadId: coordId,
          memberThreadIds: [coordId, "w1" as ThreadId, "w2" as ThreadId],
          needsYouCount: 0,
        },
      ],
      [
        archivedHubId,
        { coordinatorThreadId: "coord-old" as ThreadId, archivedAt: "2026-12-01T00:00:00Z" },
      ],
    ]);

    const rows = buildSidebarOrchestratorRows({
      mates: [mateLeo, mateMain],
      groupProjects: [
        { id: mateMain.id, name: "SynMate" },
        { id: hubId, name: "Synara Redesign" },
        { id: archivedHubId, name: "Old Hub" },
      ],
      hubSummariesByProjectId: summaries,
      activeThreadId: coordId,
    });

    expect(
      rows.map((r) => ({
        id: r.id,
        kind: r.kind,
        active: r.active,
        working: r.working,
        needsYou: r.needsYou,
        threadCount: r.threadCount,
        activeThreadCount: r.activeThreadCount,
      })),
    ).toEqual([
      {
        id: "mate-main",
        kind: "mate",
        active: false,
        working: false,
        needsYou: false,
        threadCount: 0,
        activeThreadCount: 0,
      },
      {
        id: "mate-leo",
        kind: "mate",
        active: false,
        working: false,
        needsYou: true,
        threadCount: 0,
        activeThreadCount: 0,
      },
      {
        id: "hub-1",
        kind: "hub",
        active: true,
        working: false,
        needsYou: false,
        threadCount: 2,
        activeThreadCount: 0,
      },
    ]);
  });

  it("derives working, needsYouThreadIds, and hub appearance from summaries and mate status", () => {
    const mateWorker = makeMate({
      id: "mate-worker",
      name: "Builder",
      kind: "specialist",
      status: "working",
    });
    const hubId = "hub-running" as ProjectId;
    const coordId = "coord-running" as ThreadId;

    const summaries = new Map<ProjectId, SidebarHubSummaryInput>([
      [
        hubId,
        {
          coordinatorThreadId: coordId,
          coordinatorStatus: "running",
          coordinatorIcon: "brain",
          coordinatorColor: "violet",
          needsYouThreadIds: ["w-waiting" as ThreadId],
          memberThreadIds: [coordId, "w-waiting" as ThreadId],
        },
      ],
    ]);

    const rows = buildSidebarOrchestratorRows({
      mates: [mateWorker],
      groupProjects: [{ id: hubId, name: "Research" }],
      hubSummariesByProjectId: summaries,
      activeThreadId: null,
    });

    expect(rows).toEqual([
      expect.objectContaining({
        id: mateWorker.id,
        working: true,
        needsYou: false,
        activeThreadCount: 0,
      }),
      expect.objectContaining({
        id: hubId,
        working: true,
        needsYou: true,
        threadCount: 1,
        activeThreadCount: 1,
        needsYouThreadCount: 1,
        runningThreadCount: 0,
        coordinatorIcon: "brain",
        coordinatorColor: "violet",
      }),
    ]);
  });

  it("counts only running and needs-you member threads without double-counting or counting coordinator/archived threads", () => {
    const mateIdle = makeMate({ id: "mate-idle", name: "SynMate", kind: "main", status: "idle" });
    const hubRunningId = "hub-run" as ProjectId;
    const hubNeedsYouId = "hub-wait" as ProjectId;
    const hubCombinedId = "hub-combined" as ProjectId;

    const coordIdle = mateIdle.threadId;
    const coordRun = "coord-run" as ThreadId;
    const coordWait = "coord-wait" as ThreadId;
    const coordCombined = "coord-combined" as ThreadId;

    const wIdle1 = "w-idle-1" as ThreadId;
    const wIdle2 = "w-idle-2" as ThreadId;
    const wRun1 = "w-run-1" as ThreadId;
    const wRun2 = "w-run-2" as ThreadId;
    const wWaitApproval = "w-wait-approval" as ThreadId;
    const wWaitSummary = "w-wait-summary" as ThreadId;
    const wBoth = "w-both" as ThreadId;
    const wArchived = "w-archived" as ThreadId;
    const wClosedApproval = "w-closed-approval" as ThreadId;

    const threadsById: Record<string, SidebarOrchestratorThreadInput> = {
      [coordCombined]: makeThreadState({
        session: {
          provider: "codex",
          status: "running",
          createdAt: "2026-12-16T00:00:00Z",
          updatedAt: "2026-12-16T00:00:00Z",
          orchestrationStatus: "running",
        },
      }),
      [wIdle1]: makeThreadState({
        session: {
          provider: "codex",
          status: "ready",
          createdAt: "2026-12-16T00:00:00Z",
          updatedAt: "2026-12-16T00:00:00Z",
          orchestrationStatus: "ready",
        },
      }),
      [wIdle2]: makeThreadState(),
      [wRun1]: makeThreadState({
        session: {
          provider: "codex",
          status: "running",
          createdAt: "2026-12-16T00:00:00Z",
          updatedAt: "2026-12-16T00:00:00Z",
          orchestrationStatus: "running",
        },
      }),
      [wRun2]: makeThreadState({ hasLiveTailWork: true }),
      [wWaitApproval]: makeThreadState({
        hasPendingApprovals: true,
        session: {
          provider: "codex",
          status: "ready",
          createdAt: "2026-12-16T00:00:00Z",
          updatedAt: "2026-12-16T00:00:00Z",
          orchestrationStatus: "ready",
        },
      }),
      [wClosedApproval]: makeThreadState({
        hasPendingApprovals: true,
        session: {
          provider: "codex",
          status: "closed",
          createdAt: "2026-12-16T00:00:00Z",
          updatedAt: "2026-12-16T00:00:00Z",
          orchestrationStatus: "stopped",
        },
      }),
      [wBoth]: makeThreadState({
        hasLiveTailWork: true,
        hasPendingUserInput: true,
        session: {
          provider: "codex",
          status: "running",
          createdAt: "2026-12-16T00:00:00Z",
          updatedAt: "2026-12-16T00:00:00Z",
          orchestrationStatus: "running",
        },
      }),
      [wArchived]: makeThreadState({
        archivedAt: "2026-12-16T01:00:00Z",
        hasLiveTailWork: true,
      }),
    };

    const summaries = new Map<ProjectId, SidebarHubSummaryInput>([
      [
        mateIdle.id,
        {
          coordinatorThreadId: coordIdle,
          memberThreadIds: [coordIdle, wIdle1, wIdle2, wClosedApproval],
          needsYouThreadIds: [],
        },
      ],
      [
        hubRunningId,
        {
          coordinatorThreadId: coordRun,
          memberThreadIds: [coordRun, wRun1, wRun2, wIdle1],
          needsYouThreadIds: [],
        },
      ],
      [
        hubNeedsYouId,
        {
          coordinatorThreadId: coordWait,
          memberThreadIds: [coordWait, wWaitApproval, wIdle1],
          needsYouThreadIds: [wWaitSummary],
        },
      ],
      [
        hubCombinedId,
        {
          coordinatorThreadId: coordCombined,
          memberThreadIds: [coordCombined, wRun1, wBoth, wWaitApproval, wIdle1, wArchived],
          needsYouThreadIds: [coordCombined, wBoth, wArchived],
        },
      ],
    ]);

    const rows = buildSidebarOrchestratorRows({
      mates: [mateIdle],
      groupProjects: [
        { id: hubRunningId, name: "Runner" },
        { id: hubNeedsYouId, name: "Reviewer" },
        { id: hubCombinedId, name: "Combined" },
      ],
      hubSummariesByProjectId: summaries,
      activeThreadId: null,
      threadsById,
    });

    expect(
      rows.map((r) => ({
        id: r.id,
        threadCount: r.threadCount,
        activeThreadCount: r.activeThreadCount,
        runningThreadCount: r.runningThreadCount,
        needsYouThreadCount: r.needsYouThreadCount,
        needsYou: r.needsYou,
      })),
    ).toEqual([
      {
        id: mateIdle.id,
        threadCount: 3,
        activeThreadCount: 0,
        runningThreadCount: 0,
        needsYouThreadCount: 0,
        needsYou: false,
      },
      {
        id: hubRunningId,
        threadCount: 3,
        activeThreadCount: 2,
        runningThreadCount: 2,
        needsYouThreadCount: 0,
        needsYou: false,
      },
      {
        id: hubNeedsYouId,
        threadCount: 2,
        activeThreadCount: 2,
        runningThreadCount: 0,
        needsYouThreadCount: 2,
        needsYou: true,
      },
      {
        id: hubCombinedId,
        threadCount: 4,
        activeThreadCount: 3,
        runningThreadCount: 1,
        needsYouThreadCount: 2,
        needsYou: true,
      },
    ]);
  });

  it("marks mates active via activeMateId or threadId and falls back for unnamed or unconfigured hubs", () => {
    const mate = makeMate({ id: "mate-main", name: "SynMate", kind: "main", status: "idle" });
    const namedFromCoordId = "hub-named" as ProjectId;
    const unconfiguredHubId = "hub-unconfigured" as ProjectId;

    const summaries = new Map<ProjectId, SidebarHubSummaryInput>([
      [
        mate.id,
        {
          coordinatorThreadId: mate.threadId,
          memberThreadIds: [mate.threadId, "worker-1" as ThreadId],
          needsYouCount: 1,
        },
      ],
      [
        namedFromCoordId,
        {
          coordinatorThreadId: "coord-named" as ThreadId,
          coordinatorName: "Release Coordinator",
        },
      ],
    ]);

    const rows = buildSidebarOrchestratorRows({
      mates: [mate],
      groupProjects: [
        { id: namedFromCoordId, name: "   " },
        { id: unconfiguredHubId, name: "" },
      ],
      hubSummariesByProjectId: summaries,
      activeThreadId: null,
      activeMateId: mate.id,
    });

    expect(
      rows.map((r) => ({
        id: r.id,
        name: r.name,
        coordinatorThreadId: r.coordinatorThreadId,
        active: r.active,
        needsYou: r.needsYou,
        threadCount: r.threadCount,
        activeThreadCount: r.activeThreadCount,
      })),
    ).toEqual([
      {
        id: mate.id,
        name: "SynMate",
        coordinatorThreadId: mate.threadId,
        active: true,
        needsYou: true,
        threadCount: 1,
        activeThreadCount: 1,
      },
      {
        id: namedFromCoordId,
        name: "Release Coordinator",
        coordinatorThreadId: "coord-named",
        active: false,
        needsYou: false,
        threadCount: 0,
        activeThreadCount: 0,
      },
      {
        id: unconfiguredHubId,
        name: "Hub",
        coordinatorThreadId: null,
        active: false,
        needsYou: false,
        threadCount: 0,
        activeThreadCount: 0,
      },
    ]);
  });
});
