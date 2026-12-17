import { ProjectId, ThreadId, TurnId } from "@synara/contracts";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { runComposerSendOnce } from "../lib/composerSendOwnership";
import { useStore } from "../store";
import type { SidebarThreadSummary } from "../types";
import { getActiveWorktreeComposerSendThreadIds } from "./useWorktreeComposerSendThreadIds";

function createDeferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

function makeSummary(
  id: ThreadId,
  overrides: Partial<SidebarThreadSummary> = {},
): SidebarThreadSummary {
  return {
    id,
    projectId: ProjectId.makeUnsafe("project-1"),
    title: "Thread",
    envMode: "local",
    branch: null,
    worktreePath: null,
    createdAt: "2026-03-04T12:00:00.000Z",
    updatedAt: "2026-03-04T12:00:00.000Z",
    session: null,
    latestTurn: null,
    hasPendingApprovals: false,
    hasPendingUserInput: false,
    hasLiveTailWork: false,
    ...overrides,
  } as SidebarThreadSummary;
}

describe("getActiveWorktreeComposerSendThreadIds", () => {
  beforeEach(() => {
    useStore.setState(useStore.getInitialState(), true);
  });

  afterEach(() => {
    useStore.setState(useStore.getInitialState(), true);
  });

  it("keeps the same empty Set reference for sends on existing or local threads", async () => {
    const localThreadId = ThreadId.makeUnsafe("thread-local-send");
    const existingWorktreeThreadId = ThreadId.makeUnsafe("thread-existing-wt");
    useStore.setState({
      sidebarThreadSummaryById: {
        [localThreadId]: makeSummary(localThreadId, { envMode: "local" }),
        [existingWorktreeThreadId]: makeSummary(existingWorktreeThreadId, {
          envMode: "worktree",
          latestTurn: {
            turnId: TurnId.makeUnsafe("turn-1"),
            state: "completed",
            requestedAt: "2026-03-04T12:00:00.000Z",
            startedAt: "2026-03-04T12:00:00.000Z",
            completedAt: "2026-03-04T12:00:05.000Z",
            assistantMessageId: null,
          },
        }),
      },
    });

    const before = getActiveWorktreeComposerSendThreadIds();
    expect(before.size).toBe(0);

    const localDeferred = createDeferred<boolean>();
    const localPromise = runComposerSendOnce(localThreadId, () => localDeferred.promise);
    expect(getActiveWorktreeComposerSendThreadIds()).toBe(before);
    localDeferred.resolve(true);
    await localPromise;

    const wtDeferred = createDeferred<boolean>();
    const wtPromise = runComposerSendOnce(existingWorktreeThreadId, () => wtDeferred.promise);
    expect(getActiveWorktreeComposerSendThreadIds()).toBe(before);
    wtDeferred.resolve(true);
    await wtPromise;
  });

  it("includes fresh worktree threads with no turn or session yet", async () => {
    const freshWorktreeThreadId = ThreadId.makeUnsafe("thread-fresh-wt");
    useStore.setState({
      sidebarThreadSummaryById: {
        [freshWorktreeThreadId]: makeSummary(freshWorktreeThreadId, {
          envMode: "worktree",
          latestTurn: null,
          session: null,
        }),
      },
    });

    const deferred = createDeferred<boolean>();
    const promise = runComposerSendOnce(freshWorktreeThreadId, () => deferred.promise);

    expect(getActiveWorktreeComposerSendThreadIds().has(freshWorktreeThreadId)).toBe(true);
    deferred.resolve(true);
    await promise;
    expect(getActiveWorktreeComposerSendThreadIds().size).toBe(0);
  });
});
