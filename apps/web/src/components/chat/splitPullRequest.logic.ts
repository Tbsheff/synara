import type { ThreadId } from "@synara/contracts";

import {
  resolveActivePane,
  type RightDockPane,
  type RightDockThreadState,
} from "../../rightDockStore.logic";
import { collectLeaves, findLeafPaneById } from "../../splitView.logic";
import type { Pane, PaneId, SplitView } from "../../splitViewStore";

export function resolveActivePullRequestPane(
  state: RightDockThreadState | undefined,
): RightDockPane | null {
  if (!state) {
    return null;
  }
  const active = resolveActivePane(state);
  return active?.kind === "pullRequest" ? active : null;
}

function orderedSplitThreadIds(splitView: SplitView): ThreadId[] {
  const ordered: ThreadId[] = [];
  const seen = new Set<ThreadId>();
  const push = (threadId: ThreadId | null | undefined) => {
    if (!threadId || seen.has(threadId)) {
      return;
    }
    seen.add(threadId);
    ordered.push(threadId);
  };

  push(findLeafPaneById(splitView.root, splitView.focusedPaneId)?.threadId);
  push(splitView.sourceThreadId);
  for (const leaf of collectLeaves(splitView.root)) {
    push(leaf.threadId);
  }
  return ordered;
}

export function resolveActiveSplitPullRequestHostThreadId(input: {
  readonly splitView: SplitView;
  readonly dockStateByThreadId: Record<string, RightDockThreadState | undefined>;
}): ThreadId | null {
  for (const threadId of orderedSplitThreadIds(input.splitView)) {
    if (resolveActivePullRequestPane(input.dockStateByThreadId[threadId]) !== null) {
      return threadId;
    }
  }
  return null;
}

export function collectSplitPullRequestHostThreadIds(input: {
  readonly splitView: SplitView;
  readonly dockStateByThreadId: Record<string, RightDockThreadState | undefined>;
}): ThreadId[] {
  return orderedSplitThreadIds(input.splitView).filter(
    (threadId) => resolveActivePullRequestPane(input.dockStateByThreadId[threadId]) !== null,
  );
}

export interface RightOverlayCoveredIds {
  readonly leafIds: ReadonlySet<PaneId>;
  readonly splitIds: ReadonlySet<PaneId>;
}

export function collectRightOverlayCoveredIds(root: Pane): RightOverlayCoveredIds | null {
  if (root.kind !== "split" || root.direction !== "horizontal") {
    return null;
  }
  const leafIds = new Set<PaneId>();
  const splitIds = new Set<PaneId>();
  const visit = (node: Pane) => {
    if (node.kind === "leaf") {
      leafIds.add(node.id);
      return;
    }
    splitIds.add(node.id);
    visit(node.first);
    visit(node.second);
  };
  visit(root.second);
  return { leafIds, splitIds };
}
