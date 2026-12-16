import { useMemo } from "react";
import { useShallow } from "zustand/react/shallow";

import { MATES_ON } from "~/betaFeatures";
import type { WorkspaceMateSummary } from "~/lib/hosts/workspaceFrame";
import { useStore } from "~/store";
import type { AppState } from "~/storeState";

import { latestMateActivityAt, latestMatePreview } from "./matePreview.logic";
import { isMateUnread, latestMateReplyAt } from "./mateUnread.logic";
import { delegationBrief } from "./matesState.logic";
import { useMatesLiveSync, useMatesStore } from "./matesStore";

const EMPTY_MATE_SLICES: readonly unknown[] = [];

export function useFrameMateSummaries(): readonly WorkspaceMateSummary[] | undefined {
  useMatesLiveSync();
  const status = useMatesStore((store) => store.status);
  const data = useMatesStore((store) => store.data);
  const active = MATES_ON && status === "ready" && data.mates.length > 0;
  const mateThreadIds = useMemo(
    () => (active ? data.mates.map((mate) => mate.threadId) : []),
    [active, data.mates],
  );
  const mateSlices = useStore(
    useShallow((state) => {
      if (!active) return EMPTY_MATE_SLICES;
      const slices: unknown[] = [];
      for (const threadId of mateThreadIds) {
        slices.push(
          state.messageIdsByThreadId?.[threadId],
          state.messageByThreadId?.[threadId],
          state.threadTurnStateById?.[threadId],
          state.sidebarThreadSummaryById[threadId],
        );
      }
      return slices;
    }),
  );
  return useMemo(() => {
    if (!MATES_ON || status !== "ready") return undefined;
    if (data.mates.length === 0) return [];
    const storeState = useStore.getState();
    const state = {
      messageIdsByThreadId: storeState.messageIdsByThreadId,
      messageByThreadId: storeState.messageByThreadId,
      threadTurnStateById: storeState.threadTurnStateById,
      sidebarThreadSummaryById: storeState.sidebarThreadSummaryById,
    } as AppState;
    const briefOf = (id: string) => delegationBrief(data.delegations, id);
    return data.mates.map((mate) => ({
      id: mate.id,
      kind: mate.kind,
      name: mate.name,
      role: mate.role,
      mascot: mate.mascot,
      pinned: mate.pinned,
      threadId: mate.threadId,
      status: mate.status,
      unread: data.messageState ? isMateUnread(mate, latestMateReplyAt(state, mate)) : false,
      preview: latestMatePreview(state, mate.threadId, briefOf)?.text ?? null,
      activityAt: latestMateActivityAt(state, mate, briefOf),
    }));
  }, [data, mateSlices, status]);
}
