import type { FileDiffMetadata } from "@pierre/diffs/react";
import { isWorkspaceRelativePathSafe } from "@synara/shared/path";
import type {
  ModelSelection,
  ProjectId,
  ResolvedKeybindingsConfig,
  ThreadId,
  TurnId,
} from "@synara/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { flushWorkspaceEditors } from "~/lib/workspaceEditorSession";
import { useNavigate } from "@tanstack/react-router";
import {
  lazy,
  memo,
  type ReactNode,
  startTransition,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { EditorLeaveGuard } from "../EditorWorkspaceView";

import {
  closeDockTerminalPane,
  toggleDockTerminalPane,
} from "../../hooks/useTerminalSurfaceController";
import { useAppSettings } from "../../appSettings";
import { useComposerDraftStore } from "../../composerDraftStore";
import type { DiffRouteSearch } from "../../diffRouteSearch";
import { stripDiffSearchParams } from "../../diffRouteSearch";
import { readEditorViewState, storeEditorViewState } from "../../editorViewState";
import { useBrowserPanelDesktopBridge } from "../../hooks/useBrowserPanelDesktopBridge";
import { useDockPaneRuntimeActivation } from "../../hooks/useDockPaneRuntimeActivation";
import { useHandleNewThread } from "../../hooks/useHandleNewThread";
import { useDevicePaneOpenRequests } from "../../hooks/useDeviceEventBridge";
import { useDeviceSupport } from "../../hooks/useDeviceSupport";
import { useRepoDiffTotals } from "../../hooks/useRepoDiffTotals";
import { readNativeApi } from "../../nativeApi";
import {
  addChatFileComment,
  appendChatFileReference,
  appendComposerPromptText,
  buildWhyLinesPrompt,
  type ChatFileReference,
} from "../../lib/chatReferences";
import { EDITOR_CHAT_PANE_SCOPE_ID, SINGLE_CHAT_PANE_SCOPE_ID } from "../../lib/chatPaneScope";
import type { DockPaneRuntimeMode } from "../../lib/dockPaneActivation";
import type { FileCommentSelection } from "../../lib/fileComments";
import type { DiffEditBaseRev, DiffFileEditRequest } from "../../lib/diffEditBaseRev";
import { editorCenterModeFamily, type EditorCenterMode } from "../../lib/editorCenterMode";
import { gitBranchesQueryOptions } from "../../lib/gitReactQuery";
import {
  canComposerHandlePanelWidth,
  createResizeDragDeferral,
  resolveComposerMaxPanelWidth,
} from "../../lib/panelResize";
import { projectListDirectoriesQueryOptions } from "../../lib/projectReactQuery";
import { serverConfigQueryOptions } from "../../lib/serverReactQuery";
import { useSidechatShortcut } from "./useSidechatShortcut";
import { waitForSidechatCreator } from "../../lib/sidechatCreatorRegistry";
import { requestComposerFocus } from "../../composerFocusRequestStore";
import {
  prefetchWorkspaceFile,
  resolveDockFileOpenTarget,
  resolveWorkspaceDirectoryOpenTarget,
  resolveWorkspaceFileOpenTarget,
  WorkspaceFileOpenerContext,
  type WorkspaceFileOpener,
} from "../../lib/workspaceFileOpener";
import { showExternalFolderMenu } from "../../lib/externalFolderMenu";
import { requestExplorerReveal } from "../../explorerRevealRequestStore";
import { selectRightDockState, useRightDockStore } from "../../rightDockStore";
import {
  resolveActivePane,
  type RightDockPane,
  type RightDockPaneKind,
  type RightDockThreadState,
} from "../../rightDockStore.logic";
import {
  type SplitDirection,
  type SplitDropSide,
  type SplitViewPanePanelState,
  useSplitViewStore,
} from "../../splitViewStore";
import { useStore } from "../../store";
import { useWorkspacePathsStore } from "../../workspacePathsStore";
import type { SidebarThreadSummary } from "../../types";
import {
  createProjectSelector,
  createSidebarThreadSummariesSelector,
  createSidechatSummariesForSourceSelector,
  createThreadWorkspaceMetadataSelector,
} from "../../storeSelectors";

const EMPTY_SIDEBAR_THREAD_SUMMARIES: readonly SidebarThreadSummary[] = [];
import { sortThreadsForSidebar } from "../Sidebar.logic";
import {
  ChatMountLoader,
  DeferredChatView,
  LazyBrowserPanel,
  LazyDevicePanel,
  LazyDiffPanel,
  noopChatSurfaceAction,
} from "./ChatThreadSurfacePrimitives";
import { FloatingBrowserPanel } from "./FloatingBrowserPanel";
import { shouldRenderFloatingBrowserPanel } from "./floatingBrowserPanel.logic";
import { PanelStateMessage } from "./PanelStateMessage";
import { RightDock, type RightDockHubConfig } from "./RightDock";
import { SidechatDockPane, useSidechatDockPanePruning } from "./SidechatDockPane";
import { SubagentsDockPane } from "./SubagentsDockPane";
import { BackgroundTasksDockPane } from "./BackgroundTasksDockPane";
import {
  buildRightDockPaneLabelOverrides,
  getRightDockPaneMeta,
  resolveRightDockLauncherItems,
} from "./rightDockPaneMeta";
import {
  CHAT_BACKGROUND_CLASS_NAME,
  CHAT_MAIN_CONTENT_SURFACE_CLASS_NAME,
  CHAT_MAIN_VIEWPORT_SHELL_CLASS_NAME,
  CHAT_ROUTE_INSET_SHELL_CLASS_NAME,
} from "./composerPickerStyles";
import { routeSingleDockPaneOpenRequest } from "./dockPaneOpenRequest";
import {
  canvasDockPaneIcons,
  openCanvasPaneForAgent,
  useCanvasPaneOpenRequests,
} from "../canvas/canvasPane";
import { CanvasDockPaneLocked } from "../canvas/CanvasProLocked";
import { useDesignCanvasAccess } from "../canvas/designCanvasAccess";
import {
  selectFloatingBrowserRequested,
  useFloatingBrowserRequestStore,
} from "./floatingBrowserRequestStore";
import { pullRequestDetailInputFromPane } from "../pullRequest/pullRequestDetail.logic";
import { usePullRequestPaneStateIcon } from "../pullRequest/usePullRequestPaneStateIcon";
import { openExternalLink } from "~/lib/linkChips";
import { openPullRequestUrlInDock } from "~/lib/openPullRequestInDock";
import { ChatPaneBody, KeptChatPane } from "./ChatPaneKeepAlive";
import { SidebarInset } from "../ui/sidebar";
import { toastManager } from "../ui/toast";
import { WorkspaceSearchPalette, type WorkspaceSearchPaletteMode } from "../WorkspaceSearchPalette";
import {
  collectParentDirectoryPaths,
  resolveFilePreviewWorkspaceRoot,
  resolveRoutePanelBootstrap,
  stripEditorViewSearchParams,
} from "../../routes/-chatThreadRoute.logic";
import { isShortcutDispatchSuspended, resolveShortcutCommand } from "~/keybindings";
import { isTerminalFocused } from "~/lib/terminalFocus";
import { cn } from "~/lib/utils";
import { useTranslation } from "~/i18n";
import { useGroupPanelClosedStore } from "~/groupPanelClosedStore";
import { selectHubViewState, useHubViewStateStore } from "~/hubViewStateStore";
import {
  resolveEffectiveHubWorkerThreadId,
  resolveNextWaitingHubWorkerId,
  resolvePreviousRecentHubWorkerId,
} from "~/hubViewStateStore.logic";
import { hasOpenDismissibleOverlay } from "~/lib/editableEventTarget";
import { isCodeEditorFocused } from "~/lib/codeEditorFocus";
import { useThreadPullRequests } from "~/hooks/useThreadPullRequests";
import { collectGroupThreadSummaries } from "./project/groupOverview.logic";
import { useHubWorkItems } from "./project/useHubWorkItems";
import { prefetchProjectAgent } from "./project/useProjectAgent";
import { useProjectAgentSummaries } from "./project/useProjectAgentSummaries";
import { useThreadDetailPrewarm } from "../../threadDetailPrewarm";
import {
  HUB_WORKER_PANE_MIN_WIDTH_PX,
  nextHubRightPaneTabRequest,
  resolveHubCoordinatorContext,
  resolveHubWorkerFit,
  type HubCoordinatorContext,
  type HubRightPaneTab,
  type HubRightPaneTabRequest,
  type HubWorkerFit,
} from "./project/hubWorkerPane.logic";
import {
  resolveActiveSingleChatRightSurface,
  resolveUnifiedRightSidebarState,
} from "./rightSurfaceCoordination.logic";

const HubWorkerPane = lazy(() =>
  import("./project/HubWorkerPane").then((module) => ({
    default: module.HubWorkerPane,
  })),
);

const LazyHubProjectPanel = lazy(() =>
  import("./project/ProjectPanel").then((module) => ({
    default: module.ProjectPanel,
  })),
);

const FrozenHubLayer = memo(
  function FrozenHubLayer(props: { readonly isActive: boolean; readonly children: ReactNode }) {
    return <>{props.children}</>;
  },
  (previous, next) => !previous.isActive && !next.isActive,
);

const PullRequestDockPane = lazy(() => import("../pullRequest/PullRequestDockPane"));
const EMPTY_KEYBINDINGS: ResolvedKeybindingsConfig = [];
const EditorWorkspaceView = lazy(() =>
  import("../EditorWorkspaceView").then((module) => ({
    default: module.EditorWorkspaceView,
  })),
);
const DockTerminalPane = lazy(() => import("./DockTerminalPane"));
const ArtifactDockPane = lazy(() => import("../artifacts/ArtifactDockPane"));
const CanvasDockPane = lazy(() => import("../canvas/CanvasDockPane"));
const GitPanel = lazy(() => import("./GitPanel"));
const DockExplorerPane = lazy(() =>
  import("./DockExplorerPane").then((module) => ({
    default: module.DockExplorerPane,
  })),
);
const DockFilePane = lazy(() =>
  import("./DockFilePane").then((module) => ({
    default: module.DockFilePane,
  })),
);

const DIFF_INLINE_DEFAULT_WIDTH = "max(28rem, calc(50vw - 8rem))";
const SINGLE_PANEL_MIN_WIDTH = 26 * 16;

const allowAnySplitDirection = (_direction: SplitDirection) => true;

function resolveDockMaxWidth({ startWidth }: { startWidth: number }) {
  return resolveComposerMaxPanelWidth({
    startWidth,
    minWidth: SINGLE_PANEL_MIN_WIDTH,
    paneScopeId: SINGLE_CHAT_PANE_SCOPE_ID,
  });
}

function resolveHubDockMaxWidth({ startWidth }: { startWidth: number }) {
  return resolveComposerMaxPanelWidth({
    startWidth,
    minWidth: HUB_WORKER_PANE_MIN_WIDTH_PX,
    paneScopeId: SINGLE_CHAT_PANE_SCOPE_ID,
  });
}

function shouldAcceptDockWidth({
  nextWidth,
  wrapper,
}: {
  nextWidth: number;
  wrapper: HTMLElement;
}) {
  const previousSidebarWidth = wrapper.style.getPropertyValue("--sidebar-width");
  return canComposerHandlePanelWidth({
    nextWidth,
    // Dock sidechat panes mount their own composer forms, so the probe is scoped to the main composer.
    paneScopeId: SINGLE_CHAT_PANE_SCOPE_ID,
    applyWidth: (width) => {
      wrapper.style.setProperty("--sidebar-width", `${width}px`);
    },
    resetWidth: () => {
      if (previousSidebarWidth.length > 0) {
        wrapper.style.setProperty("--sidebar-width", previousSidebarWidth);
      } else {
        wrapper.style.removeProperty("--sidebar-width");
      }
    },
  });
}

function RightDockPanePlaceholder(props: { kind: RightDockPaneKind }) {
  const { t } = useTranslation();

  const { label } = getRightDockPaneMeta(props.kind, t);
  return (
    <PanelStateMessage>
      {label} {t("chat:panelIsComingSoon")}
    </PanelStateMessage>
  );
}

function prefetchHubCoordinatorPanes(): void {
  void import("./project/HubWorkerPane");
  void import("./project/ProjectPanel");
  void import("./group/LibraryPanel");
}

export function SingleChatSurface(props: {
  threadId: ThreadId;
  search: DiffRouteSearch;
  projectId: ProjectId | null;
}) {
  const { t } = useTranslation();

  const navigate = useNavigate();
  const createSplitView = useSplitViewStore((store) => store.createFromThread);
  const createSplitViewFromDrop = useSplitViewStore((store) => store.createFromDrop);
  const dockState = useRightDockStore(
    useMemo(() => selectRightDockState(props.threadId), [props.threadId]),
  );
  const openPane = useRightDockStore((store) => store.openPane);
  const toggleSingletonPane = useRightDockStore((store) => store.toggleSingletonPane);
  const closePane = useRightDockStore((store) => store.closePane);
  const removePane = useRightDockStore((store) => store.removePane);
  const movePane = useRightDockStore((store) => store.movePane);
  const setActivePane = useRightDockStore((store) => store.setActivePane);
  const setDockOpen = useRightDockStore((store) => store.setDockOpen);
  const updatePane = useRightDockStore((store) => store.updatePane);
  const activeProject = useStore(
    useMemo(() => createProjectSelector(props.projectId), [props.projectId]),
  );
  const threadWorkspaceMetadata = useStore(
    useMemo(() => createThreadWorkspaceMetadataSelector(props.threadId), [props.threadId]),
  );
  const draftThread = useComposerDraftStore(
    (store) => store.draftThreadsByThreadId[props.threadId] ?? null,
  );
  const isDraftThread = draftThread !== null;
  const workspaceRoot = resolveFilePreviewWorkspaceRoot({
    projectCwd: activeProject?.cwd ?? null,
    threadEnvMode: threadWorkspaceMetadata.envMode ?? draftThread?.envMode ?? null,
    threadWorktreePath: threadWorkspaceMetadata.worktreePath ?? draftThread?.worktreePath ?? null,
    threadWorkingDirectory:
      threadWorkspaceMetadata.workingDirectory ?? draftThread?.workingDirectory ?? null,
  });
  const homeDir = useWorkspacePathsStore((store) => store.homeDir);
  const dockGitRepositoryQuery = useQuery(gitBranchesQueryOptions(workspaceRoot));
  const hasGitRepository = dockGitRepositoryQuery.data?.isRepo === true;
  const dockDiffTotals = useRepoDiffTotals({
    gitCwd: workspaceRoot,
    isGitRepo: hasGitRepository,
  });
  const hasDeviceSupport = useDeviceSupport();
  const dockLauncherItems = resolveRightDockLauncherItems(
    {
      hasWorkspace: workspaceRoot !== null,
      hasGitRepository,
      hasReview: dockDiffTotals.fileCount > 0,
      hasDeviceSupport,
    },
    t,
  );
  const availableDockPaneKinds = dockLauncherItems.map(({ kind }) => kind);
  const projects = useStore((store) => store.projects);
  const threadsHydrated = useStore((store) => store.threadsHydrated);
  const { settings: appSettings } = useAppSettings();
  const { handleNewThread } = useHandleNewThread();
  const queryClient = useQueryClient();
  const lastAppliedRoutePanelSearchKeyRef = useRef<string | null>(null);
  const [editorExpandedDirectories, setEditorExpandedDirectories] = useState<ReadonlySet<string>>(
    () => new Set(readEditorViewState(props.threadId)?.expandedDirectories ?? []),
  );
  const [editorCenterMode, setEditorCenterMode] = useState<EditorCenterMode>(() =>
    props.search.editorFilePath
      ? "file"
      : (readEditorViewState(props.threadId)?.centerMode ?? "diff"),
  );
  const [editorEditTarget, setEditorEditTarget] = useState<{
    filePath: string;
    basePath: string | null;
    baseRev: DiffEditBaseRev;
    returnMode: "file" | "diff";
  } | null>(null);
  const editorViewStateThreadIdRef = useRef(props.threadId);
  const editorViewActive = props.search.view === "editor";
  useEffect(() => {
    if (editorViewStateThreadIdRef.current === props.threadId) {
      return;
    }
    editorViewStateThreadIdRef.current = props.threadId;
    if (!editorViewActive && !props.search.editorFilePath) {
      return;
    }
    const persisted = readEditorViewState(props.threadId);
    // Re-seeded asynchronously: both setters are user-mutable elsewhere, so deriving would mean stamping the thread key in each.
    const timer = window.setTimeout(() => {
      setEditorExpandedDirectories((current) => {
        const next = persisted?.expandedDirectories ?? [];
        return current.size === next.length && next.every((directory) => current.has(directory))
          ? current
          : new Set(next);
      });
      setEditorCenterMode(props.search.editorFilePath ? "file" : (persisted?.centerMode ?? "diff"));
    }, 0);
    return () => window.clearTimeout(timer);
  }, [editorViewActive, props.search.editorFilePath, props.threadId]);
  useEffect(() => {
    if (!editorViewActive) {
      return;
    }
    storeEditorViewState(props.threadId, {
      expandedDirectories: [...editorExpandedDirectories],
      centerMode: editorCenterModeFamily(editorCenterMode),
    });
  }, [editorCenterMode, editorExpandedDirectories, editorViewActive, props.threadId]);
  const [editorDiffPanelState, setEditorDiffPanelState] = useState<
    Pick<SplitViewPanePanelState, "panel" | "diffTurnId" | "diffFilePath">
  >({
    panel: "diff",
    diffTurnId: props.search.diffTurnId ?? null,
    diffFilePath: props.search.diffFilePath ?? null,
  });
  const [editorDiffFiles, setEditorDiffFiles] = useState<ReadonlyArray<FileDiffMetadata>>([]);
  const [editorDiffFilesLoading, setEditorDiffFilesLoading] = useState(false);
  const [editorDiffOptionsControl, setEditorDiffOptionsControl] = useState<ReactNode | null>(null);
  const [editorDiffVisibleFilePath, setEditorDiffVisibleFilePath] = useState<string | null>(null);
  const [searchPaletteOpen, setSearchPaletteOpen] = useState(false);
  const [searchPaletteMode, setSearchPaletteMode] = useState<WorkspaceSearchPaletteMode>("files");
  const floatingBrowserRequested = useFloatingBrowserRequestStore(
    useMemo(() => selectFloatingBrowserRequested(props.threadId), [props.threadId]),
  );
  const requestFloatingBrowser = useFloatingBrowserRequestStore((store) => store.request);
  const dismissFloatingBrowserForThread = useFloatingBrowserRequestStore((store) => store.dismiss);
  const dismissFloatingBrowser = useCallback(() => {
    dismissFloatingBrowserForThread(props.threadId);
  }, [dismissFloatingBrowserForThread, props.threadId]);

  const activePane = resolveActivePane(dockState);
  const floatingBrowserVisible = shouldRenderFloatingBrowserPanel({
    hostThreadId: props.threadId,
    floatingThreadId: floatingBrowserRequested ? props.threadId : null,
    dockBrowserVisible: dockState.open && activePane?.kind === "browser",
  });
  const {
    activePaneRuntimeMode,
    requestActivePaneLive: requestActiveDockPaneLive,
    requestImmediateHydration: requestImmediateDockHydration,
  } = useDockPaneRuntimeActivation({
    threadId: props.threadId,
    activePane,
  });

  const chatPanelState: SplitViewPanePanelState = {
    panel:
      activePane && (activePane.kind === "browser" || activePane.kind === "diff")
        ? activePane.kind
        : null,
    diffTurnId: activePane?.kind === "diff" ? activePane.diffTurnId : null,
    diffFilePath: activePane?.kind === "diff" ? activePane.diffFilePath : null,
    hasOpenedPanel: dockState.panes.length > 0,
    lastOpenPanel: "browser",
  };

  const handleToggleDiff = () => {
    requestImmediateDockHydration("diff");
    toggleSingletonPane(props.threadId, { kind: "diff" });
  };
  const handleToggleBrowser = () => {
    requestImmediateDockHydration("browser");
    toggleSingletonPane(props.threadId, { kind: "browser" });
  };
  const handleToggleDevice = () => {
    requestImmediateDockHydration("device");
    toggleSingletonPane(props.threadId, { kind: "device" });
  };
  const [dockMotionEpoch, setDockMotionEpoch] = useState(0);
  const handleCloseRightDock = useCallback(() => {
    if (dockState.open) {
      setDockMotionEpoch((value) => value + 1);
      setDockOpen(props.threadId, false);
    }
  }, [dockState.open, props.threadId, setDockOpen]);
  const handleToggleDockTerminal = () => {
    requestImmediateDockHydration("terminal");
    toggleDockTerminalPane(props.threadId);
  };
  const handleOpenBrowserUrl = () => {
    requestImmediateDockHydration("browser");
    openPane(props.threadId, { kind: "browser" });
  };
  const handleOpenTurnDiff = (turnId: TurnId, filePath?: string) => {
    requestImmediateDockHydration("diff");
    openPane(props.threadId, {
      kind: "diff",
      diffTurnId: turnId,
      diffFilePath: filePath ?? null,
    });
  };
  const handleOpenWorkspaceSearchFile = useCallback(
    (relativePath: string) => {
      requestImmediateDockHydration("file");
      openPane(props.threadId, { kind: "file", filePath: relativePath });
    },
    [requestImmediateDockHydration, openPane, props.threadId],
  );

  const handleOpenWorkspaceSearchDirectory = useCallback(
    (relativePath: string) => {
      requestImmediateDockHydration("explorer");
      openPane(props.threadId, { kind: "explorer" });
      requestExplorerReveal(props.threadId, relativePath);
    },
    [requestImmediateDockHydration, openPane, props.threadId],
  );

  // Registered with capture so it wins over page-level defaults (print, browser find) while the chat surface is mounted.
  const shortcutConfig = useQuery(serverConfigQueryOptions());
  const searchKeybindings = shortcutConfig.data?.keybindings ?? EMPTY_KEYBINDINGS;
  useEffect(() => {
    if (editorViewActive) return;

    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.repeat || isShortcutDispatchSuspended()) return;
      const command = resolveShortcutCommand(event, searchKeybindings, {
        context: { terminalFocus: isTerminalFocused() },
      });
      const mode =
        command === "search.files" ? "files" : command === "search.content" ? "snippets" : null;
      if (mode === null) return;
      event.preventDefault();
      event.stopPropagation();
      setSearchPaletteMode(mode);
      setSearchPaletteOpen(true);
    };
    window.addEventListener("keydown", onKeyDown, { capture: true });
    return () => window.removeEventListener("keydown", onKeyDown, { capture: true });
  }, [editorViewActive, searchKeybindings]);

  const handleOpenEditorView = () => {
    void navigate({
      to: "/$threadId",
      params: { threadId: props.threadId },
      search: (previous) => ({
        ...stripDiffSearchParams(previous),
        hubWorker: undefined,
        view: "editor",
        ...(props.search.editorFilePath ? { editorFilePath: props.search.editorFilePath } : {}),
      }),
    });
  };

  // These chat actions change state on the same route, so the router blocker cannot see them and the editor's dirty guard runs.
  const editorLeaveGuardRef = useRef<EditorLeaveGuard | null>(null);
  const guardEditorLeave = (run: () => void) => {
    const guard = editorLeaveGuardRef.current;
    if (guard) {
      guard.guardLeavingEdit(run);
    } else {
      run();
    }
  };

  const handleCloseEditorView = () => {
    void navigate({
      to: "/$threadId",
      params: { threadId: props.threadId },
      search: (previous) => stripEditorViewSearchParams(stripDiffSearchParams(previous)),
    });
  };

  const handleSelectEditorFile = (filePath: string, beforeOpen?: () => void) =>
    guardEditorLeave(() => {
      beforeOpen?.();
      setEditorCenterMode("file");
      setEditorEditTarget(null);
      void navigate({
        to: "/$threadId",
        params: { threadId: props.threadId },
        replace: true,
        search: (previous) => ({
          ...stripDiffSearchParams(previous),
          view: "editor",
          editorFilePath: filePath,
        }),
      });
    });

  const handleToggleEditorDirectory = (directoryPath: string) => {
    setEditorExpandedDirectories((previous) => {
      const next = new Set(previous);
      if (next.has(directoryPath)) {
        next.delete(directoryPath);
      } else {
        next.add(directoryPath);
      }
      return next;
    });
  };

  const handleEditFileInEditorView = (filePath: string, beforeOpen?: () => void) =>
    guardEditorLeave(() => {
      beforeOpen?.();
      setEditorEditTarget({
        filePath,
        basePath: null,
        baseRev: { rev: "HEAD" },
        returnMode: "file",
      });
      setEditorCenterMode("fileEdit");
    });

  const handleEditDiffFileInEditorView = (request: DiffFileEditRequest) =>
    guardEditorLeave(() => {
      setEditorEditTarget({
        filePath: request.filePath,
        basePath: request.basePath ?? null,
        baseRev: request.baseRev,
        returnMode: "diff",
      });
      setEditorCenterMode(request.mode === "diff" ? "diffEdit" : "fileEdit");
    });

  const handleCloseEditorEdit = () => {
    setEditorCenterMode(editorEditTarget?.returnMode ?? "file");
    setEditorEditTarget(null);
  };

  const handleEditDiffFileFromDock = (request: DiffFileEditRequest) => {
    handleEditDiffFileInEditorView(request);
    void navigate({
      to: "/$threadId",
      params: { threadId: props.threadId },
      search: (previous) => ({
        ...stripDiffSearchParams(previous),
        view: "editor",
      }),
    });
  };

  const handleEditorToggleDiff = () =>
    guardEditorLeave(() => {
      setEditorEditTarget(null);
      setEditorCenterMode((current) =>
        editorCenterModeFamily(current) === "diff" && props.search.editorFilePath ? "file" : "diff",
      );
    });

  const handleEditorOpenTurnDiff = (turnId: TurnId, filePath?: string) =>
    guardEditorLeave(() => {
      setEditorCenterMode("diff");
      setEditorEditTarget(null);
      setEditorDiffPanelState({
        panel: "diff",
        diffTurnId: turnId,
        diffFilePath: filePath ?? null,
      });
    });

  const handleUpdateEditorDiffPanelState = useCallback(
    (patch: Partial<Pick<SplitViewPanePanelState, "panel" | "diffTurnId" | "diffFilePath">>) => {
      setEditorDiffPanelState((previous) => ({
        panel: "diff",
        diffTurnId: "diffTurnId" in patch ? (patch.diffTurnId ?? null) : previous.diffTurnId,
        diffFilePath:
          "diffFilePath" in patch ? (patch.diffFilePath ?? null) : previous.diffFilePath,
      }));
    },
    [],
  );
  const handleEditorDiffFilesChange = (
    files: ReadonlyArray<FileDiffMetadata>,
    isLoading: boolean,
  ) => {
    setEditorDiffFiles(files);
    setEditorDiffFilesLoading(isLoading);
  };
  const handleEditorDiffVisibleFileChange = (filePath: string | null) => {
    setEditorDiffVisibleFilePath(filePath);
  };
  const handleSelectEditorDiffFile = (filePath: string) =>
    guardEditorLeave(() => {
      setEditorCenterMode("diff");
      setEditorEditTarget(null);
      setEditorDiffPanelState((previous) => ({
        ...previous,
        panel: "diff",
        diffFilePath: filePath,
      }));
    });
  const handleReferenceInChat = (reference: ChatFileReference) => {
    appendChatFileReference(props.threadId, reference);
  };
  const handleAskWhyInChat = (reference: ChatFileReference) => {
    appendComposerPromptText(props.threadId, buildWhyLinesPrompt(reference));
  };
  const handleCommentInChat = (comment: FileCommentSelection) => {
    addChatFileComment(props.threadId, comment);
  };

  const prefetchOpenerFile = (path: string) => {
    if (!workspaceRoot || resolveWorkspaceDirectoryOpenTarget(path, workspaceRoot) !== null) {
      return;
    }
    const relativePath = resolveWorkspaceFileOpenTarget(path, workspaceRoot);
    if (relativePath) {
      prefetchWorkspaceFile(queryClient, workspaceRoot, relativePath);
    }
  };
  const handoffFolderExternally = (path: string, position?: { x: number; y: number }): void => {
    void showExternalFolderMenu({ path, position });
  };
  const openDockDirectory = (path: string, position?: { x: number; y: number }): boolean => {
    const workspacePath = resolveWorkspaceFileOpenTarget(path, workspaceRoot);
    if (workspacePath) {
      requestImmediateDockHydration("explorer");
      openPane(props.threadId, { kind: "explorer" });
      requestExplorerReveal(props.threadId, workspacePath);
      return true;
    }
    handoffFolderExternally(path, position);
    return true;
  };
  const dockFileOpenerLatest: WorkspaceFileOpener = {
    openFile: (path, beforeOpen) => {
      const directoryPath = resolveWorkspaceDirectoryOpenTarget(path, workspaceRoot);
      if (directoryPath !== null) {
        beforeOpen?.();
        requestImmediateDockHydration("explorer");
        openPane(props.threadId, { kind: "explorer" });
        requestExplorerReveal(props.threadId, directoryPath);
        return true;
      }
      const targetPath = resolveDockFileOpenTarget(path, workspaceRoot);
      if (!targetPath) {
        return false;
      }
      beforeOpen?.();
      requestImmediateDockHydration("file");
      openPane(props.threadId, { kind: "file", filePath: targetPath });
      return true;
    },
    openFileReference: async (path, beforeOpen, position) => {
      const directoryPath = resolveWorkspaceDirectoryOpenTarget(path, workspaceRoot);
      if (directoryPath !== null) {
        beforeOpen?.();
        requestImmediateDockHydration("explorer");
        openPane(props.threadId, { kind: "explorer" });
        requestExplorerReveal(props.threadId, directoryPath);
        return true;
      }
      const targetPath = resolveDockFileOpenTarget(path, workspaceRoot);
      if (!targetPath) {
        return false;
      }
      const openFilePane = () => {
        beforeOpen?.();
        requestImmediateDockHydration("file");
        openPane(props.threadId, { kind: "file", filePath: targetPath });
      };
      const api = readNativeApi();
      if (!api) {
        openFilePane();
        return true;
      }
      try {
        const entry = await api.projects.resolveEntry({
          path: targetPath,
          ...(workspaceRoot ? { cwd: workspaceRoot } : {}),
        });
        if (entry.kind === "directory") {
          return openDockDirectory(path, position);
        }
      } catch {}
      openFilePane();
      return true;
    },
    prefetchFile: prefetchOpenerFile,
  };
  const dockFileOpenerRef = useRef<WorkspaceFileOpener>(dockFileOpenerLatest);
  useLayoutEffect(() => {
    dockFileOpenerRef.current = dockFileOpenerLatest;
  });
  const dockFileOpener = useMemo<WorkspaceFileOpener>(
    () => ({
      openFile: (path, beforeOpen) => dockFileOpenerRef.current.openFile(path, beforeOpen),
      openFileReference: (path, beforeOpen, position) =>
        dockFileOpenerRef.current.openFileReference
          ? dockFileOpenerRef.current.openFileReference(path, beforeOpen, position)
          : Promise.resolve(dockFileOpenerRef.current.openFile(path, beforeOpen)),
      prefetchFile: (path) => dockFileOpenerRef.current.prefetchFile?.(path),
    }),
    [],
  );
  const handleDockOpenDirectory = (paneId: string, path: string): boolean => {
    closePane(props.threadId, paneId);
    return openDockDirectory(path);
  };
  const editorFileOpener: WorkspaceFileOpener = {
    openFile: (path, beforeOpen) => {
      if (!workspaceRoot) {
        return false;
      }
      const relativePath = resolveWorkspaceFileOpenTarget(path, workspaceRoot);
      if (!relativePath) {
        return false;
      }
      handleSelectEditorFile(relativePath, beforeOpen);
      return true;
    },
    openFileReference: async (path, beforeOpen, position) => {
      if (!workspaceRoot) {
        return false;
      }
      const relativePath = resolveWorkspaceFileOpenTarget(path, workspaceRoot);
      if (!relativePath) {
        return false;
      }
      const api = readNativeApi();
      if (api) {
        try {
          const entry = await api.projects.resolveEntry({
            cwd: workspaceRoot,
            path: relativePath,
          });
          if (entry.kind === "directory") {
            handoffFolderExternally(path, position);
            return true;
          }
        } catch {}
      }
      handleSelectEditorFile(relativePath, beforeOpen);
      return true;
    },
    prefetchFile: prefetchOpenerFile,
  };

  const handleSplitSurface = () => {
    if (!props.projectId) return;
    const splitViewId = createSplitView({
      sourceThreadId: props.threadId,
      ownerProjectId: props.projectId,
    });
    startTransition(() => {
      void navigate({
        to: "/$threadId",
        params: { threadId: props.threadId },
        replace: true,
        search: () => ({ splitViewId }),
      });
    });
  };

  const handleDropThread = (payload: {
    threadId: ThreadId;
    direction: SplitDirection;
    side: SplitDropSide;
  }) => {
    if (!props.projectId) return;
    if (payload.threadId === props.threadId) return;
    const splitViewId = createSplitViewFromDrop({
      sourceThreadId: props.threadId,
      ownerProjectId: props.projectId,
      droppedThreadId: payload.threadId,
      direction: payload.direction,
      side: payload.side,
    });
    startTransition(() => {
      void navigate({
        to: "/$threadId",
        params: { threadId: payload.threadId },
        replace: true,
        search: () => ({ splitViewId }),
      });
    });
  };

  useEffect(() => {
    const { nextAppliedSearchKey, panelPatch } = resolveRoutePanelBootstrap({
      scopeId: props.threadId,
      search: props.search,
      lastAppliedSearchKey: lastAppliedRoutePanelSearchKeyRef.current,
    });

    lastAppliedRoutePanelSearchKeyRef.current = nextAppliedSearchKey;
    if (!panelPatch) {
      return;
    }

    if (panelPatch.panel === "browser") {
      requestImmediateDockHydration("browser");
      openPane(props.threadId, { kind: "browser" });
    } else if (panelPatch.panel === "diff") {
      requestImmediateDockHydration("diff");
      openPane(props.threadId, {
        kind: "diff",
        diffTurnId: panelPatch.diffTurnId ?? null,
        diffFilePath: panelPatch.diffFilePath ?? null,
      });
    } else {
      setDockOpen(props.threadId, false);
    }
    void navigate({
      to: "/$threadId",
      params: { threadId: props.threadId },
      replace: true,
      search: (previous) => stripDiffSearchParams(previous),
    });
  }, [
    navigate,
    openPane,
    props.search,
    props.threadId,
    requestImmediateDockHydration,
    setDockOpen,
  ]);

  useBrowserPanelDesktopBridge({
    onToggle: () => {
      requestImmediateDockHydration("browser");
      toggleSingletonPane(props.threadId, { kind: "browser" });
    },
    onOpen: (requestedThreadId) => {
      routeSingleDockPaneOpenRequest({
        currentThreadId: props.threadId,
        requestedThreadId,
        requestImmediateHydration: () => requestImmediateDockHydration("browser"),
        openPane: requestFloatingBrowser,
      });
    },
  });

  useDevicePaneOpenRequests({
    onOpenPaneRequested:
      hasDeviceSupport && appSettings.autoOpenDevicePane
        ? (event) => {
            routeSingleDockPaneOpenRequest({
              currentThreadId: props.threadId,
              requestedThreadId: event.threadId,
              requestImmediateHydration: () => requestImmediateDockHydration("device"),
              openPane: (threadId) => openPane(threadId, { kind: "device" }),
            });
          }
        : null,
  });
  const canvasAccess = useDesignCanvasAccess();
  useCanvasPaneOpenRequests({
    onOpenPaneRequested:
      canvasAccess === "granted"
        ? (request) =>
            openCanvasPaneForAgent({
              currentThreadId: props.threadId,
              request,
              requestImmediateHydration: () => requestImmediateDockHydration("canvas"),
            })
        : null,
  });
  const excludedThreadIds = new Set<ThreadId>([props.threadId]);

  const threadIds = useStore((state) => state.threadIds);
  const existingThreadIds = useMemo(() => new Set(threadIds), [threadIds]);
  const draftThreadsByThreadId = useComposerDraftStore((store) => store.draftThreadsByThreadId);
  const knownHubWorkerThreadIds = useMemo(() => {
    const ids = new Set<ThreadId>(existingThreadIds);
    for (const id of Object.keys(draftThreadsByThreadId)) {
      ids.add(id as ThreadId);
    }
    return ids;
  }, [draftThreadsByThreadId, existingThreadIds]);
  const { summariesByProjectId, loaded: hubSummariesLoaded } = useProjectAgentSummaries();
  const baseHubCoordinatorContext = useMemo(
    () =>
      resolveHubCoordinatorContext({
        routeThreadId: props.threadId,
        projectId: props.projectId,
        summariesByProjectId,
      }),
    [props.projectId, props.threadId, summariesByProjectId],
  );
  const needsThreadSummaries = baseHubCoordinatorContext !== null || dockState.panes.length > 0;
  const selectThreadSummaries = useMemo(() => createSidebarThreadSummariesSelector(), []);
  const threadSummaries = useStore((state) =>
    needsThreadSummaries ? selectThreadSummaries(state) : EMPTY_SIDEBAR_THREAD_SUMMARIES,
  );
  const hubWorkItems = useHubWorkItems(baseHubCoordinatorContext?.projectId ?? null);
  const hubCoordinatorContext = useMemo(
    () =>
      baseHubCoordinatorContext
        ? resolveHubCoordinatorContext({
            routeThreadId: props.threadId,
            projectId: baseHubCoordinatorContext.projectId,
            summariesByProjectId,
            hubWorkItems,
          })
        : null,
    [baseHubCoordinatorContext, hubWorkItems, props.threadId, summariesByProjectId],
  );
  const surfaceRootRef = useRef<HTMLDivElement>(null);
  const hubProjectId = hubCoordinatorContext?.projectId ?? null;
  const hubPanelClosed = useGroupPanelClosedStore((state) =>
    hubProjectId !== null ? state.closedProjectIds.includes(hubProjectId) : false,
  );
  const setGroupPanelClosed = useGroupPanelClosedStore((state) => state.setGroupPanelClosed);
  const hubViewState = useHubViewStateStore(selectHubViewState(hubProjectId));
  const setHubOpenWorkerThreadId = useHubViewStateStore((state) => state.setOpenWorkerThreadId);
  const setHubActiveTab = useHubViewStateStore((state) => state.setActiveTab);
  const setHubRightPaneZoomed = useHubViewStateStore((state) => state.setRightPaneZoomed);
  const toggleHubRightPaneZoomed = useHubViewStateStore((state) => state.toggleRightPaneZoomed);
  const recordVisitedCoordinator = useHubViewStateStore((state) => state.recordVisitedCoordinator);

  const [chatScratchpadState, setChatScratchpadState] = useState<{
    threadId: ThreadId;
    surface: "environment" | "library" | null;
  }>({ threadId: props.threadId, surface: null });
  const activeChatScratchpadSurface =
    chatScratchpadState.threadId === props.threadId ? chatScratchpadState.surface : null;
  const handleScratchpadSurfaceChange = useCallback(
    (surface: "environment" | "library" | null) => {
      setChatScratchpadState({ threadId: props.threadId, surface });
    },
    [props.threadId, setChatScratchpadState],
  );

  useEffect(() => {
    if (!hubCoordinatorContext) {
      return;
    }
    recordVisitedCoordinator(hubCoordinatorContext.coordinatorThreadId);
  }, [hubCoordinatorContext, recordVisitedCoordinator]);

  const requestedHubWorkerId =
    props.search.view === "editor" ? null : (props.search.hubWorker ?? null);
  const [routeWorkerTracker, setRouteWorkerTracker] = useState<{
    threadId: ThreadId;
    urlHubWorkerId: ThreadId | null;
    suppressed: boolean;
  }>({
    threadId: props.threadId,
    urlHubWorkerId: requestedHubWorkerId,
    suppressed: false,
  });
  if (
    routeWorkerTracker.threadId !== props.threadId ||
    routeWorkerTracker.urlHubWorkerId !== requestedHubWorkerId
  ) {
    const sameThreadCleared =
      routeWorkerTracker.threadId === props.threadId &&
      routeWorkerTracker.urlHubWorkerId !== null &&
      requestedHubWorkerId === null;
    setRouteWorkerTracker({
      threadId: props.threadId,
      urlHubWorkerId: requestedHubWorkerId,
      suppressed: sameThreadCleared,
    });
  }
  const suppressRememberedRestore =
    routeWorkerTracker.threadId === props.threadId && routeWorkerTracker.suppressed;
  const archivedThreadIds = useMemo(
    () =>
      new Set(
        threadSummaries
          .filter((thread) => (thread.archivedAt ?? null) !== null)
          .map((thread) => thread.id),
      ),
    [threadSummaries],
  );
  const hubWorkerResolution = resolveEffectiveHubWorkerThreadId({
    hasHubCoordinator: hubCoordinatorContext !== null,
    isEditorView: props.search.view === "editor",
    coordinatorThreadId: props.threadId,
    urlHubWorkerId: requestedHubWorkerId,
    rememberedWorkerThreadId: hubViewState.openWorkerThreadId,
    hubPanelClosed,
    rightDockOpen: hubCoordinatorContext !== null ? activePane !== null : dockState.open,
    scratchpadOpen: activeChatScratchpadSurface !== null,
    existingThreadIds: knownHubWorkerThreadIds,
    archivedThreadIds,
    threadsHydrated,
    suppressRememberedRestore,
  });
  const activeHubWorkerThreadId = hubWorkerResolution.activeWorkerThreadId;
  const projectCwdById = useMemo(
    () => new Map(projects.map((project) => [project.id, project.cwd] as const)),
    [projects],
  );
  const hubWorkerQueuedThreadIds = useMemo(
    () =>
      new Set(
        hubWorkItems
          .filter(
            (item) =>
              item.workerThreadId !== null &&
              (item.state === "queued" || item.state === "starting"),
          )
          .map((item) => item.workerThreadId!),
      ),
    [hubWorkItems],
  );
  const hubWorkerPrThreads = useMemo(() => {
    if (!hubCoordinatorContext || !activeHubWorkerThreadId) {
      return [];
    }
    const collected = collectGroupThreadSummaries({
      threads: threadSummaries,
      groupProjectId: hubCoordinatorContext.projectId,
      memberThreadIds: hubCoordinatorContext.memberThreadIds,
      coordinatorThreadId: hubCoordinatorContext.coordinatorThreadId,
    });
    if (collected.some((thread) => thread.id === activeHubWorkerThreadId)) {
      return collected;
    }
    const activeWorker = threadSummaries.find((thread) => thread.id === activeHubWorkerThreadId);
    return activeWorker ? [...collected, activeWorker] : collected;
  }, [activeHubWorkerThreadId, hubCoordinatorContext, threadSummaries]);
  const hubWorkerPullRequestsByThreadId = useThreadPullRequests({
    threads: hubWorkerPrThreads,
    projectCwdById,
  });

  const routedWorkerId = hubWorkerResolution.source === "url" ? activeHubWorkerThreadId : null;
  useEffect(() => {
    if (hubProjectId !== null && routedWorkerId !== null) {
      setGroupPanelClosed(hubProjectId, false);
    }
  }, [hubProjectId, routedWorkerId, setGroupPanelClosed]);

  useEffect(() => {
    if (hubProjectId === null) {
      return;
    }
    if (hubWorkerResolution.shouldClearRemembered) {
      setHubOpenWorkerThreadId(hubProjectId, null);
      return;
    }
    if (hubWorkerResolution.source === "url" && activeHubWorkerThreadId !== null) {
      if (hubViewState.openWorkerThreadId !== activeHubWorkerThreadId) {
        setHubOpenWorkerThreadId(hubProjectId, activeHubWorkerThreadId);
      }
      return;
    }
    if (
      hubWorkerResolution.source === "remembered" &&
      activeHubWorkerThreadId !== null &&
      requestedHubWorkerId === null
    ) {
      void navigate({
        to: "/$threadId",
        params: { threadId: props.threadId },
        replace: true,
        search: (previous) => ({ ...previous, hubWorker: activeHubWorkerThreadId }),
      });
    }
  }, [
    activeHubWorkerThreadId,
    hubProjectId,
    hubViewState.openWorkerThreadId,
    hubWorkerResolution.shouldClearRemembered,
    hubWorkerResolution.source,
    navigate,
    props.threadId,
    requestedHubWorkerId,
    setHubOpenWorkerThreadId,
  ]);

  useEffect(() => {
    if (!requestedHubWorkerId || activeHubWorkerThreadId !== null) {
      return;
    }
    if (!threadsHydrated || !hubSummariesLoaded) {
      return;
    }
    void navigate({
      to: "/$threadId",
      params: { threadId: props.threadId },
      replace: true,
      search: (previous) => ({ ...previous, hubWorker: undefined }),
    });
  }, [
    activeHubWorkerThreadId,
    hubSummariesLoaded,
    navigate,
    props.threadId,
    requestedHubWorkerId,
    threadsHydrated,
  ]);

  const activeRightSurface = resolveActiveSingleChatRightSurface({
    rightDockOpen: dockState.open,
    hasHubCoordinator: hubCoordinatorContext !== null,
    activeHubWorkerThreadId,
    hubPanelClosed,
    chatAuxiliarySurface: activeChatScratchpadSurface,
  });
  const unifiedSidebar = resolveUnifiedRightSidebarState({
    hasHubCoordinator: hubCoordinatorContext !== null,
    activeRightSurface,
    hubActiveTab: hubViewState.activeTab,
    activeHubWorkerThreadId,
    activeDockPane: activePane,
  });

  useEffect(() => {
    if (!hubCoordinatorContext) return;
    prefetchProjectAgent(hubCoordinatorContext.projectId);
    prefetchHubCoordinatorPanes();
  }, [hubCoordinatorContext]);

  const { prewarmThreadDetailForActivation } = useThreadDetailPrewarm();
  const [retainedHubLayer, setRetainedHubLayer] = useState<{
    readonly context: HubCoordinatorContext;
    readonly projectName: string;
    readonly workspacePath: string;
    readonly defaultModelSelection: ModelSelection | null;
  } | null>(null);
  const currentHubProjectName = activeProject?.name ?? "Hub";
  const currentHubWorkspacePath = activeProject?.cwd ?? "";
  const currentHubDefaultModelSelection = activeProject?.defaultModelSelection ?? null;
  if (
    hubCoordinatorContext !== null &&
    (retainedHubLayer === null ||
      retainedHubLayer.context.projectId !== hubCoordinatorContext.projectId ||
      retainedHubLayer.context.coordinatorThreadId !== hubCoordinatorContext.coordinatorThreadId ||
      retainedHubLayer.projectName !== currentHubProjectName ||
      retainedHubLayer.workspacePath !== currentHubWorkspacePath ||
      retainedHubLayer.defaultModelSelection !== currentHubDefaultModelSelection)
  ) {
    setRetainedHubLayer({
      context: hubCoordinatorContext,
      projectName: currentHubProjectName,
      workspacePath: currentHubWorkspacePath,
      defaultModelSelection: currentHubDefaultModelSelection,
    });
  }
  const effectiveHubLayer =
    hubCoordinatorContext !== null
      ? {
          context: hubCoordinatorContext,
          projectName: currentHubProjectName,
          workspacePath: currentHubWorkspacePath,
          defaultModelSelection: currentHubDefaultModelSelection,
        }
      : retainedHubLayer;

  const [retainedHubWorkerThreadId, setRetainedHubWorkerThreadId] = useState<ThreadId | null>(null);
  if (activeHubWorkerThreadId !== null && retainedHubWorkerThreadId !== activeHubWorkerThreadId) {
    setRetainedHubWorkerThreadId(activeHubWorkerThreadId);
  }
  const warmHubWorkerThreadId =
    activeHubWorkerThreadId ??
    (retainedHubWorkerThreadId !== null &&
    retainedHubWorkerThreadId !== props.threadId &&
    knownHubWorkerThreadIds.has(retainedHubWorkerThreadId)
      ? retainedHubWorkerThreadId
      : null);

  const [hubWorkerFit, setHubWorkerFit] = useState<HubWorkerFit>(() =>
    resolveHubWorkerFit(
      typeof window === "undefined" ? 1280 : Math.max(window.innerWidth - 260, 320),
    ),
  );
  useLayoutEffect(() => {
    const el = surfaceRootRef.current;
    if (!el) {
      return;
    }
    const update = () => setHubWorkerFit(resolveHubWorkerFit(el.clientWidth));
    const deferred = createResizeDragDeferral(update);
    update();
    const observer = new ResizeObserver(deferred.run);
    observer.observe(el);
    return () => {
      observer.disconnect();
      deferred.dispose();
    };
  }, []);

  const hubRightPaneZoomed = hubViewState.rightPaneZoomed && hubWorkerFit === "side-by-side";
  const handleToggleHubRightPaneZoom = useCallback(() => {
    if (hubProjectId === null || hubWorkerFit !== "side-by-side") {
      return;
    }
    toggleHubRightPaneZoomed(hubProjectId);
  }, [hubProjectId, hubWorkerFit, toggleHubRightPaneZoomed]);

  const [focusedHubPane, setFocusedHubPane] = useState<"coordinator" | "worker">("coordinator");
  const handleOpenHubWorker = useCallback(
    (workerThreadId: ThreadId) => {
      prewarmThreadDetailForActivation(workerThreadId);
      if (dockState.open) {
        setDockOpen(props.threadId, false);
      }
      if (activeChatScratchpadSurface !== null) {
        setChatScratchpadState({ threadId: props.threadId, surface: null });
      }
      if (hubProjectId !== null) {
        if (hubPanelClosed) {
          setGroupPanelClosed(hubProjectId, false);
        }
        if (hubViewState.activeTab !== "activity") {
          setHubActiveTab(hubProjectId, "activity");
        }
      }
      setFocusedHubPane((current) => (current === "worker" ? current : "worker"));
      void navigate({
        to: "/$threadId",
        params: { threadId: props.threadId },
        replace: activeHubWorkerThreadId !== null,
        search: (previous) => ({
          ...stripDiffSearchParams(previous),
          hubWorker: workerThreadId,
        }),
      });
    },
    [
      activeChatScratchpadSurface,
      activeHubWorkerThreadId,
      dockState.open,
      hubPanelClosed,
      hubProjectId,
      hubViewState.activeTab,
      navigate,
      prewarmThreadDetailForActivation,
      props.threadId,
      setChatScratchpadState,
      setDockOpen,
      setFocusedHubPane,
      setGroupPanelClosed,
      setHubActiveTab,
    ],
  );
  const [requestedHubPanelTab, setRequestedHubPanelTab] = useState<HubRightPaneTabRequest | null>(
    null,
  );
  const [requestedHubLibrarySeq, setRequestedHubLibrarySeq] = useState(0);
  const scopedRequestedHubPanelTab =
    requestedHubPanelTab?.threadId === props.threadId ? requestedHubPanelTab : null;
  const handleCloseHubWorkerToTab = useCallback(
    (tab: HubRightPaneTab) => {
      if (hubProjectId !== null) {
        setGroupPanelClosed(hubProjectId, false);
        setHubOpenWorkerThreadId(hubProjectId, null);
        setHubActiveTab(hubProjectId, tab);
      }
      setRequestedHubPanelTab((previous) =>
        nextHubRightPaneTabRequest(previous, tab, props.threadId),
      );
      setFocusedHubPane("coordinator");
      void navigate({
        to: "/$threadId",
        params: { threadId: props.threadId },
        replace: true,
        search: (previous) => ({ ...previous, hubWorker: undefined }),
      });
    },
    [
      hubProjectId,
      navigate,
      props.threadId,
      setGroupPanelClosed,
      setHubActiveTab,
      setHubOpenWorkerThreadId,
    ],
  );
  const handleCreateHubWorkerThread = useCallback(() => {
    if (!hubCoordinatorContext) return;
    const targetProjectId = hubCoordinatorContext.projectId;
    void handleNewThread(
      targetProjectId,
      {
        fresh: true,
        envMode: "local",
        branch: null,
        worktreePath: null,
        workingDirectory: null,
      },
      { deferNavigation: true },
    )
      .then((createdThreadId) => {
        if (!createdThreadId) {
          toastManager.add({
            type: "error",
            title: t("chat:unableToPrepareANewHubChat"),
          });
          return;
        }
        handleOpenHubWorker(createdThreadId);
        requestComposerFocus(createdThreadId);
      })
      .catch((error: unknown) => {
        toastManager.add({
          type: "error",
          title: t("chat:unableToPrepareANewHubChat"),
          description: error instanceof Error ? error.message : undefined,
        });
      });
  }, [handleNewThread, handleOpenHubWorker, hubCoordinatorContext, t]);
  const handleCloseHubWorker = useCallback(() => {
    if (hubProjectId !== null) {
      setHubOpenWorkerThreadId(hubProjectId, null);
    }
    setFocusedHubPane("coordinator");
    void navigate({
      to: "/$threadId",
      params: { threadId: props.threadId },
      replace: true,
      search: (previous) => ({ ...previous, hubWorker: undefined }),
    });
    requestComposerFocus(props.threadId);
  }, [hubProjectId, navigate, props.threadId, setHubOpenWorkerThreadId]);
  const handleToggleUnifiedHubSidebar = useCallback(
    (open: boolean) => {
      if (hubProjectId === null) return;
      setGroupPanelClosed(hubProjectId, !open);
      if (open) {
        setChatScratchpadState({ threadId: props.threadId, surface: null });
        return;
      }
      setHubRightPaneZoomed(hubProjectId, false);
      if (dockState.open) {
        setDockOpen(props.threadId, false);
      }
      if (activeHubWorkerThreadId !== null) {
        setFocusedHubPane("coordinator");
        requestComposerFocus(props.threadId);
      }
    },
    [
      activeHubWorkerThreadId,
      dockState.open,
      hubProjectId,
      props.threadId,
      setChatScratchpadState,
      setDockOpen,
      setGroupPanelClosed,
      setHubRightPaneZoomed,
    ],
  );
  const handleToggleHubRightPane = useCallback(
    (open: boolean) => {
      if (hubProjectId === null) return;
      if (open) {
        setGroupPanelClosed(hubProjectId, false);
        setChatScratchpadState({ threadId: props.threadId, surface: null });
        if (dockState.open) {
          setDockOpen(props.threadId, false);
        }
        return;
      }
      handleToggleUnifiedHubSidebar(false);
    },
    [
      dockState.open,
      handleToggleUnifiedHubSidebar,
      hubProjectId,
      props.threadId,
      setChatScratchpadState,
      setDockOpen,
      setGroupPanelClosed,
    ],
  );
  const handleToggleRightDock = () => {
    if (hubCoordinatorContext && hubProjectId !== null) {
      handleToggleUnifiedHubSidebar(!unifiedSidebar.open);
      return;
    }
    setDockOpen(props.threadId, !dockState.open);
  };
  const handleSelectUnifiedHubThreads = useCallback(() => {
    if (hubProjectId === null) return;
    if (unifiedSidebar.activeView === "hub-worker") {
      handleCloseHubWorkerToTab("activity");
      return;
    }
    setGroupPanelClosed(hubProjectId, false);
    setHubActiveTab(hubProjectId, "activity");
    if (dockState.open) {
      setDockOpen(props.threadId, false);
    }
  }, [
    dockState.open,
    handleCloseHubWorkerToTab,
    hubProjectId,
    props.threadId,
    setDockOpen,
    setGroupPanelClosed,
    setHubActiveTab,
    unifiedSidebar.activeView,
  ]);
  const handleSelectUnifiedHubContext = useCallback(() => {
    if (hubProjectId === null) return;
    setGroupPanelClosed(hubProjectId, false);
    setHubActiveTab(hubProjectId, "context");
    setFocusedHubPane("coordinator");
    if (dockState.open) {
      setDockOpen(props.threadId, false);
    }
  }, [
    dockState.open,
    hubProjectId,
    props.threadId,
    setDockOpen,
    setGroupPanelClosed,
    setHubActiveTab,
  ]);
  const handleOpenPullRequestUrl = useCallback(
    (url: string) => {
      if (!openPullRequestUrlInDock(props.threadId, url)) {
        openExternalLink(url);
      }
    },
    [props.threadId],
  );
  const handleOpenHubAutomation = useCallback(
    (automationId: string) => {
      void navigate({
        to: "/automations/$automationId",
        params: { automationId },
      });
    },
    [navigate],
  );
  const handleOpenHubThreadSplit = useCallback(
    (nextThreadId: ThreadId) => {
      const ownerProjectId =
        useStore.getState().sidebarThreadSummaryById[nextThreadId]?.projectId ?? hubProjectId;
      if (!ownerProjectId) return;
      const splitViewId = useSplitViewStore.getState().createFromThread({
        sourceThreadId: nextThreadId,
        ownerProjectId,
      });
      void navigate({
        to: "/$threadId",
        params: { threadId: nextThreadId },
        replace: true,
        search: () => ({ splitViewId }),
      });
    },
    [hubProjectId, navigate],
  );
  const handleOpenHubLibrary = useCallback(() => {
    if (dockState.open) {
      setDockOpen(props.threadId, false);
    }
    setChatScratchpadState({ threadId: props.threadId, surface: "library" });
    setRequestedHubLibrarySeq((value) => value + 1);
  }, [dockState.open, props.threadId, setChatScratchpadState, setDockOpen]);
  const handleOpenWorkerTurnDiff = useCallback(
    (workerThreadId: ThreadId, turnId: TurnId, filePath?: string) => {
      requestImmediateDockHydration("diff");
      openPane(props.threadId, {
        kind: "diff",
        threadId: workerThreadId,
        diffTurnId: turnId,
        diffFilePath: filePath ?? null,
      });
    },
    [openPane, props.threadId, requestImmediateDockHydration],
  );
  const handleOpenWorkerBrowser = useCallback(
    (workerThreadId: ThreadId) => {
      requestImmediateDockHydration("browser");
      openPane(props.threadId, {
        kind: "browser",
        threadId: workerThreadId,
      });
    },
    [openPane, props.threadId, requestImmediateDockHydration],
  );
  const hubGroupThreads = useMemo(() => {
    if (!hubCoordinatorContext) {
      return EMPTY_SIDEBAR_THREAD_SUMMARIES;
    }
    return collectGroupThreadSummaries({
      threads: threadSummaries,
      groupProjectId: hubCoordinatorContext.projectId,
      memberThreadIds: hubCoordinatorContext.memberThreadIds,
      coordinatorThreadId: hubCoordinatorContext.coordinatorThreadId,
    });
  }, [hubCoordinatorContext, threadSummaries]);
  const hubActiveThreadCount = useMemo(
    () => hubGroupThreads.filter((thread) => (thread.archivedAt ?? null) === null).length,
    [hubGroupThreads],
  );
  const hubWaitingWorkerIds = useMemo(() => {
    if (!hubCoordinatorContext) {
      return [];
    }
    return hubGroupThreads
      .filter(
        (thread) =>
          (thread.archivedAt ?? null) === null &&
          (hubCoordinatorContext.needsYouThreadIds.has(thread.id) ||
            thread.hasPendingApprovals ||
            thread.hasPendingUserInput ||
            thread.hasActionableProposedPlan),
      )
      .map((thread) => thread.id);
  }, [hubCoordinatorContext, hubGroupThreads]);
  const handleJumpToNextWaitingWorker = useCallback(() => {
    const nextWorkerId = resolveNextWaitingHubWorkerId({
      waitingThreadIds: hubWaitingWorkerIds,
      activeWorkerThreadId: activeHubWorkerThreadId,
    });
    if (nextWorkerId) {
      handleOpenHubWorker(nextWorkerId);
    }
  }, [activeHubWorkerThreadId, handleOpenHubWorker, hubWaitingWorkerIds]);

  useEffect(() => {
    if (!hubCoordinatorContext) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (isShortcutDispatchSuspended()) {
        return;
      }
      if (
        event.key === "Escape" &&
        !event.defaultPrevented &&
        !event.isComposing &&
        !event.repeat &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey &&
        !event.shiftKey &&
        !hasOpenDismissibleOverlay() &&
        !isTerminalFocused()
      ) {
        if (hubRightPaneZoomed && hubProjectId !== null) {
          event.preventDefault();
          event.stopPropagation();
          setHubRightPaneZoomed(hubProjectId, false);
          return;
        }
        if (dockState.open) {
          event.preventDefault();
          event.stopPropagation();
          setDockOpen(props.threadId, false);
          return;
        }
      }
      const command = resolveShortcutCommand(event, searchKeybindings, {
        context: {
          terminalFocus: isTerminalFocused(),
          terminalOpen: false,
          terminalWorkspaceOpen: false,
          editorFocus: isCodeEditorFocused(),
        },
      });
      if (!command) {
        return;
      }
      if (command === "hub.focus.toggle") {
        if (!unifiedSidebar.showHubWorker || !activeHubWorkerThreadId) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        const nextFocus = focusedHubPane === "worker" ? "coordinator" : "worker";
        setFocusedHubPane(nextFocus);
        requestComposerFocus(nextFocus === "worker" ? activeHubWorkerThreadId : props.threadId);
        return;
      }
      if (command === "hub.worker.recent") {
        const previousWorkerId = resolvePreviousRecentHubWorkerId({
          recentWorkerThreadIds: hubViewState.recentWorkerThreadIds,
          activeWorkerThreadId: activeHubWorkerThreadId,
          existingThreadIds: knownHubWorkerThreadIds,
          archivedThreadIds,
        });
        if (!previousWorkerId) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        handleOpenHubWorker(previousWorkerId);
        return;
      }
      if (command === "hub.pane.zoom") {
        if (!unifiedSidebar.open || hubWorkerFit !== "side-by-side" || hubProjectId === null) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        toggleHubRightPaneZoomed(hubProjectId);
        return;
      }
      if (command === "hub.waiting.next") {
        if (hubWaitingWorkerIds.length === 0) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        handleJumpToNextWaitingWorker();
      }
    };
    window.addEventListener("keydown", onKeyDown, { capture: true });
    return () => window.removeEventListener("keydown", onKeyDown, { capture: true });
  }, [
    activeHubWorkerThreadId,
    archivedThreadIds,
    dockState.open,
    knownHubWorkerThreadIds,
    focusedHubPane,
    handleJumpToNextWaitingWorker,
    handleOpenHubWorker,
    hubCoordinatorContext,
    hubProjectId,
    hubRightPaneZoomed,
    hubViewState.recentWorkerThreadIds,
    hubWaitingWorkerIds.length,
    hubWorkerFit,
    props.threadId,
    searchKeybindings,
    setDockOpen,
    setHubRightPaneZoomed,
    toggleHubRightPaneZoomed,
    unifiedSidebar.open,
    unifiedSidebar.showHubWorker,
  ]);
  const handleOpenFullHubWorker = useCallback(
    (workerThreadId: ThreadId) => {
      setFocusedHubPane("coordinator");
      void navigate({
        to: "/$threadId",
        params: { threadId: workerThreadId },
        search: () => ({}),
      });
    },
    [navigate],
  );
  useSidechatDockPanePruning({
    hostId: props.threadId,
    dockState,
    existingThreadIds,
    threadsHydrated,
    removePane,
  });
  const editorProjectOptions = projects.flatMap((project) =>
    project.kind === "project" ? [{ id: project.id, name: project.name }] : [],
  );
  const openEditorProject = async (projectId: ProjectId) => {
    const liveThreadSummaries = Object.values(useStore.getState().sidebarThreadSummaryById);
    const latestThread = sortThreadsForSidebar(
      liveThreadSummaries.filter((thread) => thread.projectId === projectId),
      appSettings.sidebarThreadSortOrder,
      { attentionFirst: appSettings.sidebarThreadAttentionFirst },
    )[0];

    if (latestThread) {
      await navigate({
        to: "/$threadId",
        params: { threadId: latestThread.id },
        search: (previous) => ({
          ...stripEditorViewSearchParams(stripDiffSearchParams(previous)),
          view: "editor",
        }),
      });
      return;
    }

    await handleNewThread(projectId, undefined, {
      search: (previous) => ({
        ...stripEditorViewSearchParams(stripDiffSearchParams(previous)),
        view: "editor",
      }),
    });
  };
  const handleSelectEditorProject = (projectId: ProjectId) => {
    void openEditorProject(projectId).catch((error: unknown) => {
      toastManager.add({
        type: "error",
        title: t("chat:unableToOpenProject"),
        description: error instanceof Error ? error.message : t("chat:theProjectCouldNotBeOpened"),
      });
    });
  };
  const paneLabelOverrides = useMemo(
    () => buildRightDockPaneLabelOverrides(dockState.panes, threadSummaries),
    [dockState.panes, threadSummaries],
  );

  const pullRequestPane = dockState.panes.find(
    (pane) => pane.kind === "pullRequest" && pullRequestDetailInputFromPane(pane) !== null,
  );
  const pullRequestPaneStateIcon = usePullRequestPaneStateIcon(
    pullRequestPane ? pullRequestDetailInputFromPane(pullRequestPane) : null,
  );
  const canvasPaneIcons = useMemo(
    () => (canvasAccess === "granted" ? canvasDockPaneIcons(dockState.panes) : undefined),
    [canvasAccess, dockState.panes],
  );
  const paneIconOverrides =
    pullRequestPane && pullRequestPaneStateIcon
      ? { ...canvasPaneIcons, [pullRequestPane.id]: pullRequestPaneStateIcon }
      : canvasPaneIcons;

  const createDockSidechat = async () => {
    requestImmediateDockHydration("sidechat");
    try {
      const createSidechat = await waitForSidechatCreator(props.threadId);
      if (!createSidechat) {
        toastManager.add({
          type: "warning",
          title: t("chat:sideChatIsUnavailable"),
          description: t("chat:openAServerBackedMainThreadBeforeStartingA"),
        });
        return;
      }
      await createSidechat();
    } catch (error) {
      toastManager.add({
        type: "error",
        title: t("chat:couldNotStartSideChat"),
        description:
          error instanceof Error ? error.message : t("chat:anErrorOccurredWhileCreatingSideChat"),
      });
    }
  };
  const sourceSidechats = useStore(
    useMemo(() => createSidechatSummariesForSourceSelector(props.threadId), [props.threadId]),
  );
  useSidechatShortcut({
    threadId: props.threadId,
    enabled: props.search.view !== "editor",
    keybindings: shortcutConfig.data?.keybindings ?? [],
    sidechats: sourceSidechats,
    createSidechat: createDockSidechat,
    revealSidechat: () => requestImmediateDockHydration("sidechat"),
    onHidden: () => requestComposerFocus(props.threadId),
  });

  const handleAddDockPane = (kind: RightDockPaneKind) => {
    if (kind === "sidechat") {
      void createDockSidechat();
      return;
    }
    requestImmediateDockHydration(kind);
    openPane(props.threadId, { kind });
  };

  const ensureHubSidebarOpenAfterToolClose = useCallback(() => {
    if (hubProjectId !== null && hubPanelClosed) {
      setGroupPanelClosed(hubProjectId, false);
    }
  }, [hubPanelClosed, hubProjectId, setGroupPanelClosed]);

  const handleCloseDockPane = useCallback(
    (paneId: string) => {
      ensureHubSidebarOpenAfterToolClose();
      closePane(props.threadId, paneId);
    },
    [closePane, ensureHubSidebarOpenAfterToolClose, props.threadId],
  );

  const handleCloseDockPaneTab = (paneId: string) => {
    const targetKind = dockState.panes.find((pane) => pane.id === paneId)?.kind;
    if (targetKind === "terminal") {
      ensureHubSidebarOpenAfterToolClose();
      void closeDockTerminalPane({
        hostThreadId: props.threadId,
        paneId,
        confirmationEnabled: appSettings.confirmTerminalTabClose,
      });
      return;
    }
    if (targetKind !== "explorer") {
      handleCloseDockPane(paneId);
      return;
    }
    void flushWorkspaceEditors(queryClient, workspaceRoot).then((saved) => {
      if (saved) handleCloseDockPane(paneId);
    });
  };

  const renderDockPane = (
    pane: RightDockPane,
    context: { runtimeMode: DockPaneRuntimeMode; isActive: boolean; isVisible: boolean },
  ): ReactNode => {
    switch (pane.kind) {
      case "browser":
        return (
          <Suspense
            fallback={<PanelStateMessage>{t("computer:loadingBrowser")}</PanelStateMessage>}
          >
            <LazyBrowserPanel
              mode="sidebar"
              threadId={pane.threadId ?? props.threadId}
              onClosePanel={() => handleCloseDockPane(pane.id)}
              runtimeMode={context.runtimeMode}
              onRequestLive={requestActiveDockPaneLive}
            />
          </Suspense>
        );
      case "device":
        return (
          <Suspense fallback={<PanelStateMessage>{t("chat:loadingSimulator")}</PanelStateMessage>}>
            <LazyDevicePanel
              mode="sidebar"
              threadId={props.threadId}
              onClosePanel={() => handleCloseDockPane(pane.id)}
              runtimeMode={context.runtimeMode}
              isVisible={context.isVisible}
              onRequestLive={requestActiveDockPaneLive}
            />
          </Suspense>
        );
      case "pullRequest":
        return (
          <Suspense
            fallback={<PanelStateMessage>{t("chat:loadingPullRequest")}</PanelStateMessage>}
          >
            <PullRequestDockPane
              pane={pane}
              hostThreadId={props.threadId}
              pollingEnabled={context.isVisible}
              onClose={() => handleCloseDockPane(pane.id)}
              onSelectPullRequest={(number) =>
                updatePane(props.threadId, pane.id, {
                  pullRequestNumber: number,
                  pullRequestInitialTab: "summary",
                })
              }
            />
          </Suspense>
        );
      case "diff":
        return (
          <LazyDiffPanel
            mode="sidebar"
            threadId={pane.threadId ?? props.threadId}
            panelState={{
              panel: "diff",
              diffTurnId: pane.diffTurnId,
              diffFilePath: pane.diffFilePath,
            }}
            onUpdatePanelState={(patch) =>
              updatePane(props.threadId, pane.id, {
                diffTurnId: patch.diffTurnId ?? null,
                diffFilePath: patch.diffFilePath ?? null,
              })
            }
            onClosePanel={() => handleCloseDockPane(pane.id)}
            onEditFile={handleEditDiffFileFromDock}
            liveRefreshEnabled={context.isVisible}
            queriesEnabled={context.isVisible}
          />
        );
      case "terminal":
        if (context.runtimeMode === "preview") {
          return (
            <PanelStateMessage>{t("chat:terminalIsSleepingRestoringShortly")}</PanelStateMessage>
          );
        }
        // A closed dock keeps the pane mounted (offcanvas is CSS-only), so sleep the terminal or WebGL and resize observers stay alive.
        return (
          <Suspense fallback={<PanelStateMessage>{t("chat:loadingTerminal")}</PanelStateMessage>}>
            <DockTerminalPane
              paneId={pane.id}
              hostThreadId={props.threadId}
              projectId={props.projectId}
              isActive={context.isVisible}
              onClosePanel={() => {
                if (hubCoordinatorContext) {
                  handleCloseDockPane(pane.id);
                  return;
                }
                removePane(props.threadId, pane.id);
              }}
            />
          </Suspense>
        );
      case "git":
        return (
          <Suspense fallback={<PanelStateMessage>{t("chat:loadingGit")}</PanelStateMessage>}>
            <GitPanel
              hostThreadId={props.threadId}
              projectId={props.projectId}
              onClose={() => handleCloseDockPane(pane.id)}
            />
          </Suspense>
        );
      case "explorer":
        return (
          <Suspense fallback={<PanelStateMessage>{t("chat:loadingExplorer")}</PanelStateMessage>}>
            <DockExplorerPane
              threadId={props.threadId}
              workspaceRoot={workspaceRoot}
              isVisible={context.isVisible}
              onReferenceInChat={handleReferenceInChat}
              onAskWhyInChat={handleAskWhyInChat}
              onCommentInChat={handleCommentInChat}
            />
          </Suspense>
        );
      case "file":
        return (
          <Suspense
            fallback={
              <PanelStateMessage>{t("workspace:filePreview_loadingFile")}</PanelStateMessage>
            }
          >
            <DockFilePane
              workspaceRoot={workspaceRoot}
              filePath={pane.filePath}
              isVisible={context.isVisible}
              onReferenceInChat={handleReferenceInChat}
              onAskWhyInChat={handleAskWhyInChat}
              onCommentInChat={handleCommentInChat}
              onOpenDirectory={(filePath) => handleDockOpenDirectory(pane.id, filePath)}
            />
          </Suspense>
        );
      case "subagents":
        return <SubagentsDockPane hostThreadId={props.threadId} />;
      case "artifact":
        return pane.artifactId ? (
          <Suspense
            fallback={<PanelStateMessage>{t("workspace:artifactLoading")}</PanelStateMessage>}
          >
            <ArtifactDockPane
              threadId={props.threadId}
              artifactId={pane.artifactId}
              onClose={() => handleCloseDockPane(pane.id)}
            />
          </Suspense>
        ) : (
          <RightDockPanePlaceholder kind={pane.kind} />
        );
      case "canvas":
        if (canvasAccess !== "granted")
          return (
            <CanvasDockPaneLocked
              hostThreadId={props.threadId}
              paneId={pane.id}
              pending={canvasAccess === "pending"}
            />
          );
        return pane.canvasWorkId ? (
          <Suspense
            fallback={<PanelStateMessage>{t("workspace:designLoading")}</PanelStateMessage>}
          >
            <CanvasDockPane
              hostThreadId={props.threadId}
              workId={pane.canvasWorkId}
              pageId={pane.canvasPageId ?? null}
            />
          </Suspense>
        ) : (
          <RightDockPanePlaceholder kind={pane.kind} />
        );
      case "backgroundTasks":
        return <BackgroundTasksDockPane hostThreadId={props.threadId} />;
      case "sidechat":
        return (
          <SidechatDockPane
            pane={pane}
            runtimeMode={context.runtimeMode}
            threadExists={pane.threadId !== null && existingThreadIds.has(pane.threadId)}
          />
        );
      default:
        return <RightDockPanePlaceholder kind={pane.kind} />;
    }
  };

  const handleSelectDockPane = (paneId: string) => {
    requestImmediateDockHydration(dockState.panes.find((pane) => pane.id === paneId)?.kind);
    setActivePane(props.threadId, paneId);
  };

  // The editor file path comes from the URL, so a crafted link can carry "../" segments; unsafe values count as no selection.
  const rawEditorFilePath = props.search.editorFilePath ?? null;
  const selectedEditorFilePath =
    rawEditorFilePath !== null && isWorkspaceRelativePathSafe(rawEditorFilePath)
      ? rawEditorFilePath
      : null;
  useEffect(() => {
    if (!selectedEditorFilePath) {
      return;
    }

    const parentPaths = collectParentDirectoryPaths(selectedEditorFilePath);
    if (parentPaths.length === 0) {
      return;
    }

    if (workspaceRoot) {
      for (const parentPath of parentPaths) {
        void queryClient.prefetchQuery(
          projectListDirectoriesQueryOptions({
            cwd: workspaceRoot,
            relativePath: parentPath,
            includeFiles: true,
          }),
        );
      }
    }

    const expandTimer = window.setTimeout(() => {
      setEditorExpandedDirectories((previous) => {
        let changed = false;
        const next = new Set(previous);
        for (const parentPath of parentPaths) {
          if (!next.has(parentPath)) {
            next.add(parentPath);
            changed = true;
          }
        }
        return changed ? next : previous;
      });
    }, 0);
    return () => window.clearTimeout(expandTimer);
  }, [workspaceRoot, queryClient, selectedEditorFilePath]);

  const editorChatPanelState: SplitViewPanePanelState = {
    panel: editorCenterModeFamily(editorCenterMode) === "diff" ? "diff" : null,
    diffTurnId: editorDiffPanelState.diffTurnId,
    diffFilePath: editorDiffPanelState.diffFilePath,
    hasOpenedPanel: true,
    lastOpenPanel: "browser",
  };

  const editorViewModeAction = useMemo(
    () => ({
      label: t("chat:environment_editorView"),
      active: false,
      onClick: handleOpenEditorView,
    }),
    [handleOpenEditorView, t],
  );

  if (props.search.view === "editor") {
    return (
      <WorkspaceFileOpenerContext.Provider value={editorFileOpener}>
        <div
          className={cn(CHAT_MAIN_VIEWPORT_SHELL_CLASS_NAME, CHAT_MAIN_CONTENT_SURFACE_CLASS_NAME)}
        >
          <Suspense fallback={<ChatMountLoader />}>
            <EditorWorkspaceView
              workspaceRoot={workspaceRoot}
              projectName={activeProject?.name ?? null}
              currentProjectId={activeProject?.id ?? null}
              projectOptions={editorProjectOptions}
              selectedFilePath={selectedEditorFilePath}
              expandedDirectories={editorExpandedDirectories}
              centerMode={editorCenterMode}
              editFilePath={editorEditTarget?.filePath ?? null}
              editDiffBasePath={editorEditTarget?.basePath ?? null}
              editDiffBaseRev={editorEditTarget?.baseRev ?? null}
              onEditFile={handleEditFileInEditorView}
              onCloseEdit={handleCloseEditorEdit}
              diffFiles={editorDiffFiles}
              diffFilesLoading={editorDiffFilesLoading}
              selectedDiffFilePath={
                editorDiffVisibleFilePath ?? editorDiffPanelState.diffFilePath ?? null
              }
              diffOptionsControl={editorDiffOptionsControl}
              onSelectDiffFile={handleSelectEditorDiffFile}
              onSelectFile={handleSelectEditorFile}
              onToggleDirectory={handleToggleEditorDirectory}
              onCenterModeChange={setEditorCenterMode}
              onExitEditorView={handleCloseEditorView}
              onReferenceInChat={handleReferenceInChat}
              onAskWhyInChat={handleAskWhyInChat}
              onCommentInChat={handleCommentInChat}
              onSelectProject={handleSelectEditorProject}
              leaveGuardRef={editorLeaveGuardRef}
              diffPanel={
                <LazyDiffPanel
                  mode="sidebar"
                  threadId={props.threadId}
                  panelState={editorDiffPanelState}
                  onUpdatePanelState={handleUpdateEditorDiffPanelState}
                  liveRefreshEnabled={editorCenterMode === "diff"}
                  onEditFile={handleEditDiffFileInEditorView}
                  queriesEnabled
                  hideHeader
                  onRenderableFilesChange={handleEditorDiffFilesChange}
                  onEditorDiffOptionsChange={setEditorDiffOptionsControl}
                  onVisibleFileChange={handleEditorDiffVisibleFileChange}
                />
              }
              chatPanel={
                <SidebarInset
                  className="min-h-0 min-w-0 overflow-hidden overscroll-y-none text-foreground"
                  surfaceClassName={CHAT_BACKGROUND_CLASS_NAME}
                >
                  <DeferredChatView
                    threadId={props.threadId}
                    paneScopeId={EDITOR_CHAT_PANE_SCOPE_ID}
                    deferMount={false}
                    surfaceMode="split"
                    presentationMode="editor"
                    isFocusedPane
                    panelState={editorChatPanelState}
                    onToggleDiff={handleEditorToggleDiff}
                    onToggleBrowser={noopChatSurfaceAction}
                    onOpenBrowserUrl={noopChatSurfaceAction}
                    onOpenTurnDiff={handleEditorOpenTurnDiff}
                  />
                </SidebarInset>
              }
            />
          </Suspense>
        </div>
      </WorkspaceFileOpenerContext.Provider>
    );
  }

  const effectiveDockState: RightDockThreadState = hubCoordinatorContext
    ? {
        open: unifiedSidebar.open,
        panes: dockState.panes,
        activePaneId: unifiedSidebar.showDockPane ? dockState.activePaneId : null,
      }
    : dockState;

  const renderHubRightPaneContent = effectiveHubLayer
    ? ({ isVisible }: { readonly isVisible: boolean }) => {
        const layerContext = effectiveHubLayer.context;
        const isCurrentHubActive =
          isVisible &&
          hubCoordinatorContext !== null &&
          hubCoordinatorContext.projectId === layerContext.projectId;
        const showPanel = isCurrentHubActive && !unifiedSidebar.showHubWorker;
        const showWorker = isCurrentHubActive && unifiedSidebar.showHubWorker;
        return (
          <div
            className="relative flex min-h-0 flex-1 flex-col overflow-hidden"
            onFocusCapture={() => setFocusedHubPane("worker")}
          >
            <div
              aria-hidden={!showPanel || undefined}
              inert={!showPanel}
              className={cn(
                "absolute inset-0 flex min-h-0 flex-1 flex-col overflow-hidden",
                !showPanel
                  ? "pointer-events-none invisible -z-10 [contain:strict] [content-visibility:hidden]"
                  : "z-0 [content-visibility:visible]",
              )}
            >
              <FrozenHubLayer isActive={showPanel}>
                <Suspense fallback={null}>
                  <LazyHubProjectPanel
                    open={showPanel && unifiedSidebar.open}
                    variant="pane"
                    hideHeader
                    projectId={layerContext.projectId}
                    projectName={effectiveHubLayer.projectName}
                    workspacePath={effectiveHubLayer.workspacePath}
                    defaultModelSelection={effectiveHubLayer.defaultModelSelection}
                    activeThreadId={activeHubWorkerThreadId}
                    isCoordinatorThreadActive={isCurrentHubActive}
                    zoomed={hubRightPaneZoomed}
                    canZoom={hubWorkerFit === "side-by-side"}
                    onToggleZoom={handleToggleHubRightPaneZoom}
                    onJumpToNextWaiting={
                      hubWaitingWorkerIds.length > 0 ? handleJumpToNextWaitingWorker : undefined
                    }
                    onOpenCoordinator={handleCloseHubWorker}
                    onCreateThread={handleCreateHubWorkerThread}
                    onOpenThread={handleOpenHubWorker}
                    onOpenFullThread={handleOpenFullHubWorker}
                    onOpenThreadSplit={handleOpenHubThreadSplit}
                    onOpenPullRequest={handleOpenPullRequestUrl}
                    onOpenAutomation={handleOpenHubAutomation}
                    onOpenLibrary={handleOpenHubLibrary}
                    onClose={() => handleToggleUnifiedHubSidebar(false)}
                    requestedTab={scopedRequestedHubPanelTab ?? undefined}
                  />
                </Suspense>
              </FrozenHubLayer>
            </div>
            {warmHubWorkerThreadId ? (
              <div
                aria-hidden={!showWorker || undefined}
                inert={!showWorker}
                className={cn(
                  "absolute inset-0 flex min-h-0 flex-1 flex-col overflow-hidden",
                  !showWorker
                    ? "pointer-events-none invisible -z-10 [contain:strict] [content-visibility:hidden]"
                    : "z-0 [content-visibility:visible]",
                )}
              >
                <FrozenHubLayer isActive={showWorker}>
                  <Suspense fallback={null}>
                    <HubWorkerPane
                      embedded
                      hideTopTabs
                      isActive={showWorker}
                      projectId={layerContext.projectId}
                      projectName={effectiveHubLayer.projectName}
                      coordinatorThreadId={layerContext.coordinatorThreadId}
                      workerThreadId={warmHubWorkerThreadId}
                      memberThreadIds={layerContext.memberThreadIds}
                      needsYouThreadIds={layerContext.needsYouThreadIds}
                      queuedThreadIds={hubWorkerQueuedThreadIds}
                      pullRequestsByThreadId={hubWorkerPullRequestsByThreadId}
                      fit={hubRightPaneZoomed ? "full" : "side-by-side"}
                      zoomed={hubRightPaneZoomed}
                      canZoom={hubWorkerFit === "side-by-side"}
                      isFocused={focusedHubPane === "worker" && showWorker}
                      onFocus={() => setFocusedHubPane("worker")}
                      onSelectThread={handleOpenHubWorker}
                      onOpenFullThread={handleOpenFullHubWorker}
                      onOpenTurnDiff={(turnId, filePath) =>
                        handleOpenWorkerTurnDiff(warmHubWorkerThreadId, turnId, filePath)
                      }
                      onOpenBrowserUrl={() => handleOpenWorkerBrowser(warmHubWorkerThreadId)}
                      onOpenPullRequest={handleOpenPullRequestUrl}
                      onToggleZoom={handleToggleHubRightPaneZoom}
                      onCreateThread={handleCreateHubWorkerThread}
                      onBackToThreads={() => handleCloseHubWorkerToTab("activity")}
                      onOpenContext={handleSelectUnifiedHubContext}
                      onClose={handleCloseHubWorker}
                    />
                  </Suspense>
                </FrozenHubLayer>
              </div>
            ) : null}
          </div>
        );
      }
    : undefined;

  const hubDockConfig: RightDockHubConfig | undefined =
    hubCoordinatorContext && renderHubRightPaneContent
      ? {
          ariaLabel: activeProject?.name ?? "Hub",
          activePinnedTabKey: unifiedSidebar.activeHubTabKey,
          threadCount: hubActiveThreadCount,
          waitingCount: hubWaitingWorkerIds.length,
          onSelectThreads: handleSelectUnifiedHubThreads,
          onSelectContext: handleSelectUnifiedHubContext,
          onJumpToNextWaiting:
            hubWaitingWorkerIds.length > 0 ? handleJumpToNextWaitingWorker : undefined,
          onCreateThread: handleCreateHubWorkerThread,
          renderContent: renderHubRightPaneContent,
        }
      : undefined;

  return (
    <WorkspaceFileOpenerContext.Provider value={dockFileOpener}>
      <div
        ref={surfaceRootRef}
        className={cn(
          "relative",
          CHAT_MAIN_VIEWPORT_SHELL_CLASS_NAME,
          CHAT_MAIN_CONTENT_SURFACE_CLASS_NAME,
        )}
      >
        <KeptChatPane slotKey={SINGLE_CHAT_PANE_SCOPE_ID} threadId={props.threadId}>
          <ChatPaneBody
            fileOpener={dockFileOpener}
            dropOverlay={{
              canDropInDirection: allowAnySplitDirection,
              excludedThreadIds,
              onDrop: handleDropThread,
              className: "flex h-full min-h-0 min-w-0 flex-1",
            }}
            inset={{
              className: CHAT_ROUTE_INSET_SHELL_CLASS_NAME,
              surfaceClassName: CHAT_BACKGROUND_CLASS_NAME,
              ...(unifiedSidebar.showHubWorker
                ? { onMouseDown: () => setFocusedHubPane("coordinator") }
                : {}),
            }}
          >
            <DeferredChatView
              threadId={props.threadId}
              paneScopeId={SINGLE_CHAT_PANE_SCOPE_ID}
              deferMount={isDraftThread}
              surfaceMode="single"
              isFocusedPane={!unifiedSidebar.showHubWorker || focusedHubPane === "coordinator"}
              panelState={chatPanelState}
              onToggleDiff={handleToggleDiff}
              onToggleRightDock={handleToggleRightDock}
              onCloseRightDock={handleCloseRightDock}
              onToggleDockTerminal={handleToggleDockTerminal}
              onToggleBrowser={handleToggleBrowser}
              onOpenBrowserUrl={handleOpenBrowserUrl}
              onOpenTurnDiff={handleOpenTurnDiff}
              {...(hasDeviceSupport ? { onToggleDevice: handleToggleDevice } : {})}
              onSplitSurface={handleSplitSurface}
              {...(hubCoordinatorContext
                ? {
                    onOpenHubWorker: handleOpenHubWorker,
                    onCloseHubWorker: handleCloseHubWorker,
                    openHubWorkerThreadId: hubPanelClosed ? null : activeHubWorkerThreadId,
                    requestedHubPanelTab: scopedRequestedHubPanelTab,
                    externalProjectPanel: {
                      open: unifiedSidebar.showHubLayer,
                      onOpenChange: handleToggleHubRightPane,
                      onScratchpadSurfaceChange: handleScratchpadSurfaceChange,
                    },
                    requestedLibrarySeq: requestedHubLibrarySeq,
                  }
                : {})}
              viewModeAction={editorViewModeAction}
            />
            {floatingBrowserVisible ? (
              <FloatingBrowserPanel
                key={props.threadId}
                threadId={props.threadId}
                onClose={dismissFloatingBrowser}
                onPopToSidebar={() => {
                  dismissFloatingBrowser();
                  requestImmediateDockHydration("browser");
                  openPane(props.threadId, { kind: "browser" });
                }}
              />
            ) : null}
          </ChatPaneBody>
        </KeptChatPane>
        <RightDock
          state={effectiveDockState}
          hub={hubDockConfig}
          renderWarmHubContent={renderHubRightPaneContent}
          maximized={hubCoordinatorContext ? hubViewState.rightPaneZoomed : undefined}
          onMaximizedChange={
            hubCoordinatorContext && hubProjectId !== null
              ? (next) => setHubRightPaneZoomed(hubProjectId, next)
              : undefined
          }
          minWidth={hubCoordinatorContext ? HUB_WORKER_PANE_MIN_WIDTH_PX : SINGLE_PANEL_MIN_WIDTH}
          defaultWidth={DIFF_INLINE_DEFAULT_WIDTH}
          widthStorageKey={`chat_right_dock_width:${props.threadId}`}
          resolveMaxWidth={hubCoordinatorContext ? resolveHubDockMaxWidth : resolveDockMaxWidth}
          shouldAcceptWidth={shouldAcceptDockWidth}
          addMenuKinds={availableDockPaneKinds}
          launcherItems={dockLauncherItems}
          motionKey={`${props.threadId}:${dockMotionEpoch}`}
          activePaneRuntimeMode={
            floatingBrowserVisible && activePane?.kind === "browser"
              ? "preview"
              : activePaneRuntimeMode
          }
          browserRuntimeMode={floatingBrowserVisible ? "preview" : "live"}
          {...(paneLabelOverrides ? { paneLabelOverrides } : {})}
          {...(paneIconOverrides ? { paneIconOverrides } : {})}
          onSelectPane={handleSelectDockPane}
          onClosePane={handleCloseDockPaneTab}
          onMovePane={(paneId, overPaneId) => movePane(props.threadId, paneId, overPaneId)}
          onCollapse={() => {
            if (hubCoordinatorContext && hubProjectId !== null) {
              handleToggleUnifiedHubSidebar(false);
              return;
            }
            setDockOpen(props.threadId, false);
          }}
          onOpenChange={(open) => {
            if (hubCoordinatorContext && hubProjectId !== null) {
              handleToggleUnifiedHubSidebar(open);
              return;
            }
            setDockOpen(props.threadId, open);
          }}
          onAddPane={handleAddDockPane}
          renderPane={renderDockPane}
        />
        <WorkspaceSearchPalette
          open={searchPaletteOpen}
          mode={searchPaletteMode}
          onOpenChange={setSearchPaletteOpen}
          cwd={workspaceRoot}
          homeDir={homeDir}
          onOpenFile={handleOpenWorkspaceSearchFile}
          onOpenDirectory={handleOpenWorkspaceSearchDirectory}
        />
      </div>
    </WorkspaceFileOpenerContext.Provider>
  );
}
