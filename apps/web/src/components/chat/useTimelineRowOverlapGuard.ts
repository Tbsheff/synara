import { useCallback, useEffect, useRef } from "react";

import { unscaledElementHeight } from "./transcriptScroll";

// LegendList parks recycled containers at top: -10000000; anything that far up
// is not part of the visible layout.
const OUT_OF_VIEW_THRESHOLD_PX = -100_000;
const OVERLAP_EPSILON_PX = 1;
const MAX_CONTAINER_ANCESTOR_DEPTH = 8;

function resolvePositionedContainer(row: HTMLElement): HTMLElement | null {
  let candidate = row.parentElement;
  for (let depth = 0; candidate && depth < MAX_CONTAINER_ANCESTOR_DEPTH; depth += 1) {
    if (candidate.style.position === "absolute" && candidate.style.top !== "") {
      return candidate;
    }
    candidate = candidate.parentElement;
  }
  return null;
}

function readEntryBlockSize(entry: ResizeObserverEntry): number {
  const borderBox = entry.borderBoxSize;
  if (borderBox && borderBox.length > 0 && borderBox[0]!.blockSize > 0) {
    return borderBox[0]!.blockSize;
  }
  return entry.contentRect.height;
}

export function useTimelineRowOverlapGuard(): (element: HTMLElement | null) => (() => void) | void {
  const observerRef = useRef<ResizeObserver | null>(null);
  const observedRowsRef = useRef(new Set<HTMLElement>());
  const positionObserverRef = useRef<MutationObserver | null>(null);
  const observedContainersRef = useRef(new WeakSet<HTMLElement>());
  const containerTopsRef = useRef(new WeakMap<HTMLElement, number>());
  const containerHeightsRef = useRef(new WeakMap<HTMLElement, number>());
  const containerByRowRef = useRef(new WeakMap<HTMLElement, HTMLElement>());
  const pendingMutationCheckRef = useRef(false);
  const disposedRef = useRef(false);

  const resolveCachedContainer = useCallback((row: HTMLElement): HTMLElement | null => {
    const cached = containerByRowRef.current.get(row);
    if (cached && cached.isConnected && cached.style.position === "absolute") {
      return cached;
    }
    const resolved = resolvePositionedContainer(row);
    if (resolved) {
      containerByRowRef.current.set(row, resolved);
    } else if (cached) {
      containerByRowRef.current.delete(row);
    }
    return resolved;
  }, []);

  const closeOverlaps = useCallback(
    (entries?: readonly ResizeObserverEntry[]) => {
      if (entries !== undefined) {
        for (const entry of entries) {
          const target = entry.target;
          if (!(target instanceof HTMLElement) || !target.isConnected) {
            continue;
          }
          const container = resolveCachedContainer(target);
          if (!container) {
            continue;
          }
          const height = readEntryBlockSize(entry);
          if (height > 0) {
            containerHeightsRef.current.set(container, height);
          }
        }
      }

      const containerTops = new Map<HTMLElement, number>();
      for (const row of observedRowsRef.current) {
        if (!row.isConnected) {
          continue;
        }
        const container = resolveCachedContainer(row);
        if (!container || containerTops.has(container)) {
          continue;
        }
        const top = Number.parseFloat(container.style.top);
        containerTopsRef.current.set(container, top);
        if (!Number.isFinite(top) || top < OUT_OF_VIEW_THRESHOLD_PX) {
          continue;
        }
        containerTops.set(container, top);
      }
      if (containerTops.size < 2) {
        return;
      }

      if (entries !== undefined) {
        let maxTop = Number.NEGATIVE_INFINITY;
        let maxTopCount = 0;
        for (const top of containerTops.values()) {
          if (top > maxTop) {
            maxTop = top;
            maxTopCount = 1;
          } else if (top === maxTop) {
            maxTopCount += 1;
          }
        }
        if (maxTopCount === 1) {
          let onlyBottomMostResized = true;
          for (const entry of entries) {
            const target = entry.target;
            if (!(target instanceof HTMLElement) || !target.isConnected) {
              continue;
            }
            const container = resolveCachedContainer(target);
            if (!container) {
              continue;
            }
            const top = containerTops.get(container);
            if (top === undefined) {
              continue;
            }
            if (top !== maxTop) {
              onlyBottomMostResized = false;
              break;
            }
          }
          if (onlyBottomMostResized) {
            return;
          }
        }
      }

      const placed: { container: HTMLElement; top: number; height: number }[] = [];
      for (const [container, top] of containerTops) {
        let height = containerHeightsRef.current.get(container);
        if (height === undefined || height <= 0) {
          height = unscaledElementHeight(container);
          if (height > 0) {
            containerHeightsRef.current.set(container, height);
          }
        }
        if (height <= 0) {
          continue;
        }
        placed.push({ container, top, height });
      }
      placed.sort((left, right) => left.top - right.top);

      for (let index = 1; index < placed.length; index += 1) {
        const previous = placed[index - 1]!;
        const current = placed[index]!;
        let minTop = previous.top + previous.height;
        if (current.top < minTop - OVERLAP_EPSILON_PX) {
          const liveHeight = unscaledElementHeight(previous.container);
          if (liveHeight > 0) {
            previous.height = liveHeight;
            containerHeightsRef.current.set(previous.container, liveHeight);
          }
          minTop = previous.top + previous.height;
          if (current.top < minTop - OVERLAP_EPSILON_PX) {
            current.top = minTop;
            current.container.style.top = `${minTop}px`;
            containerTopsRef.current.set(current.container, minTop);
          }
        }
      }
    },
    [resolveCachedContainer],
  );

  const scheduleMutationOverlapCheck = useCallback(() => {
    if (pendingMutationCheckRef.current) {
      return;
    }
    pendingMutationCheckRef.current = true;
    queueMicrotask(() => {
      pendingMutationCheckRef.current = false;
      if (!disposedRef.current) {
        closeOverlaps();
      }
    });
  }, [closeOverlaps]);

  useEffect(() => {
    disposedRef.current = false;
    const observedRows = observedRowsRef.current;
    return () => {
      disposedRef.current = true;
      pendingMutationCheckRef.current = false;
      observerRef.current?.disconnect();
      observerRef.current = null;
      observedRows.clear();
      positionObserverRef.current?.disconnect();
      positionObserverRef.current = null;
      observedContainersRef.current = new WeakSet();
    };
  }, []);

  return useCallback(
    (element: HTMLElement | null) => {
      if (!element) {
        return;
      }
      if (observerRef.current == null) {
        observerRef.current = new ResizeObserver((entries) => closeOverlaps(entries));
      }
      const observer = observerRef.current;
      observer.observe(element, { box: "border-box" });
      observedRowsRef.current.add(element);
      const container = resolveCachedContainer(element);
      if (container && !observedContainersRef.current.has(container)) {
        if (positionObserverRef.current == null) {
          positionObserverRef.current = new MutationObserver((records) => {
            for (const record of records) {
              const target = record.target;
              if (!(target instanceof HTMLElement)) {
                continue;
              }
              const nextTop = Number.parseFloat(target.style.top);
              if (!Number.isFinite(nextTop) || nextTop < OUT_OF_VIEW_THRESHOLD_PX) {
                containerTopsRef.current.set(target, nextTop);
                continue;
              }
              if (nextTop !== containerTopsRef.current.get(target)) {
                scheduleMutationOverlapCheck();
                return;
              }
            }
          });
        }
        positionObserverRef.current.observe(container, {
          attributes: true,
          attributeFilter: ["style"],
        });
        observedContainersRef.current.add(container);
      }
      return () => {
        observer.unobserve(element);
        observedRowsRef.current.delete(element);
        containerByRowRef.current.delete(element);
      };
    },
    [closeOverlaps, resolveCachedContainer, scheduleMutationOverlapCheck],
  );
}
