import type { MessageId } from "@synara/contracts";
import { type ComponentProps, useMemo } from "react";

import ChatMarkdown from "~/components/ChatMarkdown";
import { useTranslation } from "~/i18n";
import { ArcTextShimmer } from "../arc/ArcTextShimmer";
import { hasHubCardFence, splitHubCardSegments } from "./hubCards.logic";
import { HubSetupCard } from "./HubSetupCard";
import { SuggestedThreadsCard } from "./SuggestedThreadsCard";

export function HubAssistantMarkdown({
  sourceMessageId,
  enabled,
  ...markdown
}: ComponentProps<typeof ChatMarkdown> & {
  readonly sourceMessageId: MessageId;
  readonly enabled: boolean;
}) {
  if (!enabled || !hasHubCardFence(markdown.text)) return <ChatMarkdown {...markdown} />;
  return <HubCardSegments sourceMessageId={sourceMessageId} {...markdown} />;
}

function HubCardSegments({
  sourceMessageId,
  ...markdown
}: ComponentProps<typeof ChatMarkdown> & { readonly sourceMessageId: MessageId }) {
  const { t } = useTranslation();
  const isStreaming = markdown.isStreaming === true;
  const segments = useMemo(
    () => splitHubCardSegments(markdown.text, isStreaming),
    [markdown.text, isStreaming],
  );
  return segments.map((segment, index) => {
    switch (segment.kind) {
      case "markdown":
        return (
          <ChatMarkdown
            key={`text:${index}`}
            {...markdown}
            text={segment.text}
            messageId={`${markdown.messageId ?? sourceMessageId}:part:${index}`}
            {...(markdown.findQuery ? { findActiveRange: null } : {})}
          />
        );
      case "pending":
        return (
          <div key="pending" role="status" className="py-2">
            <ArcTextShimmer>{t("workspace:hubPreparingCard")}</ArcTextShimmer>
          </div>
        );
      case "suggested-threads":
        return (
          <SuggestedThreadsCard
            key={`${segment.key}:${index}`}
            sourceMessageId={sourceMessageId}
            cardKey={segment.key}
            card={segment.card}
            settled={!isStreaming}
          />
        );
      case "setup":
        return (
          <HubSetupCard
            key={`${segment.key}:${index}`}
            sourceMessageId={sourceMessageId}
            cardKey={segment.key}
            card={segment.card}
            settled={!isStreaming}
          />
        );
    }
  });
}
