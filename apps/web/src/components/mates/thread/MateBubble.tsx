import type { InlineVisualActivityPayload, ThreadId } from "@synara/contracts";
import { useNavigate } from "@tanstack/react-router";
import { useCallback, useContext, useMemo } from "react";

import { useAppSettings } from "~/appSettings";
import { useStableValue } from "~/hooks/useStableValue";
import { getAppTypographyScale } from "~/lib/appTypography";
import type { ChatAttachment } from "~/types";

import { ArtifactTurnCard } from "../../artifacts/ArtifactTurnCard";
import { CHAT_BUBBLE_CHROME_CLASS_NAME } from "../../chat/chatTypography";
import {
  InlineVisualActionsContext,
  InlineVisualEmbedContext,
  type InlineVisualContextActions,
} from "../../chat/inlineVisualEmbedContext";
import { UserMessageCollapsibleText } from "../../chat/UserMessageCollapsibleText";
import type { ExpandedImagePreview } from "../../chat/ExpandedImagePreview";
import { useOpenThreadLink } from "./chatLinks";
import { ChatText } from "./ChatText";
import { ReplyImageRow } from "./ReplyImageRow";
import { splitReplyImages, type ReplyImage } from "./replyImages";

const NO_TOGGLE = () => {};
const NO_IMAGES: readonly ReplyImage[] = [];

function sameImages(previous: readonly ReplyImage[], next: readonly ReplyImage[]): boolean {
  return (
    previous.length === next.length &&
    previous.every((image, index) => {
      const other = next[index]!;
      return (
        image.key === other.key &&
        image.src === other.src &&
        image.label === other.label &&
        image.kind === other.kind &&
        image.attachmentId === other.attachmentId &&
        image.thumbnailSrc === other.thumbnailSrc
      );
    })
  );
}

export function MateArtifactCard({
  threadId,
  visual,
}: {
  readonly threadId: ThreadId;
  readonly visual: InlineVisualActivityPayload;
}) {
  const navigate = useNavigate();
  if (!visual.artifactId) return null;
  return (
    <ArtifactTurnCard
      threadId={threadId}
      visual={visual}
      artifactId={visual.artifactId}
      onOpenPane={() => void navigate({ to: "/$threadId", params: { threadId }, search: {} })}
    />
  );
}

export function MateBubble({
  text,
  artifacts,
  threadId = null,
  messageId,
  cwd,
  streaming = false,
  attachments,
  onExpandImage,
  onSendChoice,
  onOpenThread,
}: {
  readonly text: string;
  readonly artifacts?: readonly InlineVisualActivityPayload[] | undefined;
  readonly threadId?: ThreadId | null;
  readonly messageId?: string | null | undefined;
  readonly cwd?: string | undefined;
  readonly streaming?: boolean;
  readonly attachments?: readonly ChatAttachment[] | undefined;
  readonly onExpandImage?: ((preview: ExpandedImagePreview) => void) | undefined;
  readonly onSendChoice?: ((message: string) => void) | undefined;
  readonly onOpenThread?: ((threadId: ThreadId) => void) | undefined;
}) {
  const { settings } = useAppSettings();
  const inheritedActions = useContext(InlineVisualActionsContext);
  const defaultOpenThread = useOpenThreadLink();
  const resolvedCwd = cwd ?? inheritedActions?.cwd;
  const resolvedOnSendChoice = onSendChoice ?? inheritedActions?.onSendChoice;
  const resolvedOnOpenThread = onOpenThread ?? inheritedActions?.onOpenThread ?? defaultOpenThread;
  const inlineVisualActions = useMemo<InlineVisualContextActions>(
    () => ({
      threadId: threadId ?? inheritedActions?.threadId,
      cwd: resolvedCwd,
      onSendChoice: resolvedOnSendChoice,
      onOpenThread: resolvedOnOpenThread,
    }),
    [threadId, inheritedActions?.threadId, resolvedCwd, resolvedOnOpenThread, resolvedOnSendChoice],
  );
  const split = useMemo(
    () => (onExpandImage && threadId ? splitReplyImages(text, attachments) : null),
    [attachments, onExpandImage, text, threadId],
  );
  const words = split?.text ?? text;
  const images = useStableValue(split?.images ?? NO_IMAGES, sameImages);
  const lineHeightPx = getAppTypographyScale(settings.chatFontSizePx).chatPx * 1.38;
  const bubble =
    images.length === 0 || words.trim() ? (
      <UserMessageCollapsibleText
        bubble={{ className: `bubble bubble--mate ${CHAT_BUBBLE_CHROME_CLASS_NAME}` }}
        collapsible={false}
        text={words}
        expanded
        lineHeightPx={lineHeightPx}
        onToggle={NO_TOGGLE}
      >
        <ChatText
          text={words}
          threadId={threadId}
          messageId={messageId}
          cwd={resolvedCwd}
          streaming={streaming}
          onOpenThread={resolvedOnOpenThread}
        />
      </UserMessageCollapsibleText>
    ) : null;
  const renderArtifact = useCallback(
    (id: string) => {
      const visual = artifacts?.find((item) => item.visualId === id);
      return visual && threadId ? <MateArtifactCard visual={visual} threadId={threadId} /> : null;
    },
    [artifacts, threadId],
  );
  const embeddedReply = artifacts ? (
    <InlineVisualEmbedContext.Provider value={renderArtifact}>
      {bubble}
    </InlineVisualEmbedContext.Provider>
  ) : (
    bubble
  );
  const reply = (
    <InlineVisualActionsContext.Provider value={inlineVisualActions}>
      {embeddedReply}
    </InlineVisualActionsContext.Provider>
  );
  if (images.length === 0 || !threadId || !onExpandImage) return reply;
  return (
    <div className="mate-stack">
      {reply}
      <ReplyImageRow images={images} threadId={threadId} onExpandImage={onExpandImage} />
    </div>
  );
}
