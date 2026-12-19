import type { ThreadId } from "@synara/contracts";
import { Suspense } from "react";

import { useDesktopTopBarWindowControlsGutterClassName } from "~/hooks/useDesktopTopBarGutter";
import { useTranslation } from "~/i18n";
import { GitPullRequestIcon } from "~/lib/icons";
import { cn } from "~/lib/utils";
import { useRightDockStore } from "~/rightDockStore";
import type { RightDockPane } from "~/rightDockStore.logic";
import { PANE_SURFACE_CLASS_NAME } from "~/surfaceStyles";
import { PullRequestDockPane } from "../pullRequest/PullRequestDockPane";
import {
  pullRequestDetailInputFromPane,
  pullRequestPaneTabLabel,
} from "../pullRequest/pullRequestDetail.logic";
import { usePullRequestPaneStateIcon } from "../pullRequest/usePullRequestPaneStateIcon";
import { DockPaneHeader } from "./DockPaneHeader";
import { PanelStateMessage } from "./PanelStateMessage";

export function SplitPullRequestPanel(props: {
  hostThreadId: ThreadId;
  pane: RightDockPane;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const desktopTopBarWindowControlsGutterClassName =
    useDesktopTopBarWindowControlsGutterClassName();
  const detailInput = pullRequestDetailInputFromPane(props.pane);
  const stateIcon = usePullRequestPaneStateIcon(detailInput);
  const title =
    props.pane.pullRequestNumber !== null
      ? pullRequestPaneTabLabel(props.pane.pullRequestNumber)
      : t("git:general_environmentPullRequest");

  return (
    <div
      data-testid="split-pull-request-panel"
      className={cn(
        "flex h-full min-h-0 min-w-0 flex-1 flex-col text-foreground",
        PANE_SURFACE_CLASS_NAME,
      )}
    >
      <DockPaneHeader
        leadingIcon={stateIcon ?? <GitPullRequestIcon className="size-3.5" />}
        title={title}
        closeLabel={t("chat:closePanel")}
        onClose={props.onClose}
        className={desktopTopBarWindowControlsGutterClassName}
      />
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <Suspense fallback={<PanelStateMessage>{t("chat:loadingPullRequest")}</PanelStateMessage>}>
          <PullRequestDockPane
            pane={props.pane}
            hostThreadId={props.hostThreadId}
            pollingEnabled
            onClose={props.onClose}
            onSelectPullRequest={(number) =>
              useRightDockStore.getState().updatePane(props.hostThreadId, props.pane.id, {
                pullRequestNumber: number,
                pullRequestInitialTab: "summary",
              })
            }
          />
        </Suspense>
      </div>
    </div>
  );
}

export default SplitPullRequestPanel;
