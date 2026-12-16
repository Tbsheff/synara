import type { Mate, ProjectId, ThreadId } from "@synara/contracts";
import { describe, expect, it } from "vitest";

import {
  buildSidebarOrchestratorRows,
  type SidebarHubSummaryInput,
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
      })),
    ).toEqual([
      {
        id: "mate-main",
        kind: "mate",
        active: false,
        working: false,
        needsYou: false,
        threadCount: 0,
      },
      {
        id: "mate-leo",
        kind: "mate",
        active: false,
        working: false,
        needsYou: true,
        threadCount: 0,
      },
      {
        id: "hub-1",
        kind: "hub",
        active: true,
        working: false,
        needsYou: false,
        threadCount: 2,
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
      }),
      expect.objectContaining({
        id: hubId,
        working: true,
        needsYou: true,
        threadCount: 1,
        coordinatorIcon: "brain",
        coordinatorColor: "violet",
      }),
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
      })),
    ).toEqual([
      {
        id: mate.id,
        name: "SynMate",
        coordinatorThreadId: mate.threadId,
        active: true,
        needsYou: true,
        threadCount: 1,
      },
      {
        id: namedFromCoordId,
        name: "Release Coordinator",
        coordinatorThreadId: "coord-named",
        active: false,
        needsYou: false,
        threadCount: 0,
      },
      {
        id: unconfiguredHubId,
        name: "Hub",
        coordinatorThreadId: null,
        active: false,
        needsYou: false,
        threadCount: 0,
      },
    ]);
  });
});
