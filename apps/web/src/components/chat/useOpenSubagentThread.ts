import type { ThreadId } from "@synara/contracts";
import { useNavigate } from "@tanstack/react-router";
import { startTransition, useCallback } from "react";

import { stripDiffSearchParams } from "../../diffRouteSearch";
import { selectRightDockState, useRightDockStore } from "../../rightDockStore";
import { useStore } from "../../store";
import { resolveSplitViewThreadIds, useSplitViewStore } from "../../splitViewStore";
import { resolveSubagentOpenPlan, type SubagentOpenPlan } from "./openSubagentThread.logic";
import { resolveActivePullRequestPane } from "./splitPullRequest.logic";

function dismissPullRequestPanes(threadIds: readonly ThreadId[]): void {
  const store = useRightDockStore.getState();
  for (const threadId of threadIds) {
    const activePullRequest = resolveActivePullRequestPane(
      selectRightDockState(threadId)(useRightDockStore.getState()),
    );
    if (!activePullRequest) continue;
    store.closePane(threadId, activePullRequest.id);
    store.setDockOpen(threadId, false);
  }
}

export function useOpenSubagentThread(input: {
  hostThreadId: ThreadId | null;
  hubMemberIds?: ReadonlySet<ThreadId> | undefined;
  splitViewId: string | null;
  onNavigate?: ((threadId: ThreadId) => void) | undefined;
}): (threadId: ThreadId) => SubagentOpenPlan["kind"] {
  const navigate = useNavigate();
  const { hubMemberIds, hostThreadId, splitViewId: routeSplitViewId, onNavigate } = input;

  return useCallback(
    (threadId: ThreadId) => {
      const splitStore = useSplitViewStore.getState();
      const splitView = routeSplitViewId
        ? (splitStore.splitViewsById[routeSplitViewId] ?? null)
        : null;
      const shells = useStore.getState().threadShellById;
      const plan = resolveSubagentOpenPlan({
        targetThreadId: threadId,
        hubMemberIds,
        hostThreadId,
        splitView,
        readThread: (id) => {
          const shell = shells?.[id];
          return shell
            ? {
                parentThreadId: shell.parentThreadId ?? null,
                sourceThreadId: shell.sourceThreadId ?? null,
                projectId: shell.projectId,
              }
            : null;
        },
      });

      const showInSplit = (splitViewId: string, replace: boolean) =>
        startTransition(() => {
          void navigate({
            to: "/$threadId",
            params: { threadId: plan.threadId },
            replace,
            search: (previous) => ({ ...stripDiffSearchParams(previous), splitViewId }),
          });
        });

      switch (plan.kind) {
        case "navigate":
          if (onNavigate) {
            onNavigate(plan.threadId);
            return plan.kind;
          }
          void navigate({
            to: "/$threadId",
            params: { threadId: plan.threadId },
            search: (previous) => stripDiffSearchParams(previous),
          });
          return plan.kind;
        case "focus-pane":
          if (splitView) {
            dismissPullRequestPanes(resolveSplitViewThreadIds(splitView));
          }
          splitStore.setFocusedPane(plan.splitViewId, plan.paneId);
          showInSplit(plan.splitViewId, true);
          return plan.kind;
        case "replace-pane":
          if (splitView) {
            dismissPullRequestPanes(resolveSplitViewThreadIds(splitView));
          }
          splitStore.replacePaneThread(plan.splitViewId, plan.paneId, plan.threadId);
          splitStore.setPanePanelState(plan.splitViewId, plan.paneId, {
            diffTurnId: null,
            diffFilePath: null,
          });
          splitStore.setFocusedPane(plan.splitViewId, plan.paneId);
          showInSplit(plan.splitViewId, true);
          return plan.kind;
        case "split-pane":
          if (
            !splitStore.dropThreadOnPane({
              splitViewId: plan.splitViewId,
              targetPaneId: plan.paneId,
              direction: plan.direction,
              side: "second",
              threadId: plan.threadId,
            })
          ) {
            return plan.kind;
          }
          if (splitView) {
            dismissPullRequestPanes(resolveSplitViewThreadIds(splitView));
          }
          showInSplit(plan.splitViewId, true);
          return plan.kind;
        case "create-split": {
          dismissPullRequestPanes([plan.sourceThreadId, plan.threadId]);
          const splitViewId = splitStore.createFromDrop({
            sourceThreadId: plan.sourceThreadId,
            ownerProjectId: plan.ownerProjectId,
            droppedThreadId: plan.threadId,
            direction: "horizontal",
            side: "second",
          });
          showInSplit(splitViewId, false);
          return plan.kind;
        }
      }
    },
    [hubMemberIds, hostThreadId, navigate, onNavigate, routeSplitViewId],
  );
}
