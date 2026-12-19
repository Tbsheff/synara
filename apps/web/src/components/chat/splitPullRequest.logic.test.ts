import { ProjectId, ThreadId } from "@synara/contracts";
import { describe, expect, it } from "vitest";

import {
  createDefaultRightDockState,
  openPaneInState,
  type RightDockThreadState,
} from "../../rightDockStore.logic";
import type { LeafPane, Pane, SplitView } from "../../splitViewStore";
import {
  collectRightOverlayCoveredIds,
  collectSplitPullRequestHostThreadIds,
  resolveActivePullRequestPane,
  resolveActiveSplitPullRequestHostThreadId,
} from "./splitPullRequest.logic";

const PROJECT_ID = ProjectId.makeUnsafe("project-1");
const LEFT_THREAD = ThreadId.makeUnsafe("thread-left");
const RIGHT_THREAD = ThreadId.makeUnsafe("thread-right");
const THIRD_THREAD = ThreadId.makeUnsafe("thread-third");

function leaf(id: string, threadId: ThreadId | null): LeafPane {
  return {
    kind: "leaf",
    id,
    threadId,
    panel: {
      panel: null,
      diffTurnId: null,
      diffFilePath: null,
      hasOpenedPanel: false,
      lastOpenPanel: "browser",
    },
  };
}

function makeSplitView(root: Pane, focusedPaneId: string, sourceThreadId = LEFT_THREAD): SplitView {
  return {
    id: "split-1",
    sourceThreadId,
    ownerProjectId: PROJECT_ID,
    root,
    focusedPaneId,
    createdAt: "2026-12-18T00:00:00.000Z",
    updatedAt: "2026-12-18T00:00:00.000Z",
  };
}

function openPullRequestState(number: number, open = true): RightDockThreadState {
  const opened = openPaneInState(createDefaultRightDockState(), {
    paneId: `pr-${number}`,
    kind: "pullRequest",
    pullRequestRepository: "enzo-health/bonaparte",
    pullRequestNumber: number,
    pullRequestInitialTab: "summary",
  });
  return { ...opened, open };
}

describe("splitPullRequest.logic", () => {
  it("returns the active pullRequest pane only when the dock is open and active", () => {
    const openPr = openPullRequestState(19566, true);
    expect(resolveActivePullRequestPane(openPr)?.pullRequestNumber).toBe(19566);

    const closedPr = openPullRequestState(19566, false);
    expect(resolveActivePullRequestPane(closedPr)).toBeNull();

    const diffActive = openPaneInState(openPr, { paneId: "diff-1", kind: "diff" });
    expect(resolveActivePullRequestPane(diffActive)).toBeNull();
  });

  it("prefers the focused leaf, then source thread, then remaining leaves", () => {
    const splitView = makeSplitView(
      {
        kind: "split",
        id: "root",
        direction: "horizontal",
        ratio: 0.5,
        first: leaf("left", LEFT_THREAD),
        second: leaf("right", RIGHT_THREAD),
      },
      "right",
      LEFT_THREAD,
    );

    const bothOpen: Record<string, RightDockThreadState | undefined> = {
      [LEFT_THREAD]: openPullRequestState(19566),
      [RIGHT_THREAD]: openPullRequestState(19567),
    };
    expect(
      resolveActiveSplitPullRequestHostThreadId({ splitView, dockStateByThreadId: bothOpen }),
    ).toBe(RIGHT_THREAD);
    expect(
      collectSplitPullRequestHostThreadIds({ splitView, dockStateByThreadId: bothOpen }),
    ).toEqual([RIGHT_THREAD, LEFT_THREAD]);

    const onlyLeftOpen: Record<string, RightDockThreadState | undefined> = {
      [LEFT_THREAD]: openPullRequestState(19566),
    };
    expect(
      resolveActiveSplitPullRequestHostThreadId({ splitView, dockStateByThreadId: onlyLeftOpen }),
    ).toBe(LEFT_THREAD);
  });

  it("collects all right-side leaves and nested splits for horizontal root splits only", () => {
    const horizontalNested: Pane = {
      kind: "split",
      id: "root",
      direction: "horizontal",
      ratio: 0.5,
      first: leaf("left", LEFT_THREAD),
      second: {
        kind: "split",
        id: "right-vertical",
        direction: "vertical",
        ratio: 0.5,
        first: leaf("right-top", RIGHT_THREAD),
        second: leaf("right-bottom", THIRD_THREAD),
      },
    };
    const covered = collectRightOverlayCoveredIds(horizontalNested);
    expect(covered).not.toBeNull();
    expect([...covered!.leafIds]).toEqual(["right-top", "right-bottom"]);
    expect([...covered!.splitIds]).toEqual(["right-vertical"]);

    const verticalRoot: Pane = {
      kind: "split",
      id: "root",
      direction: "vertical",
      ratio: 0.5,
      first: leaf("top", LEFT_THREAD),
      second: leaf("bottom", RIGHT_THREAD),
    };
    expect(collectRightOverlayCoveredIds(verticalRoot)).toBeNull();
  });
});
