import { DndContext, PointerSensor, closestCenter, useSensor, useSensors } from "@dnd-kit/core";
import { restrictToFirstScrollableAncestor, restrictToHorizontalAxis } from "@dnd-kit/modifiers";
import { SortableContext, horizontalListSortingStrategy, useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { useTranslation } from "~/i18n";
import { CentralIcon } from "~/lib/central-icons";
import { ChevronDownIcon } from "~/lib/icons";
import { createResizeDragDeferral } from "~/lib/panelResize";
import { middleClickCloseHandlers } from "~/lib/tabStrip";
import { cn } from "~/lib/utils";

import { Button } from "../ui/button";
import { Menu, MenuItem, MenuTrigger } from "../ui/menu";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { ComposerPickerMenuPopup } from "./ComposerPickerMenuPopup";
import { SurfaceTabStrip } from "./chatHeaderControls";
import {
  HUB_PINNED_CONTEXT_TAB_KEY,
  HUB_PINNED_THREADS_TAB_KEY,
  type HubPinnedTabKey,
} from "./rightSurfaceCoordination.logic";
import {
  HUB_PANEL_TAB_CLASS,
  HubPinnedTabs,
  type HubTabKeyboardItemProps,
  useHubTabIconFit,
} from "./project/HubRightPaneTabBar";
import type { HubRightPaneTab } from "./project/hubWorkerPane.logic";
import { findHiddenSurfaceTabIndexes } from "./surfaceContentTabs.logic";

export interface UnifiedRightDockToolTab {
  readonly key: string;
  readonly title: string;
  readonly icon: ReactNode;
  readonly onSelect?: (() => void) | undefined;
  readonly onClose: () => void;
}

export interface UnifiedRightDockTabBarProps {
  readonly ariaLabel: string;
  readonly activePinnedTabKey: HubPinnedTabKey | null;
  readonly activeToolTabKey: string | null;
  readonly threadCount: number;
  readonly waitingCount: number;
  readonly toolTabs: readonly UnifiedRightDockToolTab[];
  readonly onSelectThreads: () => void;
  readonly onSelectContext: () => void;
  readonly scheduledActive?: boolean | undefined;
  readonly onSelectScheduled?: (() => void) | undefined;
  readonly onMoveToolTab?: ((key: string, overKey: string) => void) | undefined;
  readonly trailing?: ReactNode;
}

function UnifiedToolTabItem({
  tab,
  active,
  draggable,
  keyboardProps,
  sortable,
}: {
  readonly tab: UnifiedRightDockToolTab;
  readonly active: boolean;
  readonly draggable: boolean;
  readonly keyboardProps: HubTabKeyboardItemProps;
  readonly sortable?:
    | {
        readonly setNodeRef: (node: HTMLElement | null) => void;
        readonly style: CSSProperties;
        readonly isDragging: boolean;
        readonly listeners: ReturnType<typeof useSortable>["listeners"];
      }
    | undefined;
}) {
  const { t } = useTranslation();
  const closeLabel = t("common:closeNamedItem", { title: tab.title });
  const isDragging = sortable?.isDragging ?? false;
  const dragCursorClass = draggable ? (isDragging ? "cursor-grabbing" : "cursor-grab") : undefined;
  const handleClose = (event: MouseEvent) => {
    event.stopPropagation();
    tab.onClose();
  };

  return (
    <div
      ref={sortable?.setNodeRef}
      style={sortable?.style}
      {...sortable?.listeners}
      onPointerDown={(event: PointerEvent) => {
        if (!event.ctrlKey) {
          sortable?.listeners?.onPointerDown?.(event);
        }
      }}
      data-surface-tab=""
      data-surface-tab-active={active ? "" : undefined}
      data-hub-panel-tab=""
      data-hub-closable=""
      className={cn("relative flex shrink-0 [-webkit-app-region:no-drag]", isDragging && "z-10")}
      {...middleClickCloseHandlers(tab.onClose)}
    >
      <Tooltip>
        <TooltipTrigger
          render={
            <button
              type="button"
              role="tab"
              aria-selected={active}
              {...keyboardProps}
              onClick={(event) => {
                event.stopPropagation();
                tab.onSelect?.();
              }}
              className={cn(HUB_PANEL_TAB_CLASS, "min-w-0 max-w-[10.5rem]", dragCursorClass)}
            />
          }
        >
          <span
            aria-hidden
            data-hub-tab-icon=""
            className="flex size-5 shrink-0 items-center justify-center [&_[data-slot=central-icon]]:size-[18px] [&_svg]:size-[18px]"
          >
            {tab.icon}
          </span>
          <span data-hub-tab-label="" className="min-w-0 truncate tabular-nums">
            {tab.title}
          </span>
        </TooltipTrigger>
        <TooltipPopup side="bottom" className="hub-tooltip hub-shell-tooltip">
          {tab.title}
        </TooltipPopup>
      </Tooltip>
      <button
        type="button"
        data-hub-tab-close=""
        aria-label={closeLabel}
        onPointerDown={sortable ? (event) => event.stopPropagation() : undefined}
        onClick={handleClose}
        className="hub-focus"
      >
        <CentralIcon name="cross-small" className="size-4" />
      </button>
    </div>
  );
}

function SortableUnifiedToolTabItem({
  tab,
  active,
  keyboardProps,
}: {
  readonly tab: UnifiedRightDockToolTab;
  readonly active: boolean;
  readonly keyboardProps: HubTabKeyboardItemProps;
}) {
  const sortable = useSortable({ id: tab.key });
  return (
    <UnifiedToolTabItem
      tab={tab}
      active={active}
      draggable
      keyboardProps={keyboardProps}
      sortable={{
        setNodeRef: sortable.setNodeRef,
        style: {
          transform: CSS.Translate.toString(sortable.transform),
          transition: sortable.transition,
        },
        isDragging: sortable.isDragging,
        listeners: sortable.listeners,
      }}
    />
  );
}

function UnifiedHiddenToolTabsMenu({
  hiddenToolTabs,
  totalToolTabCount,
  activeToolTabKey,
}: {
  readonly hiddenToolTabs: readonly UnifiedRightDockToolTab[];
  readonly totalToolTabCount: number;
  readonly activeToolTabKey: string | null;
}) {
  const { t } = useTranslation();
  if (hiddenToolTabs.length === 0) return null;
  const triggerCountText =
    hiddenToolTabs.length < totalToolTabCount
      ? `+${hiddenToolTabs.length}`
      : String(hiddenToolTabs.length);

  return (
    <Menu modal={false}>
      <MenuTrigger
        render={
          <Button
            variant="chrome"
            size="xs"
            data-testid="hub-dock-overflow-tabs-trigger"
            aria-label={t("chat:more", {
              value0: hiddenToolTabs.length,
              value1: hiddenToolTabs.length === 1 ? t("computer:tab") : t("chat:tabs"),
            })}
            title={t("chat:showHiddenTabs")}
            className="!h-7 shrink-0 self-center gap-0.5 rounded-lg squircle px-1 @[360px]/docktabs:px-1.5 text-muted-foreground transition-[color,background-color,scale] duration-150 ease-out motion-reduce:transition-none hover:text-foreground motion-safe:active:not-disabled:scale-[0.96]"
          />
        }
      >
        <span className="text-ui-xs font-medium leading-none tabular-nums">{triggerCountText}</span>
        <ChevronDownIcon className="size-3 shrink-0 opacity-75" aria-hidden />
      </MenuTrigger>
      <ComposerPickerMenuPopup align="end" side="bottom" className="w-68 min-w-52">
        {hiddenToolTabs.map((tab) => {
          const isActive = tab.key === activeToolTabKey;
          const closeLabel = t("common:closeNamedItem", { title: tab.title });
          return (
            <div key={tab.key} className="flex items-center gap-0.5">
              <MenuItem
                disabled={!tab.onSelect}
                onClick={() => tab.onSelect?.()}
                title={tab.title}
                data-active={isActive ? "" : undefined}
                className="min-w-0 flex-1"
              >
                <span className="flex size-3.5 shrink-0 items-center justify-center opacity-80">
                  {tab.icon}
                </span>
                <span className={cn("min-w-0 flex-1 truncate", isActive && "font-medium")}>
                  {tab.title}
                </span>
                {isActive ? (
                  <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-foreground" />
                ) : null}
              </MenuItem>
              <button
                type="button"
                aria-label={closeLabel}
                title={closeLabel}
                onPointerDown={(event) => event.stopPropagation()}
                onClick={(event) => {
                  event.stopPropagation();
                  tab.onClose();
                }}
                className="me-0.5 inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground opacity-70 transition-[opacity,background-color,color,scale] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none hover:bg-[color-mix(in_srgb,var(--foreground)_10%,transparent)] hover:text-foreground hover:opacity-100 motion-safe:active:scale-[0.96] focus-visible:opacity-100 focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring/60"
              >
                <CentralIcon name="cross-small" className="size-3.5 shrink-0" />
              </button>
            </div>
          );
        })}
      </ComposerPickerMenuPopup>
    </Menu>
  );
}

export function UnifiedRightDockTabBar({
  ariaLabel,
  activePinnedTabKey,
  activeToolTabKey,
  threadCount,
  waitingCount,
  toolTabs,
  onSelectThreads,
  onSelectContext,
  scheduledActive,
  onSelectScheduled,
  onMoveToolTab,
  trailing,
}: UnifiedRightDockTabBarProps) {
  const { t } = useTranslation();
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
  const navRef = useRef<HTMLElement>(null);
  useHubTabIconFit(navRef);
  const tabButtonRefs = useRef(new Map<string, HTMLButtonElement>());
  const [hiddenToolTabIndexes, setHiddenToolTabIndexes] = useState<readonly number[]>([]);
  const toolTabCount = toolTabs.length;
  const canReorderToolTabs = Boolean(onMoveToolTab) && toolTabCount > 1;
  const activePinnedTab: HubRightPaneTab | null =
    activePinnedTabKey === HUB_PINNED_THREADS_TAB_KEY
      ? scheduledActive
        ? "scheduled"
        : "activity"
      : activePinnedTabKey === HUB_PINNED_CONTEXT_TAB_KEY
        ? "context"
        : null;
  const showScheduledTab = activePinnedTab === "scheduled" && onSelectScheduled !== undefined;
  const orderedTabKeys = [
    "pinned:activity",
    "pinned:context",
    ...(showScheduledTab ? ["pinned:scheduled"] : []),
    ...toolTabs.map((tab) => `tool:${tab.key}`),
  ];
  const activeUnifiedKey =
    activeToolTabKey && toolTabs.some((tab) => tab.key === activeToolTabKey)
      ? `tool:${activeToolTabKey}`
      : activePinnedTab
        ? `pinned:${activePinnedTab}`
        : "pinned:activity";

  const selectUnifiedTabKey = (key: string) => {
    if (key === "pinned:activity") {
      onSelectThreads();
    } else if (key === "pinned:context") {
      onSelectContext();
    } else if (key === "pinned:scheduled") {
      onSelectScheduled?.();
    } else if (key.startsWith("tool:")) {
      const toolKey = key.slice("tool:".length);
      toolTabs.find((tab) => tab.key === toolKey)?.onSelect?.();
    }
  };

  const handleUnifiedTabKeyDown = (
    event: ReactKeyboardEvent<HTMLButtonElement>,
    currentKey: string,
  ) => {
    if (orderedTabKeys.length === 0) return;
    let nextKey: string | undefined;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      const currentIndex = Math.max(0, orderedTabKeys.indexOf(currentKey));
      nextKey = orderedTabKeys[(currentIndex + 1) % orderedTabKeys.length];
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      const currentIndex = Math.max(0, orderedTabKeys.indexOf(currentKey));
      nextKey = orderedTabKeys[(currentIndex - 1 + orderedTabKeys.length) % orderedTabKeys.length];
    } else if (event.key === "Home") {
      nextKey = orderedTabKeys[0];
    } else if (event.key === "End") {
      nextKey = orderedTabKeys[orderedTabKeys.length - 1];
    } else {
      return;
    }
    event.preventDefault();
    if (!nextKey || nextKey === currentKey) return;
    selectUnifiedTabKey(nextKey);
    tabButtonRefs.current.get(nextKey)?.focus();
  };

  const getUnifiedTabKeyboardProps = (key: string): HubTabKeyboardItemProps => ({
    ref: (node: HTMLButtonElement | null) => {
      if (node) {
        tabButtonRefs.current.set(key, node);
      } else {
        tabButtonRefs.current.delete(key);
      }
    },
    tabIndex: key === activeUnifiedKey ? 0 : -1,
    onKeyDown: (event) => handleUnifiedTabKeyDown(event, key),
  });

  useLayoutEffect(() => {
    const strip = navRef.current?.querySelector<HTMLElement>(".unified-right-dock-tabs");
    if (!strip) return;
    let frame: number | null = null;
    const measure = () => {
      frame = null;
      const stripRect = strip.getBoundingClientRect();
      const next = findHiddenSurfaceTabIndexes(
        { left: stripRect.left, right: stripRect.right },
        Array.from(strip.querySelectorAll<HTMLElement>("[data-surface-tab]"), (tab) => {
          const rect = tab.getBoundingClientRect();
          return { left: rect.left, right: rect.right };
        }),
      );
      setHiddenToolTabIndexes((previous) =>
        previous.length === next.length && previous.every((index, i) => index === next[i])
          ? previous
          : next,
      );
    };
    const schedule = () => {
      if (frame === null) frame = window.requestAnimationFrame(measure);
    };
    const deferred = createResizeDragDeferral(schedule);
    schedule();
    const resizeObserver = new ResizeObserver(deferred.run);
    resizeObserver.observe(strip);
    strip.addEventListener("scroll", schedule, { passive: true });
    return () => {
      if (frame !== null) window.cancelAnimationFrame(frame);
      resizeObserver.disconnect();
      deferred.dispose();
      strip.removeEventListener("scroll", schedule);
    };
  }, [toolTabCount]);

  const hiddenToolTabs =
    toolTabCount === 0
      ? []
      : hiddenToolTabIndexes.flatMap((index) => {
          const tab = toolTabs[index];
          return tab ? [tab] : [];
        });

  const toolTabNodes = toolTabs.map((tab) => {
    const active = tab.key === activeToolTabKey;
    const keyboardProps = getUnifiedTabKeyboardProps(`tool:${tab.key}`);
    return canReorderToolTabs ? (
      <SortableUnifiedToolTabItem
        key={tab.key}
        tab={tab}
        active={active}
        keyboardProps={keyboardProps}
      />
    ) : (
      <UnifiedToolTabItem
        key={tab.key}
        tab={tab}
        active={active}
        draggable={false}
        keyboardProps={keyboardProps}
      />
    );
  });

  const toolStrip =
    toolTabCount > 0 ? (
      <SurfaceTabStrip
        activeKey={activeToolTabKey}
        className="unified-right-dock-tabs h-full min-w-0 flex-initial items-center gap-[3px] px-px [--scroll-fade-s-size:0px] [--scroll-fade-e-size:0px] @[360px]/docktabs:[--scroll-fade-e-size:0.75rem]"
      >
        {toolTabNodes}
      </SurfaceTabStrip>
    ) : null;

  return (
    <nav
      ref={navRef}
      aria-label={t("chat:openPanels")}
      data-hub-tabs=""
      className="flex h-full min-w-0 flex-1 items-center gap-1"
    >
      <div
        role="tablist"
        aria-label={ariaLabel}
        className="flex h-full min-w-0 flex-initial items-center gap-0.5"
      >
        <HubPinnedTabs
          activeTab={activePinnedTab}
          threadsTestId="hub-panel-tab-threads"
          contextTestId="hub-panel-tab-context"
          threadCount={threadCount}
          badgeCount={waitingCount}
          onSelectThreads={onSelectThreads}
          onSelectContext={onSelectContext}
          onSelectScheduled={onSelectScheduled}
          getTabKeyboardProps={(tab) => getUnifiedTabKeyboardProps(`pinned:${tab}`)}
        />

        {toolTabCount > 0 ? (
          <>
            {canReorderToolTabs && onMoveToolTab ? (
              <DndContext
                sensors={sensors}
                collisionDetection={closestCenter}
                modifiers={[restrictToHorizontalAxis, restrictToFirstScrollableAncestor]}
                onDragEnd={({ active, over }) => {
                  if (over && active.id !== over.id) {
                    onMoveToolTab(String(active.id), String(over.id));
                  }
                }}
              >
                <SortableContext
                  items={toolTabs.map((tab) => tab.key)}
                  strategy={horizontalListSortingStrategy}
                >
                  {toolStrip}
                </SortableContext>
              </DndContext>
            ) : (
              toolStrip
            )}
          </>
        ) : null}
      </div>
      <UnifiedHiddenToolTabsMenu
        hiddenToolTabs={hiddenToolTabs}
        totalToolTabCount={toolTabCount}
        activeToolTabKey={activeToolTabKey}
      />
      {trailing ? (
        <div data-hub-tab-trailing="" className="flex shrink-0 items-center">
          {trailing}
        </div>
      ) : null}
    </nav>
  );
}
