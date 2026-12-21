import { Tabs as BaseTabs } from "@base-ui/react/tabs";
import { LayoutGroup, motion, useReducedMotion } from "motion/react";
import { useCallback, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";

import { ChevronLeftIcon, ChevronRightIcon } from "~/lib/icons";
import { cn } from "~/lib/utils";
import { motionTokens } from "./motion-tokens";
import styles from "./ArcTabs.module.css";

export interface ArcTabOption {
  readonly value: string;
  readonly label: string;
  readonly content: ReactNode;
}

export interface ArcTabsProps {
  readonly value: string;
  readonly onValueChange: (value: string) => void;
  readonly tabs: ReadonlyArray<ArcTabOption>;
  readonly ariaLabel: string;
  readonly keepMounted?: boolean | "reserve-space";
  readonly listClassName?: string;
  readonly panelHostClassName?: string;
  readonly className?: string;
}

export function ArcTabs({
  value,
  onValueChange,
  tabs,
  ariaLabel,
  keepMounted,
  listClassName,
  panelHostClassName,
  className,
}: ArcTabsProps) {
  const reserveSpace = keepMounted === "reserve-space";
  const reduced = useReducedMotion() ?? false;
  const layoutId = useId();
  const shellRef = useRef<HTMLDivElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ overflow: false, left: false, right: false });
  const [minPanelHeight, setMinPanelHeight] = useState(0);

  const updateEdges = useCallback(() => {
    const shell = shellRef.current;
    const viewport = viewportRef.current;
    if (!shell || !viewport) return;
    const max = Math.max(0, viewport.scrollWidth - viewport.clientWidth);
    const next = {
      overflow: viewport.scrollWidth > shell.clientWidth + 1,
      left: viewport.scrollLeft > 1,
      right: viewport.scrollLeft < max - 1,
    };
    setEdges((previous) =>
      previous.overflow === next.overflow &&
      previous.left === next.left &&
      previous.right === next.right
        ? previous
        : next,
    );
  }, []);

  const revealTab = useCallback(
    (tab: HTMLElement | null) => {
      const viewport = viewportRef.current;
      if (!viewport || !tab) return;
      const frame = viewport.getBoundingClientRect();
      const item = tab.getBoundingClientRect();
      const max = Math.max(0, viewport.scrollWidth - viewport.clientWidth);
      const left = frame.left + (viewport.scrollLeft > 1 ? 30 : 0);
      const right = frame.right - (viewport.scrollLeft < max - 1 ? 30 : 0);
      const delta =
        item.left < left ? item.left - left : item.right > right ? item.right - right : 0;
      if (delta) viewport.scrollBy({ left: delta, behavior: reduced ? "instant" : "smooth" });
    },
    [reduced],
  );

  useLayoutEffect(() => {
    const shell = shellRef.current;
    const viewport = viewportRef.current;
    const list = listRef.current;
    if (!shell || !viewport || !list) return;
    const observer = new ResizeObserver(updateEdges);
    observer.observe(shell);
    observer.observe(viewport);
    observer.observe(list);
    viewport.addEventListener("scroll", updateEdges, { passive: true });
    updateEdges();
    return () => {
      observer.disconnect();
      viewport.removeEventListener("scroll", updateEdges);
    };
  }, [updateEdges]);

  useLayoutEffect(() => {
    const activeTab = listRef.current?.querySelector<HTMLElement>(
      '[role="tab"][aria-selected="true"]',
    );
    revealTab(activeTab ?? null);
  }, [value, revealTab]);

  useLayoutEffect(() => {
    if (reserveSpace) return;
    const panel = panelRef.current;
    if (!panel) return;
    const measure = () => {
      const height = Math.ceil(panel.offsetHeight);
      if (height > 0) {
        setMinPanelHeight((previous) => (height > previous ? height : previous));
      }
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(panel);
    return () => observer.disconnect();
  }, [value, reserveSpace]);

  const scrollTabs = (direction: number) => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    viewport.scrollBy({
      left: direction * viewport.clientWidth * 0.75,
      behavior: reduced ? "instant" : "smooth",
    });
  };

  return (
    <LayoutGroup id={layoutId}>
      <BaseTabs.Root
        value={value}
        onValueChange={(next) => {
          if (typeof next === "string") onValueChange(next);
        }}
        className={cn(styles.root, className)}
      >
        <div
          ref={shellRef}
          className={cn(styles.listShell, listClassName)}
          data-overflow={edges.overflow}
          data-left={edges.left}
          data-right={edges.right}
        >
          {edges.overflow ? (
            <button
              type="button"
              className={cn(styles.scrollButton, styles.scrollLeft)}
              aria-label="Scroll tabs left"
              disabled={!edges.left}
              onClick={() => scrollTabs(-1)}
            >
              <ChevronLeftIcon className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
            </button>
          ) : null}
          <div
            ref={viewportRef}
            className={styles.viewport}
            onFocusCapture={(event) => {
              if (
                event.target instanceof HTMLElement &&
                event.target.getAttribute("role") === "tab"
              ) {
                revealTab(event.target);
              }
            }}
          >
            <BaseTabs.List ref={listRef} className={styles.list} aria-label={ariaLabel}>
              {tabs.map((tab) => {
                const isActive = tab.value === value;
                return (
                  <BaseTabs.Tab key={tab.value} value={tab.value} className={styles.trigger}>
                    <span>{tab.label}</span>
                    {isActive ? (
                      <motion.span
                        className={styles.indicator}
                        layoutId="arc-tab-indicator"
                        layoutDependency={value}
                        transition={reduced ? { duration: 0 } : motionTokens.spring.morph}
                        aria-hidden="true"
                      />
                    ) : null}
                  </BaseTabs.Tab>
                );
              })}
            </BaseTabs.List>
          </div>
          {edges.overflow ? (
            <button
              type="button"
              className={cn(styles.scrollButton, styles.scrollRight)}
              aria-label="Scroll tabs right"
              disabled={!edges.right}
              onClick={() => scrollTabs(1)}
            >
              <ChevronRightIcon className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
            </button>
          ) : null}
        </div>
        <div
          className={cn(styles.panelHost, reserveSpace && styles.reserveSpace, panelHostClassName)}
          style={!reserveSpace && minPanelHeight > 0 ? { minHeight: minPanelHeight } : undefined}
        >
          {tabs.map((tab) => (
            <BaseTabs.Panel
              key={tab.value}
              value={tab.value}
              keepMounted={Boolean(keepMounted)}
              className={styles.panel}
            >
              <div
                ref={tab.value === value ? panelRef : undefined}
                className="flex min-w-0 flex-col gap-4"
              >
                {tab.content}
              </div>
            </BaseTabs.Panel>
          ))}
        </div>
      </BaseTabs.Root>
    </LayoutGroup>
  );
}
