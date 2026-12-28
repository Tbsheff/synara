import type { MessageId, OrchestrationThreadPullRequest, ThreadId } from "@synara/contracts";
import { createContext, useContext } from "react";

import type { HubThreadCoordinatorGroup } from "./HubThreadTranscript.logic";

export interface HubThreadTranscript {
  readonly threadId: ThreadId;
  readonly coordinatorGroups: ReadonlyMap<MessageId, HubThreadCoordinatorGroup>;
  readonly onViewCoordinator: () => void;
}

export interface HubThreadPullRequests {
  readonly pullRequests: readonly OrchestrationThreadPullRequest[];
  readonly dismissibleUrls: ReadonlySet<string>;
  readonly onOpen?: ((url: string) => void) | undefined;
  readonly onDismiss: (url: string) => void;
}

export const HubThreadTranscriptContext = createContext<HubThreadTranscript | null>(null);
export const HubThreadPullRequestsContext = createContext<HubThreadPullRequests | null>(null);

export function useHubThreadTranscript(
  threadId: string | null | undefined,
): HubThreadTranscript | null {
  const transcript = useContext(HubThreadTranscriptContext);
  return transcript?.threadId === threadId ? transcript : null;
}
