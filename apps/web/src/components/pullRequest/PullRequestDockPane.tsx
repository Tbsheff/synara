import type { ThreadId } from "@synara/contracts";
import { useMemo } from "react";

import { useAppSettings } from "~/appSettings";
import { appendComposerPromptText } from "~/lib/chatReferences";
import { openExternalLink } from "~/lib/linkChips";
import { ChatLinkActionsContext, type ChatLinkActions } from "~/lib/linkContextMenu";
import { parseGitHubPullRequestTarget } from "~/lib/openPullRequestInDock";
import { useRightDockStore } from "~/rightDockStore";
import type { RightDockPane } from "~/rightDockStore.logic";

import { PanelStateMessage } from "~/components/chat/PanelStateMessage";
import type { PullRequestHunkAskTarget } from "./PullRequestCodeTab";
import {
  pullRequestDetailInputFromPane,
  pullRequestDetailInputKey,
} from "./pullRequestDetail.logic";
import { formatPullRequestHunkReference } from "./pullRequestDiff.logic";
import { PullRequestDetailPanel } from "./PullRequestDetailPanel";
import { useHostThreadSidechatAsk } from "./useHostThreadSidechatAsk";
import { useTranslation } from "~/i18n";

export function PullRequestDockPane({
  pane,
  hostThreadId,
  onClose,
  onSelectPullRequest,
  pollingEnabled: pollingEnabledProp,
}: {
  pane: RightDockPane;
  hostThreadId?: ThreadId | undefined;
  onClose?: (() => void) | undefined;
  onSelectPullRequest?: ((number: number) => void) | undefined;
  pollingEnabled?: boolean;
}) {
  const { t } = useTranslation();
  const { settings } = useAppSettings();

  const pollingEnabled = pollingEnabledProp ?? true;
  const hostSidechat = useHostThreadSidechatAsk(hostThreadId ?? null);
  const input = pullRequestDetailInputFromPane(pane);

  const linkActions = useMemo<ChatLinkActions>(
    () => ({
      openInBrowserPanel: openExternalLink,
      openGitHubItem: (url) => {
        const target = parseGitHubPullRequestTarget(url);
        if (!target || !hostThreadId) {
          openExternalLink(url);
          return;
        }
        const sameRepository =
          pane.pullRequestRepository?.toLowerCase() === target.repository.toLowerCase();
        useRightDockStore.getState().updatePane(hostThreadId, pane.id, {
          pullRequestProjectId: sameRepository ? pane.pullRequestProjectId : null,
          pullRequestRepository: target.repository,
          pullRequestNumber: target.number,
          pullRequestInitialTab: target.initialTab,
        });
      },
      githubLinkOpenTarget: settings.githubLinkOpenTarget,
    }),
    [
      hostThreadId,
      pane.id,
      pane.pullRequestProjectId,
      pane.pullRequestRepository,
      settings.githubLinkOpenTarget,
    ],
  );

  if (!input) {
    return <PanelStateMessage>{t("git:selectAPullRequestToOpenItHere")}</PanelStateMessage>;
  }
  const handleAskHunk = hostThreadId
    ? (target: PullRequestHunkAskTarget) => {
        appendComposerPromptText(
          hostThreadId,
          formatPullRequestHunkReference({
            prNumber: input.number,
            ...target,
          }),
        );
      }
    : undefined;
  return (
    <ChatLinkActionsContext.Provider value={linkActions}>
      <PullRequestDetailPanel
        key={pullRequestDetailInputKey(input)}
        input={input}
        initialTab={pane.pullRequestInitialTab ?? "code"}
        pollingEnabled={pollingEnabled}
        hostThreadId={hostThreadId}
        onAsk={hostSidechat.ask}
        askPending={hostSidechat.pending}
        onAskHunk={handleAskHunk}
        {...(onClose ? { onClose } : {})}
        {...(onSelectPullRequest ? { onSelectPullRequest } : {})}
      />
    </ChatLinkActionsContext.Provider>
  );
}

export default PullRequestDockPane;
