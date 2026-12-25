import { DndContext, PointerSensor, closestCenter, useSensor, useSensors } from "@dnd-kit/core";
import { restrictToFirstScrollableAncestor, restrictToHorizontalAxis } from "@dnd-kit/modifiers";
import { SortableContext, horizontalListSortingStrategy, useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  type CSSProperties,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { useTranslation } from "~/i18n";
import { CentralIcon } from "~/lib/central-icons";
import { ChevronDownIcon, DragHandleIcon } from "~/lib/icons";
import { createResizeDragDeferral } from "~/lib/panelResize";
import { middleClickCloseHandlers } from "~/lib/tabStrip";
import { cn } from "~/lib/utils";

import { Button } from "../ui/button";
import { Menu, MenuItem, MenuTrigger } from "../ui/menu";
import { ComposerPickerMenuPopup } from "./ComposerPickerMenuPopup";
import { DOCK_HEADER_ICON_BUTTON_CLASS, SurfaceTabStrip } from "./chatHeaderControls";
import {
  HUB_PINNED_CONTEXT_TAB_KEY,
  HUB_PINNED_THREADS_TAB_KEY,
  type HubPinnedTabKey,
} from "./rightSurfaceCoordination.logic";
import { HubPinnedTabs } from "./project/HubRightPaneTabBar";
import { findHiddenSurfaceTabIndexes } from "./surfaceContentTabs.logic";

const UNIFIED_ACTIVE_INDICATOR_CLASS =
  "pointer-events-none absolute inset-x-0 bottom-0 h-[1.5px] rounded-full bg-foreground transition-[scale,opacity] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] starting:scale-x-75 starting:opacity-0 motion-reduce:transition-none motion-reduce:starting:scale-x-100 motion-reduce:starting:opacity-100";

const TOOL_TAB_CLOSE_BUTTON_CLASS =
  "relative -me-1 inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-sm text-muted-foreground outline-none transition-[opacity,background-color,color,scale] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none hover:bg-[color-mix(in_srgb,var(--foreground)_8%,transparent)] hover:text-foreground motion-safe:active:scale-[0.96] after:absolute after:-inset-y-2 after:-inset-x-1 after:content-[''] focus-visible:ring-1 focus-visible:ring-ring/60";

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
  readonly onJumpToNextWaiting?: (() => void) | undefined;
  readonly onMoveToolTab?: ((key: string, overKey: string) => void) | undefined;
  readonly trailing?: ReactNode;
}

function UnifiedToolTabIcon({
  icon,
  active,
  draggable,
  isDragging,
}: {
  readonly icon: ReactNode;
  readonly active: boolean;
  readonly draggable: boolean;
  readonly isDragging: boolean;
}) {
  return (
    <span className="relative flex size-3.5 shrink-0 items-center justify-center">
      <span
        className={cn(
          "flex items-center justify-center transition-opacity duration-150",
          active ? "opacity-100" : "opacity-75 group-hover/dock-tab:opacity-100",
          draggable && "group-hover/dock-tab:opacity-0",
          isDragging && "opacity-0",
        )}
      >
        {icon}
      </span>
      {draggable ? (
        <DragHandleIcon
          aria-hidden
          className={cn(
            "absolute size-3.5 text-muted-foreground opacity-0 transition-opacity duration-150 group-hover/dock-tab:opacity-100",
            isDragging && "opacity-100",
          )}
        />
      ) : null}
    </span>
  );
}

function UnifiedToolTabItem({
  tab,
  active,
  draggable,
  sortable,
}: {
  readonly tab: UnifiedRightDockToolTab;
  readonly active: boolean;
  readonly draggable: boolean;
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
      className={cn(
        "group/dock-tab relative flex h-full shrink-0 items-center gap-1 [-webkit-app-region:no-drag]",
        isDragging && "z-10",
      )}
      {...middleClickCloseHandlers(tab.onClose)}
    >
      <button
        type="button"
        role="tab"
        aria-selected={active}
        title={tab.title}
        onClick={(event) => {
          event.stopPropagation();
          tab.onSelect?.();
        }}
        className={cn(
          "relative inline-flex h-full min-w-0 max-w-[10.5rem] shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap px-0.5 text-ui transition-[color,scale] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none motion-safe:active:scale-[0.96] focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring focus-visible:rounded-sm",
          active
            ? "font-medium text-foreground"
            : "font-normal text-muted-foreground hover:text-foreground",
          dragCursorClass,
        )}
      >
        <UnifiedToolTabIcon
          icon={tab.icon}
          active={active}
          draggable={draggable}
          isDragging={isDragging}
        />
        <span className="min-w-0 truncate tabular-nums">{tab.title}</span>
      </button>
      <button
        type="button"
        aria-label={closeLabel}
        title={closeLabel}
        onPointerDown={sortable ? (event) => event.stopPropagation() : undefined}
        onClick={handleClose}
        className={cn(
          TOOL_TAB_CLOSE_BUTTON_CLASS,
          active
            ? "opacity-75 hover:opacity-100"
            : "opacity-0 group-focus-within/dock-tab:opacity-100 group-hover/dock-tab:opacity-100 pointer-coarse:pointer-events-none",
        )}
      >
        <CentralIcon name="cross-small" className="size-3.5 shrink-0" />
      </button>
      {active ? <span aria-hidden className={UNIFIED_ACTIVE_INDICATOR_CLASS} /> : null}
    </div>
  );
}

function SortableUnifiedToolTabItem({
  tab,
  active,
}: {
  readonly tab: UnifiedRightDockToolTab;
  readonly active: boolean;
}) {
  const sortable = useSortable({ id: tab.key });
  return (
    <UnifiedToolTabItem
      tab={tab}
      active={active}
      draggable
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
  activeToolTabKey,
}: {
  readonly hiddenToolTabs: readonly UnifiedRightDockToolTab[];
  readonly activeToolTabKey: string | null;
}) {
  const { t } = useTranslation();
  if (hiddenToolTabs.length === 0) return null;

  return (
    <Menu modal={false}>
      <MenuTrigger
        render={
          <Button
            variant="chrome"
            size="icon-xs"
            aria-label={t("chat:more", {
              value0: hiddenToolTabs.length,
              value1: hiddenToolTabs.length === 1 ? t("computer:tab") : t("chat:tabs"),
            })}
            title={t("chat:showHiddenTabs")}
            className={cn(DOCK_HEADER_ICON_BUTTON_CLASS, "shrink-0 self-center")}
          />
        }
      >
        <ChevronDownIcon className="size-3.5" />
      </MenuTrigger>
      <ComposerPickerMenuPopup align="end" side="bottom" className="w-64 min-w-48">
        {hiddenToolTabs.map((tab) => (
          <MenuItem
            key={tab.key}
            disabled={!tab.onSelect}
            onClick={() => tab.onSelect?.()}
            data-active={tab.key === activeToolTabKey ? "" : undefined}
          >
            <span className="flex size-3.5 shrink-0 items-center justify-center">{tab.icon}</span>
            <span className="min-w-0 truncate">{tab.title}</span>
          </MenuItem>
        ))}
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
  onJumpToNextWaiting,
  onMoveToolTab,
  trailing,
}: UnifiedRightDockTabBarProps) {
  const { t } = useTranslation();
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
  const navRef = useRef<HTMLElement>(null);
  const [hiddenToolTabIndexes, setHiddenToolTabIndexes] = useState<readonly number[]>([]);
  const toolTabCount = toolTabs.length;
  const canReorderToolTabs = Boolean(onMoveToolTab) && toolTabCount > 1;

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
    return canReorderToolTabs ? (
      <SortableUnifiedToolTabItem key={tab.key} tab={tab} active={active} />
    ) : (
      <UnifiedToolTabItem key={tab.key} tab={tab} active={active} draggable={false} />
    );
  });

  const toolStrip =
    toolTabCount > 0 ? (
      <SurfaceTabStrip
        activeKey={activeToolTabKey}
        className="unified-right-dock-tabs h-full min-w-0 flex-initial items-stretch gap-3.5"
      >
        {toolTabNodes}
      </SurfaceTabStrip>
    ) : null;

  return (
    <nav
      ref={navRef}
      aria-label={t("chat:openPanels")}
      className="flex h-full min-w-0 flex-1 items-stretch gap-1.5"
    >
      <div
        role="tablist"
        aria-label={ariaLabel}
        className="flex h-full min-w-0 flex-initial items-stretch gap-3.5"
      >
        <HubPinnedTabs
          activeTab={
            activePinnedTabKey === HUB_PINNED_THREADS_TAB_KEY
              ? scheduledActive
                ? "scheduled"
                : "activity"
              : activePinnedTabKey === HUB_PINNED_CONTEXT_TAB_KEY
                ? "context"
                : null
          }
          threadsTestId="hub-panel-tab-threads"
          contextTestId="hub-panel-tab-context"
          threadCount={threadCount}
          waitingCount={waitingCount}
          onSelectThreads={onSelectThreads}
          onSelectContext={onSelectContext}
          onSelectScheduled={onSelectScheduled}
          onJumpToNextWaiting={onJumpToNextWaiting}
        />

        {toolTabCount > 0 ? (
          <>
            <span
              aria-hidden
              className="my-auto h-3.5 w-px shrink-0 bg-[var(--app-surface-divider)]"
            />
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
        activeToolTabKey={activeToolTabKey}
      />
      {trailing ? <div className="flex shrink-0 items-center self-center">{trailing}</div> : null}
    </nav>
  );
}
