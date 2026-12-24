import type { Mate, ThreadId, TurnId } from "@synara/contracts";
import { resolveThreadWorkspaceCwd } from "@synara/shared/threadEnvironment";
import { pendingRequestInstanceKey } from "@synara/shared/threadSummary";
import {
  memo,
  useCallback,
  useMemo,
  useState,
  type CSSProperties,
  type MouseEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";

import { useAppSettings } from "~/appSettings";
import { useTranslation } from "~/i18n";
import { flashMessageRow } from "~/lib/flashMessageRow";
import { ReplyIcon, SmileIcon } from "~/lib/icons";
import { cn } from "~/lib/utils";
import { quoteOf } from "~/lib/replyQuote";
import { getAppTypographyScale } from "~/lib/appTypography";
import { foldEarlierReplies, stoppedReplyKeys, type MateThreadRow } from "~/mates/mateThread.logic";
import { reactToMessage } from "~/mates/matesActions";
import { reactionKey } from "~/mates/matesState.logic";
import { useMatesStore } from "~/mates/matesStore";
import { formatDayAwareTimestamp } from "~/timestampFormat";
import { useStore } from "~/store";
import type { ChatAttachment, ChatMessage } from "~/types";

import { MateFace } from "../MateFace";
import { useOpenTask } from "../matesNav";
import { userBubbleTint } from "../kit/mascotTones";
import { bubbleColors } from "./bubbleInk";
import { messageExtras, type ReplyView } from "./messageExtras";
import { newDividerRowKey } from "./newDivider";
import { replyTo } from "./replyStore";
import { MateArtifactCard, MateBubble } from "./MateBubble";
import {
  MessageMenu,
  QUICK_REACTIONS,
  useMessageMenu,
  type MessageMenuHandlers,
  type MessageMenuMessage,
} from "./MessageMenu";
import { ChatText } from "./ChatText";
import { useOpenThreadLink } from "./chatLinks";
import { ApprovalCard } from "./ApprovalCard";
import { QuestionCard } from "./PendingCards";
import type { HandoffStart } from "./HandoffLine";
import { MessageFromRow, MatesCard, delegationStartCard, isLineCard } from "./MatesCards";
import { TaskCard } from "./TaskCard";
import { Typing } from "./Typing";
import { Transcript, type TranscriptEdges } from "./Transcript";
import { useMateThread, type MateThread } from "./useMateThread";
import type { ChatTranscriptSlotInput } from "../../chat/chatTranscriptSlot";
import {
  buildExpandedImagePreview,
  type ExpandedImagePreview,
} from "../../chat/ExpandedImagePreview";
import {
  MESSAGE_ACTION_ICON_CLASS_NAME,
  MessageActionButton,
} from "../../chat/MessageActionButton";
import { MessageCopyButton } from "../../chat/MessageCopyButton";
import { ThreadDetailHydrationState } from "../../chat/ThreadDetailHydrationState";
import { ClaudeLoginExpiredDivider } from "../../chat/ClaudeLoginExpiredDivider";
import { ThreadErrorBanner } from "../../chat/ThreadErrorBanner";
import { TranscriptDividerRule } from "../../chat/TranscriptDividerRule";
import { UsageLimitPauseDivider } from "../../chat/UsageLimitPauseDivider";
import { CHAT_BUBBLE_CHROME_CLASS_NAME } from "../../chat/chatTypography";
import {
  InlineVisualActionsContext,
  type InlineVisualContextActions,
} from "../../chat/inlineVisualEmbedContext";
import { dispatchInlineVisualChoice } from "../../chat/inlineVisualChoiceBridge";
import { UserMessageCollapsibleText } from "../../chat/UserMessageCollapsibleText";
import { WorkerMonitorNoticePill } from "../../chat/WorkerMonitorNoticePill";
import { DisclosureChevron } from "../../ui/DisclosureChevron";
import { DisclosureRegion } from "../../ui/DisclosureRegion";
import { Popover, PopoverPopup, PopoverTrigger } from "../../ui/popover";

type ImageAttachment = Extract<ChatAttachment, { type: "image" }>;

function imagesOf(message: ChatMessage): readonly ImageAttachment[] {
  return (message.attachments ?? []).filter(
    (attachment): attachment is ImageAttachment =>
      attachment.type === "image" && Boolean(attachment.previewUrl),
  );
}

function UserBubble({
  message,
  tint,
  reply,
  quoteWho,
  onExpandImage,
}: {
  readonly message: ChatMessage;
  readonly tint: string | null;
  readonly reply: ReplyView | null;
  readonly quoteWho: string | null;
  readonly onExpandImage: (preview: ExpandedImagePreview) => void;
}) {
  const { t } = useTranslation();
  const { settings } = useAppSettings();
  const [expanded, setExpanded] = useState(false);
  const images = imagesOf(message);
  const colors = tint ? bubbleColors(tint) : null;
  const style = colors
    ? ({
        ["--bubble-tint" as string]: colors.fill,
        ["--bubble-ink" as string]: colors.ink,
      } as CSSProperties)
    : undefined;
  const lineHeightPx = getAppTypographyScale(settings.chatFontSizePx).chatPx * 1.38;
  const words = reply?.body ?? message.text;
  const bubble = words.trim() ? (
    <UserMessageCollapsibleText
      bubble={{
        className: cn(
          "bubble bubble--user",
          tint && "bubble--tinted",
          CHAT_BUBBLE_CHROME_CLASS_NAME,
        ),
        findDocumentId: message.id,
        style,
        header: reply ? <ReplyQuote reply={reply} who={quoteWho} /> : null,
      }}
      text={words}
      expanded={expanded}
      lineHeightPx={lineHeightPx}
      toggleClassName="bubble__more"
      onToggle={() => setExpanded((value) => !value)}
    >
      <ChatText
        text={words}
        tone="user"
        {...(message.mentions ? { mentions: message.mentions } : {})}
      />
    </UserMessageCollapsibleText>
  ) : null;
  if (images.length === 0) return bubble;
  return (
    <div className="user-stack">
      <div className="message-images" data-count={images.length > 1 ? "many" : "one"}>
        {images.map((image) => (
          <button
            key={image.id}
            type="button"
            className="message-image"
            aria-label={t("chat:preview", { value0: image.name })}
            title={image.name}
            onClick={() => {
              const preview = buildExpandedImagePreview(images, image.id);
              if (preview) onExpandImage(preview);
            }}
          >
            <img src={image.previewUrl} alt={image.name} />
          </button>
        ))}
      </div>
      {bubble}
    </div>
  );
}

function ReplyQuote({ reply, who }: { readonly reply: ReplyView; readonly who: string | null }) {
  const { t } = useTranslation();
  const show = () => {
    if (reply.targetId) flashMessageRow(reply.targetId);
  };
  return (
    <button
      type="button"
      className="bubble__quote"
      disabled={!reply.targetId}
      onClick={show}
      aria-label={t("mates:showQuoted")}
    >
      {who ? <span className="bubble__quote-who">{who}</span> : null}
      <span className="bubble__quote-text">{reply.quote}</span>
    </button>
  );
}

function replyToMessage(thread: MateThread["threadId"], message: MessageMenuMessage) {
  replyTo(thread, {
    messageId: message.messageId,
    who: message.who,
    quote: quoteOf(message.words),
  });
  focusComposer();
}

function ReplyButton({
  thread,
  messageId,
  who,
  words,
}: {
  readonly thread: MateThread["threadId"];
  readonly messageId: string;
  readonly who: string;
  readonly words: string;
}) {
  const { t } = useTranslation();
  return (
    <MessageActionButton
      label={t("mates:reply")}
      tooltip={t("mates:reply")}
      onClick={() => replyToMessage(thread, { messageId, who, words })}
    >
      <ReplyIcon className={MESSAGE_ACTION_ICON_CLASS_NAME} />
    </MessageActionButton>
  );
}

const NO_EMOJI: readonly string[] = [];

function ReactButton({
  onToggle,
  yours,
}: {
  readonly onToggle: (emoji: string, on: boolean) => void;
  readonly yours: readonly string[];
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <MessageActionButton label={t("mates:react")} tooltip={t("mates:react")}>
            <SmileIcon className={MESSAGE_ACTION_ICON_CLASS_NAME} />
          </MessageActionButton>
        }
      />
      <PopoverPopup side="top" tooltipStyle>
        <div role="group" aria-label={t("mates:react")} className="flex items-center gap-0.5">
          {QUICK_REACTIONS.map((emoji) => {
            const on = yours.includes(emoji);
            return (
              <button
                key={emoji}
                type="button"
                aria-pressed={on}
                aria-label={
                  on ? t("mates:takeBackReaction", { emoji }) : t("mates:reactWith", { emoji })
                }
                className={cn(
                  "inline-flex size-8 items-center justify-center rounded-md text-ui-lg leading-none outline-ring transition-colors hover:bg-accent focus-visible:outline-2",
                  on && "bg-accent",
                )}
                onClick={() => {
                  setOpen(false);
                  onToggle(emoji, !on);
                }}
              >
                {emoji}
              </button>
            );
          })}
        </div>
      </PopoverPopup>
    </Popover>
  );
}

function MateCardRow({
  children,
  close,
}: {
  readonly children: ReactNode;
  readonly close?: boolean;
}) {
  return (
    <div className={close ? "row row--group row--mate row--close" : "row row--group row--mate"}>
      <div className="mate mate--card">{children}</div>
    </div>
  );
}

function focusComposer() {
  requestAnimationFrame(() => {
    document.querySelector<HTMLElement>("[data-chat-composer-surface] [contenteditable]")?.focus();
  });
}

function Reactions({
  emoji,
  yours,
  mine,
  fill,
  onTakeBack,
}: {
  readonly emoji: readonly string[];
  readonly yours: readonly string[];
  readonly mine: boolean;
  readonly fill?: string | null;
  readonly onTakeBack: ((emoji: string) => void) | null;
}) {
  const { t } = useTranslation();
  const theirs = emoji.filter((one) => !yours.includes(one));
  if (theirs.length === 0 && yours.length === 0) return null;
  return (
    <div
      className={mine ? "reactions reactions--user" : "reactions"}
      style={fill ? ({ ["--reaction-fill" as string]: fill } as CSSProperties) : undefined}
    >
      {theirs.map((one, index) => (
        <span key={`${one}:${index}`} className="reaction">
          {one}
        </span>
      ))}
      {yours.map((one) =>
        onTakeBack ? (
          <button
            key={`yours:${one}`}
            type="button"
            className="reaction reaction--yours"
            aria-label={t("mates:takeBackReaction", { emoji: one })}
            title={t("mates:takeBackReaction", { emoji: one })}
            onClick={() => onTakeBack(one)}
          >
            {one}
          </button>
        ) : (
          <span key={`yours:${one}`} className="reaction reaction--yours">
            {one}
          </span>
        ),
      )}
    </div>
  );
}

interface Recovery {
  readonly recoverableTurnId: TurnId | null;
  readonly disabled: boolean;
  readonly onContinue: (turnId: TurnId) => Promise<boolean>;
  readonly onChangeModel: () => void;
}

type FailureMateThreadRow = Extract<MateThreadRow, { kind: "failure" }>;
type MessageMateThreadRow = Extract<MateThreadRow, { kind: "message" }>;

function FailureRow({
  row,
  thread,
  recovery,
}: {
  readonly row: FailureMateThreadRow;
  readonly thread: ThreadId;
  readonly recovery: Recovery;
}) {
  const { settings } = useAppSettings();
  const failure = row.entry.turnFailure;
  if (!failure) return null;
  const turnId = row.entry.turnId ?? null;
  const recoverable = turnId !== null && turnId === recovery.recoverableTurnId;
  return (
    <div className="row row--group failure-row">
      {failure.usageLimit ? (
        <UsageLimitPauseDivider
          provider={failure.provider}
          createdAt={row.entry.createdAt}
          cause={failure.cause}
          timestampFormat={settings.timestampFormat}
          onContinue={recoverable ? () => void recovery.onContinue(turnId) : undefined}
          continueDisabled={recovery.disabled}
        />
      ) : failure.loginExpired ? (
        <ClaudeLoginExpiredDivider
          threadId={thread}
          onContinue={recoverable ? () => void recovery.onContinue(turnId) : undefined}
          continueDisabled={recovery.disabled}
        />
      ) : (
        <ThreadErrorBanner
          title={row.entry.label}
          error={failure.message}
          {...(recoverable
            ? {
                onContinue: () => void recovery.onContinue(turnId),
                onChangeModel: recovery.onChangeModel,
              }
            : {})}
          recoveryDisabled={recovery.disabled}
        />
      )}
    </div>
  );
}

function UserMessageRow({
  row,
  mate,
  thread,
  tint,
  reply,
  mateReactions,
  yourReactions,
  react,
  takeBack,
  spacing,
  joined,
  onExpandImage,
  menu,
}: {
  readonly row: MessageMateThreadRow;
  readonly mate: Mate;
  readonly thread: MateThread["threadId"];
  readonly tint: string | null;
  readonly reply: ReplyView | null;
  readonly mateReactions: readonly string[] | null;
  readonly yourReactions: readonly string[];
  readonly react: ((emoji: string, on: boolean) => void) | null;
  readonly takeBack: ((emoji: string) => void) | null;
  readonly spacing: string;
  readonly joined: {
    readonly "data-joined-above": string | undefined;
    readonly "data-joined-below": string | undefined;
  };
  readonly onExpandImage: (preview: ExpandedImagePreview) => void;
  readonly menu: MessageMenuHandlers;
}) {
  const { t } = useTranslation();
  const messageId = row.message.id;
  const words = reply?.body ?? row.message.text;
  const hasWords = words.trim().length > 0;
  const canInteract = hasWords || react !== null;
  const quoteWho =
    reply?.fromUser === true ? t("mates:you") : reply?.fromUser === false ? mate.name : null;
  const who = t("mates:yourself");
  return (
    <div className={`${spacing} row--user`} data-message={messageId} {...joined}>
      <div className="user-turn">
        <div
          className="mate mate--reply mate--mine"
          {...(canInteract
            ? {
                onMouseDown: menu.onMouseDown,
                onContextMenu: (event: MouseEvent<HTMLElement>) =>
                  menu.open(event, { messageId, who, words }),
              }
            : {})}
        >
          {canInteract ? (
            <div className="mate__actions">
              {react ? <ReactButton onToggle={react} yours={yourReactions} /> : null}
              {hasWords ? (
                <ReplyButton thread={thread} messageId={messageId} who={who} words={words} />
              ) : null}
            </div>
          ) : null}
          <UserBubble
            message={row.message}
            tint={tint}
            reply={reply}
            quoteWho={quoteWho}
            onExpandImage={onExpandImage}
          />
        </div>
        <Reactions
          emoji={mateReactions ?? NO_EMOJI}
          yours={yourReactions}
          mine
          fill={tint ? bubbleColors(tint).fill : null}
          onTakeBack={takeBack}
        />
      </div>
    </div>
  );
}

function MateMessageRow({
  row,
  mate,
  thread,
  yourReactions,
  react,
  takeBack,
  spacing,
  joined,
  onExpandImage,
  stopped,
  menu,
}: {
  readonly row: MessageMateThreadRow;
  readonly mate: Mate;
  readonly thread: MateThread["threadId"];
  readonly yourReactions: readonly string[];
  readonly react: ((emoji: string, on: boolean) => void) | null;
  readonly takeBack: ((emoji: string) => void) | null;
  readonly spacing: string;
  readonly joined: {
    readonly "data-joined-above": string | undefined;
    readonly "data-joined-below": string | undefined;
  };
  readonly onExpandImage: (preview: ExpandedImagePreview) => void;
  readonly stopped: boolean;
  readonly menu: MessageMenuHandlers;
}) {
  const { t } = useTranslation();
  const messageId = row.message.id;
  const settled = !row.message.streaming && row.message.text.trim().length > 0;
  return (
    <div className={`${spacing} row--mate`} data-message={messageId} {...joined}>
      <div className="mate-turn">
        <div
          className="mate mate--reply"
          {...(settled
            ? {
                onMouseDown: menu.onMouseDown,
                onContextMenu: (event: MouseEvent<HTMLElement>) =>
                  menu.open(event, { messageId, who: mate.name, words: row.message.text }),
              }
            : {})}
        >
          <MateBubble
            text={row.message.text}
            artifacts={row.artifacts}
            threadId={thread}
            messageId={messageId}
            streaming={row.message.streaming}
            attachments={row.message.attachments}
            onExpandImage={onExpandImage}
          />
          {settled ? (
            <div className="mate__actions">
              <ReplyButton
                thread={thread}
                messageId={messageId}
                who={mate.name}
                words={row.message.text}
              />
              {react ? <ReactButton onToggle={react} yours={yourReactions} /> : null}
              <MessageCopyButton text={row.message.text} />
            </div>
          ) : null}
        </div>
        {stopped ? (
          <p className="mate-turn__stopped text-ui-xs text-muted-foreground">
            <span className="mate-turn__stopped-mark" aria-hidden />
            {t("mates:replyStopped")}
          </p>
        ) : null}
        <Reactions emoji={NO_EMOJI} yours={yourReactions} mine={false} onTakeBack={takeBack} />
      </div>
    </div>
  );
}

function MessageRow({
  row,
  mate,
  thread,
  tint,
  reply,
  mateReactions,
  yourReactions,
  onReact,
  onExpandImage,
  stopped,
  close,
  menu,
}: {
  readonly row: MessageMateThreadRow;
  readonly mate: Mate;
  readonly thread: MateThread["threadId"];
  readonly tint: string | null;
  readonly reply: ReplyView | null;
  readonly mateReactions: readonly string[] | null;
  readonly yourReactions: readonly string[];
  readonly onReact: ((messageId: string, emoji: string, on: boolean) => void) | null;
  readonly onExpandImage: (preview: ExpandedImagePreview) => void;
  readonly stopped: boolean;
  readonly close: boolean;
  readonly menu: MessageMenuHandlers;
}) {
  const spacing = row.groupStart ? (close ? "row row--group row--close" : "row row--group") : "row";
  const joined = {
    "data-joined-above": row.groupStart ? undefined : "",
    "data-joined-below": row.joinedBelow ? "" : undefined,
  };
  const messageId = row.message.id;
  const react = onReact ? (emoji: string, on: boolean) => onReact(messageId, emoji, on) : null;
  const takeBack = react ? (emoji: string) => react(emoji, false) : null;
  if (row.message.role === "user") {
    return (
      <UserMessageRow
        row={row}
        mate={mate}
        thread={thread}
        tint={tint}
        reply={reply}
        mateReactions={mateReactions}
        yourReactions={yourReactions}
        react={react}
        takeBack={takeBack}
        spacing={spacing}
        joined={joined}
        onExpandImage={onExpandImage}
        menu={menu}
      />
    );
  }
  return (
    <MateMessageRow
      row={row}
      mate={mate}
      thread={thread}
      yourReactions={yourReactions}
      react={react}
      takeBack={takeBack}
      spacing={spacing}
      joined={joined}
      onExpandImage={onExpandImage}
      stopped={stopped}
      menu={menu}
    />
  );
}

const Row = memo(function Row({
  row,
  mate,
  thread,
  tint,
  start,
  recovery,
  reply,
  mateReactions,
  yourReactions,
  onReact,
  onExpandImage,
  stopped,
  close,
  menu,
}: {
  readonly row: MateThreadRow;
  readonly mate: Mate;
  readonly thread: MateThread["threadId"];
  readonly tint: string | null;
  readonly start: HandoffStart | null;
  readonly recovery: Recovery;
  readonly reply: ReplyView | null;
  readonly mateReactions: readonly string[] | null;
  readonly yourReactions: readonly string[];
  readonly onReact: ((messageId: string, emoji: string, on: boolean) => void) | null;
  readonly onExpandImage: (preview: ExpandedImagePreview) => void;
  readonly stopped: boolean;
  readonly close: boolean;
  readonly menu: MessageMenuHandlers;
}) {
  const { t } = useTranslation();
  const { settings } = useAppSettings();
  const openTask = useOpenTask();
  switch (row.kind) {
    case "separator":
      return (
        <div className="separator separator--time" role="separator">
          <span className="separator__label">
            {formatDayAwareTimestamp(row.at, settings.timestampFormat, undefined, undefined, {
              today: (time) => t("mates:separatorToday", { time }),
              yesterday: (time) => t("mates:separatorYesterday", { time }),
            })}
          </span>
        </div>
      );
    case "system": {
      const notice = row.entry.synaraWorkerNotice;
      if (!notice) return null;
      return (
        <div className="row row--group row--mate">
          <div className="bubble bubble--mate worker-note">
            <WorkerMonitorNoticePill entry={row.entry} notice={notice} onOpenThread={openTask} />
          </div>
        </div>
      );
    }
    case "failure":
      return <FailureRow row={row} thread={thread} recovery={recovery} />;
    case "from":
      return (
        <MessageFromRow
          delegationId={row.delegationId}
          brief={row.brief}
          createdAt={row.at}
          start={start}
          threadId={thread}
        />
      );
    case "earlier":
      return null;
    case "approval":
      return (
        <MateCardRow close={close}>
          <ApprovalCard
            approval={row.answered.approval}
            place="chat"
            asker={mate.name}
            answer={row.answered.decision}
          />
        </MateCardRow>
      );
    case "card":
      return isLineCard(row.notice) ? (
        <MatesCard entryId={row.entryId} notice={row.notice} threadId={thread} />
      ) : (
        <MateCardRow>
          <MatesCard entryId={row.entryId} notice={row.notice} threadId={thread} />
        </MateCardRow>
      );
    case "artifact":
      return (
        <MateCardRow>
          <MateArtifactCard threadId={thread} visual={row.visual} />
        </MateCardRow>
      );
    case "task":
      return (
        <div className="row row--group row--mate">
          <TaskCard task={row.task} mate={mate} />
        </div>
      );
    case "message":
      return (
        <MessageRow
          row={row}
          mate={mate}
          thread={thread}
          tint={tint}
          reply={reply}
          mateReactions={mateReactions}
          yourReactions={yourReactions}
          onReact={onReact}
          onExpandImage={onExpandImage}
          stopped={stopped}
          close={close}
          menu={menu}
        />
      );
  }
});

function approvalSitsClose(above: MateThreadRow | null): boolean {
  return above?.kind === "approval" || above?.kind === "earlier";
}
function sitsClose(above: MateThreadRow | null, row: MateThreadRow): boolean {
  if (row.kind === "approval") return approvalSitsClose(above);
  if (row.kind !== "message" || row.message.role === "user" || above === null) return false;
  return approvalSitsClose(above) || above.kind === "from";
}

function EarlierReplies({
  count,
  open,
  onToggle,
  children,
}: {
  readonly count: number;
  readonly open: boolean;
  readonly onToggle: () => void;
  readonly children: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <div className="earlier">
      <div className="row row--group row--mate">
        <button
          type="button"
          className="earlier__toggle text-ui-xs font-medium text-muted-foreground"
          aria-expanded={open}
          onClick={onToggle}
        >
          {t("mates:earlierMessages", { count })}
          <DisclosureChevron open={open} />
        </button>
      </div>
      <DisclosureRegion open={open}>{children}</DisclosureRegion>
    </div>
  );
}

function FirstUse({ mate }: { readonly mate: Mate }) {
  const { t } = useTranslation();
  return (
    <div className="first-use">
      <MateFace mate={mate} size={72} mood="idle" />
      <h1 className="text-ui-lg font-semibold leading-tight text-foreground">{mate.name}</h1>
      <p className="text-ui-sm leading-normal text-muted-foreground">
        {mate.kind === "main" ? t("mates:firstUseMain") : mate.role || t("mates:firstUseMate")}
      </p>
    </div>
  );
}

function threadShape(rows: readonly MateThreadRow[], threadId: MateThread["threadId"]) {
  const fromIds = new Set<string>();
  for (const row of rows) {
    if (row.kind === "from") fromIds.add(row.delegationId);
  }
  const starts = new Map<string, HandoffStart>();
  const mergedCardKeys = new Set<string>();
  for (const row of rows) {
    if (row.kind !== "card") continue;
    const card = delegationStartCard(row.notice);
    if (!card?.delegationId || !fromIds.has(card.delegationId)) continue;
    starts.set(card.delegationId, { card, threadId, resolution: row.notice.resolution });
    mergedCardKeys.add(row.key);
  }
  return { starts, mergedCardKeys };
}

function newestUserMessageId(rows: readonly MateThreadRow[]): string | null {
  for (let index = rows.length - 1; index >= 0; index -= 1) {
    const row = rows[index]!;
    if (row.kind === "message" && row.message.role === "user") return row.message.id;
  }
  return null;
}

function useArrivedRows(threadId: string, rows: readonly MateThreadRow[], hydrated: boolean) {
  const [seen, setSeen] = useState<{
    readonly threadId: string;
    readonly keys: ReadonlySet<string>;
  } | null>(null);
  if (hydrated && seen?.threadId !== threadId) {
    setSeen({ threadId, keys: new Set(rows.map((row) => row.key)) });
  }
  return (key: string) => seen !== null && seen.threadId === threadId && !seen.keys.has(key);
}

function NewDivider() {
  const { t } = useTranslation();
  return (
    <div
      className="separator separator--new"
      role="separator"
      aria-label={t("mates:newDividerLabel")}
    >
      <TranscriptDividerRule className={NEW_RULE_CLASS_NAME} />
      <span className="separator__label">{t("mates:newDivider")}</span>
      <TranscriptDividerRule className={NEW_RULE_CLASS_NAME} />
    </div>
  );
}

const NEW_RULE_CLASS_NAME =
  "bg-[color:color-mix(in_srgb,var(--color-text-accent)_45%,transparent)]";

function useNewDividerKey(input: {
  readonly threadId: string;
  readonly readAtOnOpen: string | null;
  readonly rows: readonly MateThreadRow[];
  readonly entryAt: ReadonlyMap<string, string>;
  readonly hydrated: boolean;
  readonly hidden: (key: string) => boolean;
}): string | null {
  const { threadId, readAtOnOpen, rows, entryAt, hydrated, hidden } = input;
  const [placed, setPlaced] = useState<{
    readonly threadId: string;
    readonly key: string | null;
  } | null>(null);
  if (hydrated && placed?.threadId !== threadId) {
    setPlaced({ threadId, key: newDividerRowKey(rows, readAtOnOpen, entryAt, hidden) });
  }
  return placed?.threadId === threadId ? placed.key : null;
}

function useMateThreadWorkspaceCwd(threadId: MateThread["threadId"]): string | undefined {
  return useStore((state) => {
    const shell = state.threadShellById?.[threadId];
    if (!shell) return undefined;
    const project = state.projects.find((candidate) => candidate.id === shell.projectId);
    if (!project) return undefined;
    return (
      resolveThreadWorkspaceCwd({
        projectCwd: project.cwd,
        envMode: shell.envMode,
        worktreePath: shell.worktreePath,
        workingDirectory: shell.workingDirectory,
      }) ?? undefined
    );
  });
}

export function MessageList({
  mate,
  slot,
  readAtOnOpen,
  bannerTarget,
  onEdges,
}: {
  readonly mate: Mate;
  readonly readAtOnOpen: string | null;
  readonly slot: ChatTranscriptSlotInput;
  readonly bannerTarget: HTMLElement | null;
  readonly onEdges: (edges: TranscriptEdges) => void;
}) {
  const {
    rows,
    entryAt,
    answering,
    step,
    activity,
    continuing,
    runningTurnId,
    stoppedTurnIds,
    threadId,
  } = useMateThread(mate, slot.hasPendingTurn);
  const tint = userBubbleTint(mate);
  const approval = slot.pendingApprovals[0] ?? null;
  const asking = slot.pendingUserInput.input !== null;
  const { starts, mergedCardKeys } = useMemo(() => threadShape(rows, threadId), [rows, threadId]);
  const extras = useMemo(() => messageExtras(rows), [rows]);
  const shownRows = useMemo(
    () =>
      foldEarlierReplies(rows, {
        runningTurnId,
        skip: (key) => extras.reactionRowKeys.has(key),
      }),
    [extras, rows, runningTurnId],
  );
  const stoppedKeys = useMemo(() => stoppedReplyKeys(rows, stoppedTurnIds), [rows, stoppedTurnIds]);
  const [openEarlier, setOpenEarlier] = useState<ReadonlySet<string>>(() => new Set());
  const toggleEarlier = useCallback((key: string) => {
    setOpenEarlier((open) => {
      const next = new Set(open);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  }, []);
  const reactions = useMatesStore((store) => store.data.reactions);
  const canReact = useMatesStore((store) => store.data.messageState);
  const onReact = useCallback(
    (messageId: string, emoji: string, on: boolean) => {
      void reactToMessage({ threadId, messageId, emoji, on });
    },
    [threadId],
  );
  const messageMenu = useMessageMenu();
  const { recoverableTurnId, turnRecoveryDisabled, onContinueFailedTurn, onChangeRecoveryModel } =
    slot;
  const recovery = useMemo<Recovery>(
    () => ({
      recoverableTurnId,
      disabled: turnRecoveryDisabled,
      onContinue: onContinueFailedTurn,
      onChangeModel: onChangeRecoveryModel,
    }),
    [recoverableTurnId, turnRecoveryDisabled, onContinueFailedTurn, onChangeRecoveryModel],
  );
  const hydrated = slot.threadDetailHydration === "ready";
  const arrived = useArrivedRows(threadId, shownRows, hydrated);
  const hidden = (key: string) => mergedCardKeys.has(key) || extras.reactionRowKeys.has(key);
  const newKey = useNewDividerKey({
    threadId,
    readAtOnOpen,
    rows: shownRows,
    entryAt,
    hydrated,
    hidden,
  });
  const errorInRows =
    slot.threadError !== null &&
    rows.some((row) => row.kind === "failure" && row.entry.turnFailure?.cause === slot.threadError);
  const banner =
    slot.threadError && !errorInRows && bannerTarget
      ? createPortal(
          <div className="thread-banner">
            <ThreadErrorBanner
              error={slot.threadError}
              copyable={false}
              unblocking={slot.unblockingThread}
              onDismiss={slot.onDismissThreadError}
              onUnblock={slot.onUnblockThread}
            />
          </div>,
          bannerTarget,
        )
      : null;
  const openThread = useOpenThreadLink();
  const threadCwd = useMateThreadWorkspaceCwd(threadId);
  const onSendVisualChoice = useCallback(
    (message: string) => {
      dispatchInlineVisualChoice(threadId, message);
    },
    [threadId],
  );
  const inlineVisualActions = useMemo<InlineVisualContextActions>(
    () => ({
      threadId,
      cwd: threadCwd,
      onSendChoice: onSendVisualChoice,
      onOpenThread: openThread,
    }),
    [threadId, onSendVisualChoice, openThread, threadCwd],
  );
  const visibleRows = shownRows.filter((row) => !hidden(row.key));
  return (
    <>
      {banner}
      <InlineVisualActionsContext.Provider value={inlineVisualActions}>
        <Transcript
          opens={threadId}
          watch={[shownRows, answering, step, approval, asking, hydrated, openEarlier]}
          followKey={newestUserMessageId(rows)}
          bottomInsetPx={slot.contentInsetBottomPx}
          onEdges={onEdges}
        >
          {rows.length === 0 && !answering ? (
            hydrated ? (
              <FirstUse mate={mate} />
            ) : (
              <div className="first-use">
                <ThreadDetailHydrationState
                  state={slot.threadDetailHydration === "failed" ? "failed" : "loading"}
                  onRetry={slot.onRetryThreadDetailSync}
                />
              </div>
            )
          ) : null}
          {visibleRows.flatMap((row, index) => {
            const above = index > 0 ? (visibleRows[index - 1] ?? null) : null;
            const draw = (one: MateThreadRow) => {
              const messageId = one.kind === "message" ? one.message.id : null;
              return (
                <Row
                  key={one.key}
                  row={one}
                  mate={mate}
                  thread={threadId}
                  tint={tint}
                  start={one.kind === "from" ? (starts.get(one.delegationId) ?? null) : null}
                  recovery={recovery}
                  reply={messageId ? (extras.replies.get(messageId) ?? null) : null}
                  mateReactions={messageId ? (extras.mateReactions.get(messageId) ?? null) : null}
                  yourReactions={
                    messageId ? (reactions[reactionKey(threadId, messageId)] ?? NO_EMOJI) : NO_EMOJI
                  }
                  onReact={canReact ? onReact : null}
                  onExpandImage={slot.onExpandImage}
                  stopped={stoppedKeys.has(one.key)}
                  close={one === row && sitsClose(above, one)}
                  menu={messageMenu.handlers}
                />
              );
            };
            const drawn =
              row.kind === "earlier" ? (
                <EarlierReplies
                  key={row.key}
                  count={row.rows.length}
                  open={openEarlier.has(row.key)}
                  onToggle={() => toggleEarlier(row.key)}
                >
                  {row.rows.map(draw)}
                </EarlierReplies>
              ) : (
                draw(row)
              );
            const side = row.kind === "message" && row.message.role === "user" ? "user" : "mate";
            const shown = arrived(row.key) ? (
              <div key={row.key} className={`arrive arrive--${side}`}>
                {drawn}
              </div>
            ) : (
              drawn
            );
            return row.key === newKey ? [<NewDivider key="new-divider" />, shown] : [shown];
          })}
          {approval ? (
            <MateCardRow close={approvalSitsClose(visibleRows.at(-1) ?? null)}>
              <ApprovalCard
                key={approval.requestId}
                approval={approval}
                place="chat"
                asker={mate.name}
                pendingCount={slot.pendingApprovals.length}
                responding={slot.respondingRequestKeys.includes(
                  pendingRequestInstanceKey(approval.requestId, approval.lifecycleGeneration),
                )}
                onRespond={slot.onRespondToApproval}
                threadId={threadId}
              />
            </MateCardRow>
          ) : null}
          {asking ? (
            <MateCardRow>
              <QuestionCard pending={slot.pendingUserInput} />
            </MateCardRow>
          ) : null}
          {answering && approval === null && !asking ? (
            <Typing
              key={threadId}
              mate={mate}
              step={step}
              activity={activity}
              continuing={continuing}
            />
          ) : null}
        </Transcript>
      </InlineVisualActionsContext.Provider>
      {messageMenu.target ? (
        <MessageMenu
          target={messageMenu.target}
          yours={reactions[reactionKey(threadId, messageMenu.target.messageId)] ?? NO_EMOJI}
          onReact={canReact ? onReact : null}
          onReply={(message) => replyToMessage(threadId, message)}
          onClose={messageMenu.close}
        />
      ) : null}
    </>
  );
}
