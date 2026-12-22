import type { LegendListRef } from "@legendapp/list/react";
import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { createResizeDragDeferral } from "~/lib/panelResize";

import {
  DEFAULT_TIMELINE_ROW_WIDTH_PX,
  estimateCachedTimelineRowHeight,
  rememberTimelineRowHeight,
  type TimelineRowHeightEstimateCache,
} from "./timelineRowHeight.logic";
import type { MessagesTimelineRow } from "./MessagesTimeline.logic";
import { readLegendListScrollableNode } from "./transcriptScroll";

// Read the root's inline typography variables instead of forcing a synchronous full-document style recalculation.
function readTimelineFontKey(): string {
  if (typeof document === "undefined") return "";
  const root = document.documentElement;
  const inlineStyle = root?.style;
  const inlineSize = inlineStyle?.getPropertyValue?.("--app-font-size-ui") ?? "";
  if (inlineSize) {
    return JSON.stringify([
      "inline",
      inlineStyle?.getPropertyValue?.("--theme-font-ui-family") ?? "",
      inlineSize,
    ]);
  }
  if (!root || typeof getComputedStyle === "undefined") return "";
  const style = getComputedStyle(root);
  return JSON.stringify([
    style.getPropertyValue("--font-ui-family"),
    style.getPropertyValue("--font-display-family"),
    style.getPropertyValue("--app-font-size-ui"),
  ]);
}

export function useTimelineRowHeightHints(
  listRef: RefObject<LegendListRef | null>,
  chatFontSizePx: number,
  namespace: string | undefined,
  canRememberRow: (row: MessagesTimelineRow) => boolean,
) {
  const rowWidthPxRef = useRef(DEFAULT_TIMELINE_ROW_WIDTH_PX);
  const rowWidthMeasuredRef = useRef(false);
  const [initialFontKey] = useState(readTimelineFontKey);
  const fontKeyRef = useRef(initialFontKey);
  useLayoutEffect(() => {
    fontKeyRef.current = readTimelineFontKey();
  }, [chatFontSizePx, initialFontKey]);

  const measureRowWidth = useCallback(() => {
    const node = readLegendListScrollableNode(listRef.current);
    if (!(node instanceof HTMLElement)) return;
    const row = node.querySelector<HTMLElement>("[data-timeline-row-kind]");
    const width = row ? row.offsetWidth || row.getBoundingClientRect().width : 0;
    if (width > 0) {
      rowWidthPxRef.current = width;
      rowWidthMeasuredRef.current = true;
      fontKeyRef.current = readTimelineFontKey();
    }
  }, [listRef]);

  useLayoutEffect(() => {
    const node = readLegendListScrollableNode(listRef.current);
    if (!(node instanceof HTMLElement) || typeof ResizeObserver === "undefined") return;
    const deferred = createResizeDragDeferral(measureRowWidth);
    const observer = new ResizeObserver(deferred.run);
    observer.observe(node);
    return () => {
      observer.disconnect();
      deferred.dispose();
    };
  }, [listRef, measureRowWidth]);

  const [estimates] = useState<TimelineRowHeightEstimateCache>(() => new WeakMap());
  const getEstimatedItemSize = useCallback(
    (row: MessagesTimelineRow) =>
      estimateCachedTimelineRowHeight(
        estimates,
        row,
        {
          rowWidthPx: rowWidthPxRef.current,
          chatFontSizePx,
          fontKey: fontKeyRef.current,
        },
        { namespace, canRememberRow },
      ),
    [estimates, chatFontSizePx, namespace, canRememberRow],
  );

  const onItemSizeChanged = useCallback(
    ({
      itemKey,
      itemData,
      size,
    }: {
      itemKey: string;
      itemData: MessagesTimelineRow | undefined;
      size: number;
    }) => {
      // LegendList can measure a mounted row after it left `data`, since its index map is rebuilt after render.
      if (itemData?.id !== itemKey) return;
      if (!rowWidthMeasuredRef.current) measureRowWidth();
      rememberTimelineRowHeight(
        itemKey,
        { rowWidthPx: rowWidthPxRef.current, chatFontSizePx, fontKey: fontKeyRef.current },
        size,
        { namespace, row: itemData, allowed: canRememberRow(itemData) },
      );
    },
    [chatFontSizePx, measureRowWidth, namespace, canRememberRow],
  );

  return { getEstimatedItemSize, onItemSizeChanged };
}
