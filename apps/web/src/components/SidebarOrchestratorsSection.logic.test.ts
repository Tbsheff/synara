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
        needsYou: r.needsYou,
        threadCount: r.threadCount,
      })),
    ).toEqual([
      { id: "mate-main", kind: "mate", active: false, needsYou: false, threadCount: 0 },
      { id: "mate-leo", kind: "mate", active: false, needsYou: true, threadCount: 0 },
      { id: "hub-1", kind: "hub", active: true, needsYou: false, threadCount: 2 },
    ]);
  });
});
