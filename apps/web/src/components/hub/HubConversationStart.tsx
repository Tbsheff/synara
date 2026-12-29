import type { MessageId } from "@synara/contracts";
import { createContext, type ReactNode, useContext } from "react";

import { useTranslation } from "~/i18n";

export interface HubConversationStart {
  readonly messageId: MessageId | null;
  readonly actions: ReactNode;
}

export const HubConversationStartContext = createContext<HubConversationStart | null>(null);

export const HubConversationEmptyContext = createContext<ReactNode>(null);

export function HubConversationEmptyState() {
  return useContext(HubConversationEmptyContext);
}

export function HubConversationStartActions({ messageId }: { readonly messageId: MessageId }) {
  const start = useContext(HubConversationStartContext);
  return start !== null && start.messageId === messageId ? start.actions : null;
}

export function HubConversationBlankStart() {
  const { t } = useTranslation();
  const start = useContext(HubConversationStartContext);
  return (
    <div className="hub-transcript-row" data-hub-start>
      <p className="hub-transcript-text">
        {t(start?.actions ? "workspace:hubStartGreeting" : "workspace:hubEmptyThreadsHint")}
      </p>
      {start?.actions}
    </div>
  );
}
