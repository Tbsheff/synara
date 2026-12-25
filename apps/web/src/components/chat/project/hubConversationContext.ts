import type { HubWorkItem, ProjectId, ThreadId } from "@synara/contracts";
import { createContext } from "react";

export interface HubConversation {
  readonly threadId: ThreadId;
  readonly projectId: ProjectId;
  readonly workItems: readonly HubWorkItem[];
  readonly onOpenThread: (threadId: ThreadId) => void;
}

export const HubConversationContext = createContext<HubConversation | null>(null);
