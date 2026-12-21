import type { ThreadId } from "@synara/contracts";
import { createContext, type ReactNode } from "react";

export const InlineVisualEmbedContext = createContext<((visualId: string) => ReactNode) | null>(
  null,
);

export interface InlineVisualContextActions {
  readonly threadId?: ThreadId | undefined;
  readonly cwd: string | undefined;
  readonly onSendChoice?: ((message: string) => void) | undefined;
  readonly onOpenThread?: ((threadId: ThreadId) => void) | undefined;
}

export const InlineVisualActionsContext = createContext<InlineVisualContextActions | null>(null);

export const InsideInlineVisualContext = createContext<boolean>(false);
