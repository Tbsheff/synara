import {
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
} from "react";

import {
  findSplitNodeById,
  layoutSplitPanes,
  replacePaneInTree,
  type PaneRect,
} from "../../splitView.logic";
import { type LeafPane, type Pane, type PaneId, type SplitDirection } from "../../splitViewStore";
import { useStableCallback } from "../../hooks/useStableCallback";
import {
  attachPanelPointerOverlaySession,
  beginGlobalPaneResize,
  createPanelResizeOverlay,
  removePanelResizeOverlay,
} from "../../lib/panelResize";
import { cn } from "~/lib/utils";
import { collectRightOverlayCoveredIds } from "./splitPullRequest.logic";

const SPLIT_RATIO_MIN = 0.25;
const SPLIT_RATIO_MAX = 0.75;

function clampSplitRatio(value: number): number {
  if (!Number.isFinite(value)) return 0.5;
  return Math.min(SPLIT_RATIO_MAX, Math.max(SPLIT_RATIO_MIN, value));
}

function applyRectToElement(element: HTMLElement, rect: PaneRect, includePadding: boolean): void {
  element.style.left = `${rect.left * 100}%`;
  element.style.top = `${rect.top * 100}%`;
  element.style.width = `${rect.width * 100}%`;
  element.style.height = `${rect.height * 100}%`;
  if (includePadding) {
    element.style.paddingLeft = rect.left > 0 ? "1px" : "0px";
    element.style.paddingTop = rect.top > 0 ? "1px" : "0px";
  }
}

interface CachedSplitDomNodes {
  readonly leaves: ReadonlyMap<string, HTMLElement>;
  readonly splits: ReadonlyMap<string, HTMLElement>;
  readonly dividers: ReadonlyMap<string, HTMLElement>;
  readonly rightOverlay: HTMLElement | null;
}

function collectSplitDomNodes(container: HTMLElement): CachedSplitDomNodes {
  const leaves = new Map<string, HTMLElement>();
  const splits = new Map<string, HTMLElement>();
  const dividers = new Map<string, HTMLElement>();
  let rightOverlay: HTMLElement | null = null;

  for (const child of container.children) {
    if (!(child instanceof HTMLElement)) continue;
    if (child.dataset.splitRightOverlay === "true") {
      rightOverlay = child;
      continue;
    }
    const leafId = child.dataset.splitLeafId;
    if (leafId) {
      leaves.set(leafId, child);
      continue;
    }
    const splitId = child.dataset.splitWrapperId;
    if (splitId) {
      splits.set(splitId, child);
      const divider = child.firstElementChild;
      if (divider instanceof HTMLElement && divider.dataset.splitNodeId) {
        dividers.set(divider.dataset.splitNodeId, divider);
      }
    }
  }

  return { leaves, splits, dividers, rightOverlay };
}

function applyLayoutToCachedNodes(
  nodes: CachedSplitDomNodes,
  layout: ReturnType<typeof layoutSplitPanes>,
): void {
  for (const { leaf, rect } of layout.leaves) {
    const element = nodes.leaves.get(leaf.id);
    if (element) {
      applyRectToElement(element, rect, true);
    }
  }
  for (const { node, rect } of layout.splits) {
    const wrapper = nodes.splits.get(node.id);
    if (wrapper) {
      applyRectToElement(wrapper, rect, false);
    }
    const divider = nodes.dividers.get(node.id);
    if (divider) {
      if (node.direction === "horizontal") {
        divider.style.left = `${node.ratio * 100}%`;
      } else {
        divider.style.top = `${node.ratio * 100}%`;
      }
    }
  }
  const rootSplit = layout.splits[0]?.node;
  if (nodes.rightOverlay && rootSplit?.direction === "horizontal") {
    applyRectToElement(
      nodes.rightOverlay,
      { left: rootSplit.ratio, top: 0, width: 1 - rootSplit.ratio, height: 1 },
      true,
    );
  }
}

function SplitDivider(props: {
  splitNodeId: PaneId;
  direction: SplitDirection;
  ratio: number;
  onStartResize: () => void;
  onPreviewRatio: (nodeId: PaneId, ratio: number) => void;
  onFinishResize: (nodeId: PaneId, ratio: number | null) => void;
}) {
  const { splitNodeId, direction } = props;
  const startResize = useStableCallback(props.onStartResize);
  const previewRatio = useStableCallback(props.onPreviewRatio);
  const finishResize = useStableCallback(props.onFinishResize);
  const abortResizeRef = useRef<(() => void) | null>(null);
  useEffect(() => () => abortResizeRef.current?.(), []);

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    abortResizeRef.current?.();
    const target = event.currentTarget;
    const parent = target.parentElement as HTMLElement | null;
    if (!parent) return;
    event.preventDefault();
    const rect = parent.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const computeRatio = (clientX: number, clientY: number) =>
      clampSplitRatio(
        direction === "horizontal"
          ? (clientX - rect.left) / rect.width
          : (clientY - rect.top) / rect.height,
      );

    let latestRatio = props.ratio;
    let appliedRatio = props.ratio;
    let frameId = 0;
    let finished = false;
    const cursor = direction === "horizontal" ? "col-resize" : "row-resize";
    startResize();
    const endGlobalResize = beginGlobalPaneResize(cursor);
    const overlay = createPanelResizeOverlay(cursor);
    let detachPointerSession = () => {};

    const applyResize = () => {
      frameId = 0;
      if (latestRatio === appliedRatio) return;
      appliedRatio = latestRatio;
      previewRatio(splitNodeId, latestRatio);
    };
    const onPointerMove = (moveEvent: PointerEvent) => {
      latestRatio = computeRatio(moveEvent.clientX, moveEvent.clientY);
      if (frameId === 0) frameId = window.requestAnimationFrame(applyResize);
    };
    const finish = (ratio: number | null) => {
      if (finished) return;
      finished = true;
      if (frameId !== 0) {
        window.cancelAnimationFrame(frameId);
        frameId = 0;
      }
      if (ratio !== null && ratio !== appliedRatio) {
        appliedRatio = ratio;
        previewRatio(splitNodeId, ratio);
      }
      detachPointerSession();
      removePanelResizeOverlay(overlay);
      abortResizeRef.current = null;
      finishResize(splitNodeId, ratio);
      endGlobalResize();
    };

    abortResizeRef.current = () => finish(null);
    detachPointerSession = attachPanelPointerOverlaySession(overlay, {
      onMove: onPointerMove,
      onRelease: () => finish(latestRatio),
      onAbort: () => finish(null),
      captureElement: target,
      pointerId: event.pointerId,
    });
  };

  return (
    <div
      data-split-divider="true"
      data-split-node-id={splitNodeId}
      data-split-direction={direction}
      className={cn(
        "pointer-events-auto absolute z-10 bg-border/70",
        direction === "horizontal"
          ? "inset-y-0 w-px cursor-col-resize before:absolute before:inset-y-0 before:-left-1 before:w-2 before:bg-transparent"
          : "inset-x-0 h-px cursor-row-resize before:absolute before:inset-x-0 before:-top-1 before:h-2 before:bg-transparent",
      )}
      style={
        direction === "horizontal"
          ? { left: `${props.ratio * 100}%` }
          : { top: `${props.ratio * 100}%` }
      }
      onPointerDown={handlePointerDown}
    />
  );
}

function paneRectStyle(rect: PaneRect): CSSProperties {
  return {
    left: `${rect.left * 100}%`,
    top: `${rect.top * 100}%`,
    width: `${rect.width * 100}%`,
    height: `${rect.height * 100}%`,
  };
}

// Leaves are keyed siblings placed by absolute box, so moving or closing a pane never remounts the others' chats (see layoutSplitPanes).
export function SplitPaneLayout(props: {
  pane: Pane;
  renderLeaf: (input: { leaf: LeafPane }) => ReactNode;
  onSetRatio: (nodeId: PaneId, ratio: number) => void;
  rightOverlay?: ReactNode;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const cachedDomNodesRef = useRef<CachedSplitDomNodes | null>(null);

  const committedLayout = useMemo(() => layoutSplitPanes(props.pane), [props.pane]);
  const renderLeaf = props.renderLeaf;
  const contentByPaneId = useMemo(
    () => new Map(committedLayout.leaves.map(({ leaf }) => [leaf.id, renderLeaf({ leaf })])),
    [committedLayout, renderLeaf],
  );
  const rightOverlayCovered = useMemo(
    () => (props.rightOverlay ? collectRightOverlayCoveredIds(props.pane) : null),
    [props.pane, props.rightOverlay],
  );
  const rightOverlayRect: PaneRect | null =
    rightOverlayCovered && props.pane.kind === "split"
      ? { left: props.pane.ratio, top: 0, width: 1 - props.pane.ratio, height: 1 }
      : null;

  const handleStartResize = () => {
    const container = containerRef.current;
    if (!container) return;
    container.dataset.resizing = "true";
    cachedDomNodesRef.current = collectSplitDomNodes(container);
  };

  const handlePreviewRatio = (nodeId: PaneId, ratio: number) => {
    const container = containerRef.current;
    if (!container) return;
    const nodes = cachedDomNodesRef.current ?? collectSplitDomNodes(container);
    cachedDomNodesRef.current = nodes;
    const node = findSplitNodeById(props.pane, nodeId);
    if (!node) return;
    const nextLayout = layoutSplitPanes(replacePaneInTree(props.pane, node.id, { ...node, ratio }));
    applyLayoutToCachedNodes(nodes, nextLayout);
  };

  const handleFinishResize = (nodeId: PaneId, ratio: number | null) => {
    const container = containerRef.current;
    const nodes = cachedDomNodesRef.current;
    cachedDomNodesRef.current = null;
    if (container) {
      delete container.dataset.resizing;
    }
    if (ratio === null) {
      if (nodes) {
        applyLayoutToCachedNodes(nodes, committedLayout);
      }
      return;
    }
    props.onSetRatio(nodeId, ratio);
  };

  return (
    <div
      ref={containerRef}
      data-split-container="true"
      className="relative min-h-0 min-w-0 flex-1 overflow-hidden"
    >
      {committedLayout.leaves.map(({ leaf, rect }) => {
        const coveredByRightOverlay = rightOverlayCovered?.leafIds.has(leaf.id) === true;
        return (
          <div
            key={leaf.id}
            data-split-leaf-id={leaf.id}
            aria-hidden={coveredByRightOverlay || undefined}
            inert={coveredByRightOverlay || undefined}
            className={cn(
              "absolute flex min-h-0 min-w-0 overflow-hidden",
              coveredByRightOverlay && "pointer-events-none invisible",
            )}
            style={{
              ...paneRectStyle(rect),
              paddingLeft: rect.left > 0 ? 1 : 0,
              paddingTop: rect.top > 0 ? 1 : 0,
            }}
          >
            {contentByPaneId.get(leaf.id)}
          </div>
        );
      })}
      {rightOverlayRect ? (
        <div
          data-split-right-overlay="true"
          className="absolute z-[5] flex min-h-0 min-w-0 overflow-hidden"
          style={{
            ...paneRectStyle(rightOverlayRect),
            paddingLeft: 1,
            paddingTop: 0,
          }}
        >
          {props.rightOverlay}
        </div>
      ) : null}
      {committedLayout.splits.map(({ node, rect }) => {
        const coveredByRightOverlay = rightOverlayCovered?.splitIds.has(node.id) === true;
        return (
          <div
            key={node.id}
            data-split-wrapper-id={node.id}
            aria-hidden={coveredByRightOverlay || undefined}
            className={cn("pointer-events-none absolute", coveredByRightOverlay && "hidden")}
            style={paneRectStyle(rect)}
          >
            <SplitDivider
              splitNodeId={node.id}
              direction={node.direction}
              ratio={node.ratio}
              onStartResize={handleStartResize}
              onPreviewRatio={handlePreviewRatio}
              onFinishResize={handleFinishResize}
            />
          </div>
        );
      })}
    </div>
  );
}
