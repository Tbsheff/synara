import {
  PULL_REQUEST_TITLE_MAX_LENGTH,
  type GitHubIssueDetail,
  type GitPullRequestMergeability,
  type PullRequestDetail,
} from "@synara/contracts";
import { useState, type ReactNode } from "react";

import { ArcCopyButton } from "~/components/chat/arc/ArcCopyButton";
import { ComposerPickerMenuPopup } from "~/components/chat/ComposerPickerMenuPopup";
import { IconButton } from "~/components/ui/icon-button";
import { Menu, MenuTrigger } from "~/components/ui/menu";
import { useCommitDraft, useCommitDraftBlurHandlers } from "~/lib/automationInlineDraft";
import { ArrowLeftIcon, ArrowRightIcon, ChevronDownIcon, PencilIcon } from "~/lib/icons";
import { formatRelativeTimeAgo } from "~/lib/relativeTime";
import { cn } from "~/lib/utils";
import { PullRequestActorLabel } from "./PullRequestActorLabel";
import { PullRequestMetaLine } from "./PullRequestMetaLine";
import {
  IssueStateGlyph,
  PullRequestStateGlyph,
  pullRequestStateLabel,
} from "./PullRequestStateGlyph";
import {
  ISSUE_STATE_SHORT_LABEL_KEYS,
  resolveIssueStatePresentation,
  resolvePrStatePresentation,
} from "./pullRequestStatePresentation";
import { PR_BODY_TEXT_CLASS_NAME, PR_QUIET_INK_CLASS_NAME } from "./pullRequestText";
import { useTranslation } from "~/i18n";
import { isImeComposingKeyEvent } from "~/lib/keyboardEvents";

type HeaderFields =
  | "number"
  | "repository"
  | "url"
  | "title"
  | "author"
  | "createdAt"
  | "updatedAt"
  | "labels";

export type GitHubItemHeaderItem =
  | ({
      kind: "pullRequest";
      mergeability?: GitPullRequestMergeability | undefined;
      changedFiles?: number | undefined;
      additions?: number | undefined;
      deletions?: number | undefined;
    } & Pick<PullRequestDetail, HeaderFields | "state" | "isDraft" | "headBranch" | "baseBranch">)
  | ({ kind: "issue" } & Pick<
      GitHubIssueDetail,
      HeaderFields | "state" | "stateReason" | "assignees"
    >);

const MIDDLE_TRUNCATION_TAIL_LENGTH = 6;

export function MiddleTruncatedText({ text, className }: { text: string; className?: string }) {
  if (text.length <= MIDDLE_TRUNCATION_TAIL_LENGTH * 2) {
    return (
      <span className={cn("min-w-0 truncate", className)} title={text}>
        {text}
      </span>
    );
  }
  return (
    <span className={cn("flex min-w-0", className)} title={text}>
      <span className="min-w-0 truncate">{text.slice(0, -MIDDLE_TRUNCATION_TAIL_LENGTH)}</span>
      <span className="shrink-0">{text.slice(-MIDDLE_TRUNCATION_TAIL_LENGTH)}</span>
    </span>
  );
}

const TITLE_TEXT_CLASS_NAME =
  "text-[1.5rem] leading-[1.25] font-semibold tracking-tight text-balance break-words";

const DOCK_TITLE_TEXT_CLASS_NAME =
  "m-0 text-ui-xl leading-snug font-semibold tracking-tight text-foreground text-pretty wrap-anywhere";

const trimTitle = (value: string) => value.trim();
const titleError = (value: string) => (value.length === 0 ? "empty" : null);

function GitHubItemTitleField({
  title,
  onCommit,
  onDone,
  className,
}: {
  title: string;
  onCommit: (title: string) => void;
  onDone: () => void;
  className?: string;
}) {
  const { t } = useTranslation();
  const draft = useCommitDraft({
    value: title,
    onCommit,
    validate: titleError,
    normalize: trimTitle,
  });
  const { onBlur, revertAndBlur } = useCommitDraftBlurHandlers(draft);
  return (
    <textarea
      autoFocus
      rows={1}
      value={draft.draft}
      maxLength={PULL_REQUEST_TITLE_MAX_LENGTH}
      aria-label={t("git:pullRequestTitle")}
      aria-invalid={draft.error !== null || undefined}
      onFocus={(event) => event.currentTarget.select()}
      onChange={(event) => draft.setDraft(event.target.value.replace(/\s*\n\s*/g, " "))}
      onBlur={() => {
        onBlur();
        onDone();
      }}
      onKeyDown={(event) => {
        if (isImeComposingKeyEvent(event.nativeEvent)) return;
        if (event.key === "Enter") {
          event.preventDefault();
          event.currentTarget.blur();
        } else if (event.key === "Escape") {
          event.preventDefault();
          revertAndBlur(event.currentTarget);
        }
      }}
      className={cn(
        className ?? TITLE_TEXT_CLASS_NAME,
        "font-system-ui field-sizing-content -mx-2 -my-1 min-w-0 flex-1 resize-none rounded-lg bg-foreground/4 px-2 py-1 text-foreground outline-none ring-1 ring-[color:var(--color-border)] focus-visible:ring-ring",
      )}
    />
  );
}

export function GitHubItemBackButton({
  onBack,
  className,
}: {
  onBack: () => void;
  className?: string;
}) {
  const { t } = useTranslation();

  return (
    <IconButton
      variant="chrome"
      label={t("git:backToCodeReview")}
      tooltip={t("common:app_back")}
      className={cn("shrink-0", className)}
      onClick={onBack}
    >
      <ArrowLeftIcon />
    </IconButton>
  );
}

function DockMetaSeparator() {
  return (
    <span aria-hidden="true" className="text-muted-foreground/50">
      ·
    </span>
  );
}

function DockPullRequestHeader({
  item,
  onRenameTitle,
  trailingUtility,
  className,
}: {
  item: Extract<GitHubItemHeaderItem, { kind: "pullRequest" }>;
  onRenameTitle?: ((title: string) => void) | undefined;
  trailingUtility?: ReactNode;
  className?: string | undefined;
}) {
  const { t, formatLocale } = useTranslation();
  const [editingTitle, setEditingTitle] = useState(false);
  const status = resolvePrStatePresentation(item);
  const statusLabel = pullRequestStateLabel(item.state, item.isDraft, item.mergeability);
  const authorLabel = item.author?.login?.trim() || item.author?.name?.trim() || null;
  const relativeAge = formatRelativeTimeAgo(item.createdAt, undefined, formatLocale, t);
  const fileCountLabel =
    item.changedFiles !== undefined
      ? `${item.changedFiles} ${item.changedFiles === 1 ? "file" : "files"}`
      : null;
  const hasDiffStats = item.additions !== undefined && item.deletions !== undefined;

  return (
    <header className={cn("flex min-w-0 shrink-0 flex-col gap-2", className)}>
      <div className="group flex min-w-0 items-start gap-2">
        {onRenameTitle && editingTitle ? (
          <GitHubItemTitleField
            title={item.title}
            onCommit={onRenameTitle}
            onDone={() => setEditingTitle(false)}
            className={DOCK_TITLE_TEXT_CLASS_NAME}
          />
        ) : (
          <h1 className={cn(DOCK_TITLE_TEXT_CLASS_NAME, "min-w-0 flex-1")}>{item.title}</h1>
        )}
        {onRenameTitle ? (
          <IconButton
            variant="ghost"
            size="icon-xs"
            label={t("git:editTitle")}
            tooltip={t("git:editTitle")}
            className={cn(
              "shrink-0 text-muted-foreground opacity-0 transition-opacity duration-150 group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100",
              editingTitle && "invisible",
            )}
            onClick={() => setEditingTitle(true)}
          >
            <PencilIcon className="size-3.5" />
          </IconButton>
        ) : null}
      </div>

      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-ui-sm tabular-nums text-muted-foreground">
        <span
          className={cn("inline-flex shrink-0 items-center gap-1 font-medium", status.colorClass)}
        >
          <PullRequestStateGlyph
            state={item.state}
            isDraft={item.isDraft}
            mergeability={item.mergeability}
            className="size-3.5"
          />
          {statusLabel}
        </span>
        {authorLabel ? (
          <>
            <DockMetaSeparator />
            <PullRequestActorLabel actor={item.author} className="max-w-full text-foreground/90" />
          </>
        ) : null}
        <DockMetaSeparator />
        <span
          className="whitespace-nowrap"
          title={new Date(item.createdAt).toLocaleString(formatLocale)}
        >
          Created {relativeAge}
        </span>
        {fileCountLabel || hasDiffStats ? (
          <>
            <DockMetaSeparator />
            <span className="inline-flex flex-wrap items-baseline gap-x-1.5 font-medium">
              {fileCountLabel ? <span>{fileCountLabel}</span> : null}
              {hasDiffStats ? (
                <span dir="ltr" className="inline-flex gap-1 font-mono">
                  <span className="pr-dock-diff-stat-add">
                    +{item.additions!.toLocaleString("en-US")}
                  </span>
                  <span className="pr-dock-diff-stat-del">
                    -{item.deletions!.toLocaleString("en-US")}
                  </span>
                </span>
              ) : null}
            </span>
          </>
        ) : null}
      </div>

      <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-ui-sm text-muted-foreground">
        <span
          dir="ltr"
          className="flex min-w-0 max-w-full items-center gap-1 font-mono"
          title={`${item.baseBranch} ← ${item.headBranch}`}
        >
          <span className="inline-flex max-w-40 shrink-0 items-center gap-0.5 rounded-md bg-foreground/6 px-1.5 py-0.5 text-foreground/85">
            <span className="min-w-0 truncate">{item.baseBranch}</span>
            <ArcCopyButton value={item.baseBranch} label="Copy base branch" iconOnly size={12} />
          </span>
          <span aria-hidden="true" className="shrink-0 text-muted-foreground/70">
            ←
          </span>
          <span className="inline-flex min-w-0 items-center gap-0.5 rounded-md bg-foreground/6 px-1.5 py-0.5 text-foreground/85">
            <MiddleTruncatedText text={item.headBranch} />
            <ArcCopyButton value={item.headBranch} label="Copy branch name" iconOnly size={12} />
          </span>
        </span>
        {trailingUtility}
      </div>
    </header>
  );
}

export function GitHubItemHeader({
  item,
  stateMenu,
  onRenameTitle,
  density: densityProp,
  trailingUtility,
  className,
}: {
  item: GitHubItemHeaderItem;
  stateMenu?: ReactNode;
  onRenameTitle?: ((title: string) => void) | undefined;
  density?: "page" | "dock";
  trailingUtility?: ReactNode;
  className?: string;
}) {
  const { t, formatLocale } = useTranslation();
  const [editingTitle, setEditingTitle] = useState(false);

  if (densityProp === "dock" && item.kind === "pullRequest") {
    return (
      <DockPullRequestHeader
        item={item}
        onRenameTitle={onRenameTitle}
        trailingUtility={trailingUtility}
        className={className}
      />
    );
  }

  const state =
    item.kind === "pullRequest"
      ? {
          word: pullRequestStateLabel(item.state, item.isDraft, item.mergeability),
          colorClass: resolvePrStatePresentation(item).colorClass,
          glyph: (
            <PullRequestStateGlyph
              state={item.state}
              isDraft={item.isDraft}
              mergeability={item.mergeability}
              className="size-4"
            />
          ),
        }
      : {
          word: t(ISSUE_STATE_SHORT_LABEL_KEYS[resolveIssueStatePresentation(item).shortLabel]),
          colorClass: resolveIssueStatePresentation(item).colorClass,
          glyph: (
            <IssueStateGlyph state={item.state} stateReason={item.stateReason} className="size-4" />
          ),
        };
  const repositoryName = item.repository.split("/").pop() ?? item.repository;
  const pillClassName = cn(
    PR_BODY_TEXT_CLASS_NAME,
    "inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full px-3 font-medium",
    "bg-[color-mix(in_srgb,currentColor_12%,transparent)]",
    state.colorClass,
  );
  const pillContent = (
    <>
      {state.glyph}
      <span>{state.word}</span>
    </>
  );
  return (
    <header className={cn("shrink-0 pb-6", className)}>
      <div className="flex min-w-0 items-center gap-2">
        {stateMenu ? (
          <Menu>
            <MenuTrigger
              aria-label={t("git:stateChangeState", { value0: state.word })}
              className={cn(
                pillClassName,
                "cursor-pointer pr-1.5 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
              )}
            >
              {pillContent}
              <ChevronDownIcon aria-hidden className="size-3.5" />
            </MenuTrigger>
            <ComposerPickerMenuPopup align="start" side="bottom" className="w-48 min-w-48">
              {stateMenu}
            </ComposerPickerMenuPopup>
          </Menu>
        ) : (
          <span className={pillClassName}>{pillContent}</span>
        )}
        <span
          className={cn(
            PR_BODY_TEXT_CLASS_NAME,
            "min-w-0 truncate tabular-nums text-muted-foreground",
          )}
          title={item.repository}
        >
          {repositoryName} #{item.number}
        </span>
      </div>
      <div className="mt-4 flex min-w-0 items-start gap-3">
        {onRenameTitle && editingTitle ? (
          <GitHubItemTitleField
            title={item.title}
            onCommit={onRenameTitle}
            onDone={() => setEditingTitle(false)}
          />
        ) : (
          <h1 className={cn(TITLE_TEXT_CLASS_NAME, "min-w-0 flex-1")}>{item.title}</h1>
        )}
        {onRenameTitle ? (
          <IconButton
            variant="ghost"
            size="icon-sm"
            label={t("git:editTitle")}
            tooltip={t("git:editTitle")}
            className={cn("mt-0.5 shrink-0 text-muted-foreground", editingTitle && "invisible")}
            onClick={() => setEditingTitle(true)}
          >
            <PencilIcon />
          </IconButton>
        ) : null}
      </div>
      <PullRequestMetaLine className={cn(PR_BODY_TEXT_CLASS_NAME, "mt-3", PR_QUIET_INK_CLASS_NAME)}>
        <PullRequestActorLabel
          actor={item.author}
          className="shrink-0 gap-2 font-medium text-foreground"
          avatarClassName="size-6 text-ui-2xs"
        />
        <span
          className="shrink-0 whitespace-nowrap"
          title={new Date(item.createdAt).toLocaleString(formatLocale)}
        >
          {formatRelativeTimeAgo(item.createdAt, undefined, formatLocale, t)}
        </span>
        {item.kind === "pullRequest" ? (
          <span className="flex min-w-0 items-center gap-2 text-muted-foreground">
            <MiddleTruncatedText text={item.headBranch} />
            <ArrowRightIcon aria-hidden className="size-4 shrink-0" />
            <span className="shrink-0">{item.baseBranch}</span>
          </span>
        ) : null}
      </PullRequestMetaLine>
    </header>
  );
}
