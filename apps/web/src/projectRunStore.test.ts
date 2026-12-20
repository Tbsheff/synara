import { ProjectId, type ProjectDevServer } from "@synara/contracts";
import { afterEach, describe, expect, it } from "vitest";

import { useProjectRunStore } from "./projectRunStore";

function makeServer(id: string, overrides: Partial<ProjectDevServer> = {}): ProjectDevServer {
  return {
    projectId: ProjectId.makeUnsafe(id),
    command: "bun run dev",
    cwd: `/repo/${id}`,
    pid: 42,
    startedAt: "2026-12-19T00:00:00.000Z",
    status: "running",
    ...overrides,
  };
}

afterEach(() => {
  useProjectRunStore.setState(useProjectRunStore.getInitialState(), true);
});

describe("useProjectRunStore.beginSeed", () => {
  it("preserves a newer live upsert when an older empty seed resolves", () => {
    const store = useProjectRunStore.getState();
    const seed = store.beginSeed();

    const liveRun = makeServer("project-live", { pid: 99 });
    store.upsertRun(liveRun);

    seed.apply([]);

    expect(useProjectRunStore.getState().runsByProjectId).toEqual({
      [liveRun.projectId]: liveRun,
    });
  });

  it("merges untouched seeded runs with live upserts and does not resurrect live removals", () => {
    const store = useProjectRunStore.getState();
    const seed = store.beginSeed();

    const existingRun = makeServer("project-existing", { pid: 10 });
    const addedRun = makeServer("project-added", { pid: 20 });
    const removedRun = makeServer("project-removed", { pid: 30 });

    store.upsertRun(addedRun);
    store.removeRun(removedRun.projectId);

    seed.apply([existingRun, removedRun]);

    expect(useProjectRunStore.getState().runsByProjectId).toEqual({
      [existingRun.projectId]: existingRun,
      [addedRun.projectId]: addedRun,
    });
  });

  it("drops an older seed when a newer full snapshot replaces the store", () => {
    const store = useProjectRunStore.getState();
    const seed = store.beginSeed();

    const snapshotRun = makeServer("project-snapshot", { pid: 77 });
    store.replaceAll([snapshotRun]);

    seed.apply([makeServer("project-stale", { pid: 11 })]);

    expect(useProjectRunStore.getState().runsByProjectId).toEqual({
      [snapshotRun.projectId]: snapshotRun,
    });
  });

  it("cancels cleanly without altering state", () => {
    const store = useProjectRunStore.getState();
    const seed = store.beginSeed();
    seed.cancel();
    seed.apply([makeServer("project-late")]);
    expect(useProjectRunStore.getState().runsByProjectId).toEqual({});
  });
});
