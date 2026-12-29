import type { ProjectId, ResolvedKeybindingsConfig, ThreadId } from "@synara/contracts";
import { memo, useContext, useEffect, useRef, useState, type RefObject } from "react";

import { useComposerDraftStore } from "~/composerDraftStore";
import { useHandleNewThread } from "~/hooks/useHandleNewThread";
import {
  useActivateThreadTab,
  useOpenThreadTabs,
  useReadRouteThreadId,
  useRecordOpenThreadTab,
} from "~/hooks/useOpenThreadTabs";
import { useOptimisticTabSelection } from "~/hooks/useOptimisticTabSelection";
import { useStableCallback } from "~/hooks/useStableCallback";
import { resolveShortcutCommand, threadTabJumpIndexFromCommand } from "~/keybindings";
import { PlusSignIcon, TerminalIcon } from "~/lib/icons";
import { isTerminalFocused } from "~/lib/terminalFocus";
import { showThreadContextMenu } from "~/lib/threadContextMenu";
import { readNativeApi } from "~/nativeApi";
import {
  closeOpenThreadTab,
  closeOpenThreadTabs,
  createOpenThreadTabCloseQueue,
  type OpenThreadTab,
  type OpenThreadTabCloseScope,
  replaceLastTabWithFreshChat,
  resolveOpenThreadTabsInCloseScope,
} from "~/openThreadTabs.logic";
import { useOpenThreadTabsStore } from "~/openThreadTabsStore";

import { HubHeaderTabsContext } from "../hub/HubHeaderContext";
import { HubTabIcon, useHubTabAppearances } from "../hub/HubTabIcon";
import { ProviderIcon } from "../ProviderIcon";
import { getNextVisibleSidebarThreadId } from "../Sidebar.logic";
import { ThreadRunningSpinner } from "../ThreadRunningSpinner";
import { Button } from "../ui/button";
import { toastManager } from "../ui/toast";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { DOCK_HEADER_ICON_BUTTON_CLASS } from "./chatHeaderControls";
import { SurfaceContentTabs } from "./SurfaceContentTabs";
import { isWarmTimelineThread } from "./WarmMessagesTimelinePool";
import { hasThreadDetailResumeCursor } from "~/threadDetailResumeCursors";
import { useThreadDetailPrewarm } from "~/threadDetailPrewarm";
import { useTranslation } from "~/i18n";

const CLOSE_TABS_MENU_ID_PREFIX = "close-tabs:";
const CLOSE_TABS_MENU_ROWS: readonly { scope: OpenThreadTabCloseScope; labelKey: string }[] = [
  { scope: "left", labelKey: "chat:closeTabsToTheLeft" },
  { scope: "right", labelKey: "chat:closeTabsToTheRight" },
  { scope: "others", labelKey: "chat:closeOtherTabs" },
];

export const OpenThreadTabStrip = memo(function OpenThreadTabStrip(props: {
  activeThreadId: ThreadId;
  keybindings: ResolvedKeybindingsConfig;
  closeActiveTabRef?: RefObject<(() => boolean) | null>;
  onRenameActiveThread: () => void;
  onNewThread: (() => void) | null;
}) {
  const { t } = useTranslation();

  const { activeThreadId, keybindings } = props;
  useRecordOpenThreadTab(activeThreadId);
  const tabs = useOpenThreadTabs({ activeThreadId });
  const closeThreadTab = useOpenThreadTabsStore((state) => state.closeThreadTab);
  const pruneThreadTabs = useOpenThreadTabsStore((state) => state.pruneThreadTabs);
  const moveThreadTab = useOpenThreadTabsStore((state) => state.moveThreadTab);
  const activateThreadTab = useActivateThreadTab();
  const { prewarmThreadDetail, prewarmThreadDetailForActivation } = useThreadDetailPrewarm();
  const hoverPrewarmTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelHoverPrewarm = () => {
    if (hoverPrewarmTimerRef.current !== null) {
      clearTimeout(hoverPrewarmTimerRef.current);
      hoverPrewarmTimerRef.current = null;
    }
  };
  useEffect(() => cancelHoverPrewarm, []);
  const scheduleTabHoverPrewarm = (threadId: ThreadId) => {
    cancelHoverPrewarm();
    if (threadId === activeThreadId) return;
    if (hasThreadDetailResumeCursor(threadId)) {
      prewarmThreadDetail(threadId);
      return;
    }
    hoverPrewarmTimerRef.current = setTimeout(() => {
      hoverPrewarmTimerRef.current = null;
      prewarmThreadDetailForActivation(threadId);
    }, 80);
  };
  const hubHeader = useContext(HubHeaderTabsContext);
  const hubAppearances = useHubTabAppearances();
  const { handleNewThread, projects } = useHandleNewThread();
  const readRouteThreadId = useReadRouteThreadId();
  const [enqueueClose] = useState(createOpenThreadTabCloseQueue);
  const {
    shownKey: shownThreadId,
    select: selectTab,
    cancel: cancelTabSelection,
  } = useOptimisticTabSelection({
    activeKey: activeThreadId,
    hasTab: (threadId) => tabs.some((tab) => tab.threadId === threadId),
    activate: activateThreadTab,
    isImmediate: isWarmTimelineThread,
  });

  const onKeyDown = useStableCallback((event: KeyboardEvent) => {
    if (event.defaultPrevented || event.repeat) return;
    const command = resolveShortcutCommand(event, keybindings, {
      context: { terminalFocus: isTerminalFocused() },
    });
    const jumpIndex = command ? threadTabJumpIndexFromCommand(command) : null;
    if (jumpIndex !== null) {
      const target = tabs[jumpIndex];
      if (!target) return;
      event.preventDefault();
      event.stopPropagation();
      if (target.threadId !== shownThreadId) selectTab(target.threadId);
      return;
    }
    if (command !== "threadTab.next" && command !== "threadTab.previous") return;
    event.preventDefault();
    event.stopPropagation();
    const nextThreadId = getNextVisibleSidebarThreadId({
      visibleThreadIds: tabs.map((tab) => tab.threadId),
      activeThreadId: shownThreadId,
      direction: command === "threadTab.previous" ? "backward" : "forward",
    });
    if (nextThreadId && nextThreadId !== shownThreadId) selectTab(nextThreadId);
  });
  useEffect(() => {
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onKeyDown]);

  const closeTab = (threadId: ThreadId, projectId: ProjectId) => {
    cancelTabSelection();
    void enqueueClose(() => {
      const openThreadIds = new Set(useOpenThreadTabsStore.getState().threadIds);
      return closeOpenThreadTab({
        tabs: tabs.filter((tab) => openThreadIds.has(tab.threadId)),
        closedThreadId: threadId,
        activeThreadId: readRouteThreadId(),
        closeTab: closeThreadTab,
        openTab: activateThreadTab,
        replaceLastTab: replaceLastTabWithFreshChat(() => {
          const project = projects.find((candidate) => candidate.id === projectId);
          const openDraft = useComposerDraftStore
            .getState()
            .getDraftThreadByProjectId(projectId, "chat");
          const reuseOpenDraft =
            openDraft !== null &&
            useOpenThreadTabsStore.getState().threadIds.includes(openDraft.threadId);
          return handleNewThread(projectId, {
            fresh: !reuseOpenDraft,
            ...(project && project.kind !== "project"
              ? { envMode: "local" as const, branch: null, worktreePath: null }
              : {}),
          });
        }),
        readRouteThreadId,
      });
    }).then((result) => {
      if (!result.ok) {
        toastManager.add({
          type: "error",
          title: t("chat:unableToCloseTheTab"),
          description: result.error,
        });
      }
    });
  };

  const closeActiveTab = useStableCallback(() => {
    const tab = tabs.find((candidate) => candidate.threadId === shownThreadId);
    if (!tab) return false;
    closeTab(tab.threadId, tab.projectId);
    return true;
  });
  useEffect(() => {
    const ref = props.closeActiveTabRef;
    if (!ref) return;
    ref.current = closeActiveTab;
    return () => {
      if (ref.current === closeActiveTab) ref.current = null;
    };
  }, [props.closeActiveTabRef, closeActiveTab]);

  const closeTabsInScope = (anchorThreadId: ThreadId, scope: OpenThreadTabCloseScope) => {
    cancelTabSelection();
    void enqueueClose(() => {
      const openThreadIds = new Set(useOpenThreadTabsStore.getState().threadIds);
      return closeOpenThreadTabs({
        closedThreadIds: resolveOpenThreadTabsInCloseScope(
          tabs.filter((tab) => openThreadIds.has(tab.threadId)),
          anchorThreadId,
          scope,
        ),
        keptThreadId: anchorThreadId,
        activeThreadId: readRouteThreadId(),
        closeTabs: (threadIds) => pruneThreadTabs((threadId) => !threadIds.includes(threadId)),
        openTab: activateThreadTab,
        readRouteThreadId,
      });
    });
  };

  const openTabContextMenu = (tab: OpenThreadTab, position: { x: number; y: number }) => {
    const closeItems = CLOSE_TABS_MENU_ROWS.filter(
      (row) => resolveOpenThreadTabsInCloseScope(tabs, tab.threadId, row.scope).length > 0,
    ).map((row, index) => ({
      id: `${CLOSE_TABS_MENU_ID_PREFIX}${row.scope}`,
      label: t(row.labelKey),
      separatorBefore: index === 0,
    }));
    const onCloseAction = (itemId: string) => {
      const row = CLOSE_TABS_MENU_ROWS.find(
        (candidate) => itemId === `${CLOSE_TABS_MENU_ID_PREFIX}${candidate.scope}`,
      );
      if (row) closeTabsInScope(tab.threadId, row.scope);
    };
    if (
      showThreadContextMenu(tab.threadId, position, {
        extraItems: closeItems,
        onExtraAction: onCloseAction,
      })
    ) {
      return;
    }
    const api = readNativeApi();
    if (!api || closeItems.length === 0) return;
    void api.contextMenu.show(closeItems, position).then((itemId) => {
      if (itemId) onCloseAction(itemId);
    });
  };

  const onlyTab = tabs.length === 1 ? tabs[0] : undefined;
  if (hubHeader && onlyTab?.threadId === activeThreadId) {
    return (
      <div
        className="flex min-w-0"
        onContextMenu={(event) => {
          const target = event.target as HTMLElement;
          if (!event.currentTarget.contains(target) || target.closest("input")) return;
          event.preventDefault();
          openTabContextMenu(onlyTab, { x: event.clientX, y: event.clientY });
        }}
      >
        {hubHeader.identity}
      </div>
    );
  }

  const strip = (
    <SurfaceContentTabs
      ariaLabel={t("chat:openThreads")}
      activeKey={shownThreadId}
      selectionAria="current"
      onMove={moveThreadTab}
      tabs={tabs.map((tab) => {
        const active = tab.threadId === shownThreadId;
        const hubAppearance = hubHeader ? hubAppearances.get(tab.threadId) : undefined;
        return {
          key: tab.threadId,
          title: tab.title,
          icon: tab.isRunning ? (
            <span role="img" aria-label={t("workspace:status_working")} className="inline-flex">
              <ThreadRunningSpinner className="size-3.5" />
            </span>
          ) : hubAppearance ? (
            <HubTabIcon appearance={hubAppearance} />
          ) : tab.isTerminal ? (
            <TerminalIcon className="size-3.5 text-[var(--color-text-accent)]" />
          ) : (
            <ProviderIcon provider={tab.provider} className="size-3.5" />
          ),
          onPointerEnter: () => {
            if (!active) scheduleTabHoverPrewarm(tab.threadId);
          },
          onFocus: () => {
            if (!active) scheduleTabHoverPrewarm(tab.threadId);
          },
          onPointerDown: () => {
            cancelHoverPrewarm();
            if (!active) prewarmThreadDetailForActivation(tab.threadId);
          },
          onSelect: () => {
            if (!active) {
              cancelHoverPrewarm();
              prewarmThreadDetailForActivation(tab.threadId);
              selectTab(tab.threadId);
            }
          },
          onClose: () => closeTab(tab.threadId, tab.projectId),
          onTitleDoubleClick:
            tab.threadId === activeThreadId
              ? (hubHeader?.onRename ?? props.onRenameActiveThread)
              : undefined,
          onContextMenu: (position) => openTabContextMenu(tab, position),
        };
      })}
      trailing={
        props.onNewThread ? (
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  type="button"
                  variant="chrome"
                  size="icon-xs"
                  aria-label={t("chat:newThreadInWorkspace")}
                  className={DOCK_HEADER_ICON_BUTTON_CLASS}
                  onClick={() => props.onNewThread?.()}
                />
              }
            >
              <PlusSignIcon className="size-3.5" />
            </TooltipTrigger>
            <TooltipPopup side="bottom">{t("chat:newThreadInWorkspace")}</TooltipPopup>
          </Tooltip>
        ) : null
      }
    />
  );
  return hubHeader ? (
    <>
      {strip}
      {hubHeader.tabActions}
    </>
  ) : (
    strip
  );
});
