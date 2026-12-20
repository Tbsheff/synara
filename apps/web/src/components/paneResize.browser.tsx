import "../index.css";

import type { ProjectId } from "@synara/contracts";
import { Profiler, useState, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";

import {
  canComposerHandlePanelWidth,
  createResizeDragDeferral,
  isPaneResizing,
  resolveComposerMaxPanelWidth,
} from "../lib/panelResize";
import { createDefaultRightDockState, openPaneInState } from "../rightDockStore.logic";
import { findSplitNodeById, replacePaneInTree } from "../splitView.logic";
import type { LeafPane, Pane, PaneId } from "../splitViewStore";
import { HubRightPaneShell } from "./chat/project/HubRightPaneShell";
import { RightDock } from "./chat/RightDock";
import { SplitPaneLayout } from "./chat/SplitPaneLayout";
import {
  Sidebar,
  SidebarInstanceProvider,
  SidebarProvider,
  SidebarRail,
  SIDEBAR_OFFCANVAS_MOTION_CLASS,
  type SidebarResizableOptions,
} from "./ui/sidebar";

const nextFrame = () =>
  new Promise<void>((resolve) => {
    window.requestAnimationFrame(() => resolve());
  });

function dispatchPointer(
  target: Element,
  type: "pointerdown" | "pointermove" | "pointerup" | "pointercancel",
  x: number,
  y: number,
  buttons: number,
) {
  target.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      pointerId: 1,
      pointerType: "mouse",
      button: 0,
      buttons,
      clientX: x,
      clientY: y,
    }),
  );
}

function ComposerColumn() {
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background">
      <div className="min-h-0 flex-1 overflow-y-auto p-4">Chat content</div>
      <div className="shrink-0 border-t border-border p-3">
        <form
          data-chat-composer-form="true"
          data-chat-pane-scope="single"
          className="w-full rounded-xl border border-border bg-card p-2"
        >
          <div data-chat-composer-footer="true" className="flex items-center justify-between gap-2">
            <span>Controls</span>
            <div data-chat-composer-actions="right" style={{ width: 80, flexShrink: 0 }}>
              Send
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

describe("pane resize rails", () => {
  afterEach(() => {
    window.dispatchEvent(new Event("blur"));
    vi.restoreAllMocks();
  });

  it("tracks Left Sidebar drag with 0 mid-drag commits/storage/gBR calls, clamps bounds, and commits once on pointerup", async () => {
    await page.viewport(1280, 800);
    const sidebarKey = "test_pane_resize_left_sidebar";
    const dockKey = "test_pane_resize_adjacent_dock";
    localStorage.setItem(sidebarKey, "260");
    localStorage.setItem(dockKey, "420");
    const onResize = vi.fn();
    let commits = 0;

    const sidebarResizable: SidebarResizableOptions = {
      minWidth: 208,
      resolveMaxWidth: ({ wrapper }) => Math.max(208, wrapper.clientWidth - 640),
      shouldAcceptWidth: ({ nextWidth, wrapper }) => wrapper.clientWidth - nextWidth >= 640,
      storageKey: sidebarKey,
      onResize,
    };
    const dockState = openPaneInState(createDefaultRightDockState(), {
      paneId: "diff",
      kind: "diff",
    });

    const screen = await render(
      <Profiler
        id="left-sidebar-test"
        onRender={() => {
          commits += 1;
        }}
      >
        <SidebarProvider defaultOpen className="h-screen w-screen overflow-hidden">
          <Sidebar
            side="left"
            collapsible="offcanvas"
            className={SIDEBAR_OFFCANVAS_MOTION_CLASS}
            gapClassName={SIDEBAR_OFFCANVAS_MOTION_CLASS}
            resizable={sidebarResizable}
          >
            <div>Sidebar</div>
          </Sidebar>
          <div className="relative flex h-svh min-h-0 min-w-0 flex-1">
            <SidebarInstanceProvider side="left" resizable={sidebarResizable}>
              <SidebarRail placement="content-seam" />
            </SidebarInstanceProvider>
            <div className="flex min-h-0 min-w-0 flex-1">
              <ComposerColumn />
              <RightDock
                state={dockState}
                minWidth={320}
                defaultWidth="420px"
                widthStorageKey={dockKey}
                shouldAcceptWidth={({ nextWidth, wrapper }) => {
                  const prev = wrapper.style.getPropertyValue("--sidebar-width");
                  return canComposerHandlePanelWidth({
                    nextWidth,
                    applyWidth: (w) => wrapper.style.setProperty("--sidebar-width", `${w}px`),
                    resetWidth: () => wrapper.style.setProperty("--sidebar-width", prev),
                  });
                }}
                addMenuKinds={[]}
                onClosePane={() => {}}
                onCollapse={() => {}}
                onOpenChange={() => {}}
                onAddPane={() => {}}
                renderPane={() => <div>Dock</div>}
              />
            </div>
          </div>
        </SidebarProvider>
      </Profiler>,
    );

    try {
      await nextFrame();
      await nextFrame();
      const rail = screen.container.querySelector<HTMLElement>(
        '[data-slot="sidebar-rail"][data-placement="content-seam"]',
      )!;
      const wrapper = screen.container.querySelector<HTMLElement>('[data-slot="sidebar-wrapper"]')!;
      const container = screen.container.querySelector<HTMLElement>(
        '[data-slot="sidebar"][data-side="left"] [data-slot="sidebar-container"]',
      )!;
      await expect.poll(() => Math.round(container.getBoundingClientRect().width)).toBe(260);
      const rect = rail.getBoundingClientRect();
      const startX = rect.left + rect.width / 2;
      const startY = rect.top + rect.height / 2;

      const deferredFlush = vi.fn();
      const deferral = createResizeDragDeferral(deferredFlush);

      const setItemSpy = vi.spyOn(Storage.prototype, "setItem");
      const getItemSpy = vi.spyOn(Storage.prototype, "getItem");
      const gbrSpy = vi.spyOn(Element.prototype, "getBoundingClientRect");

      onResize.mockClear();
      dispatchPointer(rail, "pointerdown", startX, startY, 1);
      expect(wrapper.dataset.resizing).toBe("true");
      expect(document.documentElement.dataset.paneResizing).toBe("true");
      expect(isPaneResizing()).toBe(true);

      commits = 0;
      setItemSpy.mockClear();
      getItemSpy.mockClear();
      gbrSpy.mockClear();

      for (const delta of [-120, 40, 80, 120, 600, 100]) {
        deferral.run();
        dispatchPointer(rail, "pointermove", startX + delta, startY, 1);
        await nextFrame();
      }

      expect(commits).toBe(0);
      expect(setItemSpy).not.toHaveBeenCalled();
      expect(getItemSpy).not.toHaveBeenCalled();
      expect(gbrSpy).not.toHaveBeenCalled();
      expect(onResize).not.toHaveBeenCalled();
      expect(deferredFlush).not.toHaveBeenCalled();

      gbrSpy.mockRestore();
      expect(Math.round(container.getBoundingClientRect().width)).toBe(360);

      dispatchPointer(rail, "pointermove", startX + 700, startY, 1);
      await nextFrame();
      expect(Math.round(container.getBoundingClientRect().width)).toBe(640);

      dispatchPointer(rail, "pointermove", startX - 500, startY, 1);
      await nextFrame();
      expect(Math.round(container.getBoundingClientRect().width)).toBe(208);

      dispatchPointer(rail, "pointermove", startX + 90, startY, 1);
      expect(container.style.width).toBe("350px");
      dispatchPointer(rail, "pointerup", startX + 100, startY, 0);
      await nextFrame();

      expect(wrapper.dataset.resizing).toBeUndefined();
      expect(document.documentElement.dataset.paneResizing).toBeUndefined();
      expect(isPaneResizing()).toBe(false);
      expect(wrapper.style.getPropertyValue("--sidebar-width")).toBe("360px");
      expect(localStorage.getItem(sidebarKey)).toBe("360");
      expect(onResize).toHaveBeenCalledTimes(1);
      expect(onResize).toHaveBeenCalledWith(360);
      expect(deferredFlush).toHaveBeenCalledTimes(1);
      deferral.dispose();
    } finally {
      await screen.unmount();
      localStorage.removeItem(sidebarKey);
      localStorage.removeItem(dockKey);
    }
  });

  it("tracks RightDock drag with 0 mid-drag commits/storage/gBR calls and cleans up on pointercancel", async () => {
    await page.viewport(1280, 800);
    const dockKey = "test_pane_resize_right_dock";
    localStorage.setItem(dockKey, "460");
    let commits = 0;

    const dockState = openPaneInState(createDefaultRightDockState(), {
      paneId: "diff",
      kind: "diff",
    });

    const screen = await render(
      <Profiler
        id="right-dock-test"
        onRender={() => {
          commits += 1;
        }}
      >
        <SidebarProvider defaultOpen className="h-screen w-screen overflow-hidden">
          <div className="flex h-full min-h-0 w-full min-w-0 flex-1">
            <ComposerColumn />
            <RightDock
              state={dockState}
              minWidth={320}
              defaultWidth="460px"
              widthStorageKey={dockKey}
              resolveMaxWidth={({ startWidth }) =>
                resolveComposerMaxPanelWidth({ startWidth, minWidth: 320 })
              }
              shouldAcceptWidth={({ nextWidth, wrapper }) => {
                const prev = wrapper.style.getPropertyValue("--sidebar-width");
                return canComposerHandlePanelWidth({
                  nextWidth,
                  applyWidth: (w) => wrapper.style.setProperty("--sidebar-width", `${w}px`),
                  resetWidth: () => wrapper.style.setProperty("--sidebar-width", prev),
                });
              }}
              addMenuKinds={[]}
              onClosePane={() => {}}
              onCollapse={() => {}}
              onOpenChange={() => {}}
              onAddPane={() => {}}
              renderPane={() => <div>Dock body</div>}
            />
          </div>
        </SidebarProvider>
      </Profiler>,
    );

    try {
      await nextFrame();
      await nextFrame();
      await nextFrame();
      const rail = screen.container.querySelector<HTMLElement>(
        '[data-slot="sidebar"][data-side="right"] [data-slot="sidebar-rail"]',
      )!;
      const container = screen.container.querySelector<HTMLElement>(
        '[data-slot="sidebar"][data-side="right"] [data-slot="sidebar-container"]',
      )!;
      const rect = rail.getBoundingClientRect();
      const startX = rect.left + rect.width / 2;
      const startY = rect.top + rect.height / 2;

      const setItemSpy = vi.spyOn(Storage.prototype, "setItem");
      const gbrSpy = vi.spyOn(Element.prototype, "getBoundingClientRect");

      dispatchPointer(rail, "pointerdown", startX, startY, 1);
      commits = 0;
      setItemSpy.mockClear();
      gbrSpy.mockClear();

      for (const delta of [-40, -80, -120]) {
        dispatchPointer(rail, "pointermove", startX + delta, startY, 1);
        await nextFrame();
      }

      expect(commits).toBe(0);
      expect(setItemSpy).not.toHaveBeenCalled();
      expect(gbrSpy).not.toHaveBeenCalled();

      gbrSpy.mockRestore();
      expect(Math.round(container.getBoundingClientRect().width)).toBe(580);

      dispatchPointer(rail, "pointercancel", startX - 120, startY, 0);
      await nextFrame();

      expect(isPaneResizing()).toBe(false);
      expect(document.documentElement.dataset.paneResizing).toBeUndefined();
      expect(localStorage.getItem(dockKey)).toBe("580");
    } finally {
      await screen.unmount();
      localStorage.removeItem(dockKey);
    }
  });

  it("tracks HubRightPaneShell drag 1:1 with 0 mid-drag commits/storage/gBR calls and cleans up on unmount", async () => {
    await page.viewport(1280, 800);
    const projectId = "test-hub-resize" as ProjectId;
    const storageKey = `hub_worker_pane_width:${projectId}`;
    localStorage.setItem(storageKey, "480");
    let commits = 0;

    const screen = await render(
      <Profiler
        id="hub-right-pane-test"
        onRender={() => {
          commits += 1;
        }}
      >
        <div className="relative flex h-screen w-screen overflow-hidden">
          <ComposerColumn />
          <HubRightPaneShell
            projectId={projectId}
            ariaLabel="Hub worker pane"
            fit="side-by-side"
            isFocused
            onFocus={() => {}}
            onClose={() => {}}
          >
            <div>Worker content</div>
          </HubRightPaneShell>
        </div>
      </Profiler>,
    );

    try {
      await nextFrame();
      const rail = screen.container.querySelector<HTMLElement>('[role="separator"]')!;
      const pane = screen.container.querySelector<HTMLElement>("[data-hub-worker-pane]")!;
      const rect = rail.getBoundingClientRect();
      const startX = rect.left + rect.width / 2;
      const startY = rect.top + rect.height / 2;

      const setItemSpy = vi.spyOn(Storage.prototype, "setItem");
      const gbrSpy = vi.spyOn(Element.prototype, "getBoundingClientRect");

      dispatchPointer(rail, "pointerdown", startX, startY, 1);
      expect(pane.dataset.resizing).toBe("true");
      commits = 0;
      setItemSpy.mockClear();
      gbrSpy.mockClear();

      const overlay = document.querySelector("[data-panel-resize-overlay]") ?? rail;
      dispatchPointer(overlay, "pointermove", startX - 60, startY, 1);
      await nextFrame();
      dispatchPointer(overlay, "pointermove", startX - 120, startY, 1);
      await nextFrame();

      expect(commits).toBe(0);
      expect(setItemSpy).not.toHaveBeenCalled();
      expect(gbrSpy).not.toHaveBeenCalled();

      gbrSpy.mockRestore();
      expect(Math.abs(pane.getBoundingClientRect().width - 600)).toBeLessThanOrEqual(1);

      dispatchPointer(overlay, "pointerup", startX - 132, startY, 0);
      await nextFrame();

      expect(pane.dataset.resizing).toBeUndefined();
      expect(isPaneResizing()).toBe(false);
      expect(document.querySelector("[data-panel-resize-overlay]")).toBeNull();
      expect(Number(localStorage.getItem(storageKey))).toBe(612);
      rail.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, shiftKey: true }),
      );
      await nextFrame();
      expect(Number(localStorage.getItem(storageKey))).toBe(564);

      const railAfter = screen.container.querySelector<HTMLElement>('[role="separator"]')!;
      const afterRect = railAfter.getBoundingClientRect();
      dispatchPointer(
        railAfter,
        "pointerdown",
        afterRect.left + afterRect.width / 2,
        afterRect.top + afterRect.height / 2,
        1,
      );
      expect(isPaneResizing()).toBe(true);
      await screen.unmount();
      expect(isPaneResizing()).toBe(false);
      expect(document.querySelector("[data-panel-resize-overlay]")).toBeNull();
    } finally {
      localStorage.removeItem(storageKey);
    }
  });

  it("tracks SplitPaneLayout drag with 0 mid-drag React commits and commits once on release", async () => {
    await page.viewport(1000, 800);
    let commits = 0;
    const onCommit = vi.fn();

    const makeLeaf = (id: string): LeafPane => ({
      kind: "leaf",
      id,
      threadId: null,
      panel: {
        panel: null,
        diffTurnId: null,
        diffFilePath: null,
        hasOpenedPanel: false,
        lastOpenPanel: "browser",
      },
    });

    function SplitHarness() {
      const [pane, setPane] = useState<Pane>({
        kind: "split",
        id: "root",
        direction: "horizontal",
        ratio: 0.5,
        first: makeLeaf("left"),
        second: makeLeaf("right"),
      });
      return (
        <div style={{ display: "flex", width: 800, height: 600 }}>
          <SplitPaneLayout
            pane={pane}
            onSetRatio={(id: PaneId, ratio: number) => {
              onCommit(id, ratio);
              const node = findSplitNodeById(pane, id)!;
              setPane(replacePaneInTree(pane, id, { ...node, ratio }));
            }}
            renderLeaf={({ leaf }): ReactNode => (
              <div data-test-leaf={leaf.id} className="flex-1">
                {leaf.id}
              </div>
            )}
          />
        </div>
      );
    }

    const screen = await render(
      <Profiler
        id="split-layout-test"
        onRender={() => {
          commits += 1;
        }}
      >
        <SplitHarness />
      </Profiler>,
    );

    try {
      await nextFrame();
      const divider = screen.container.querySelector<HTMLElement>('[data-split-node-id="root"]')!;
      const leftLeaf =
        screen.container.querySelector<HTMLElement>('[data-test-leaf="left"]')!.parentElement!;
      const container = screen.container.querySelector<HTMLElement>(
        '[data-split-container="true"]',
      )!;
      const dividerRect = divider.getBoundingClientRect();
      const startX = Math.floor(dividerRect.left) + 3;
      const startY = dividerRect.top + dividerRect.height / 2;

      dispatchPointer(divider, "pointerdown", startX, startY, 1);
      expect(container.dataset.resizing).toBe("true");
      commits = 0;

      const overlay = document.querySelector("[data-panel-resize-overlay]") ?? divider;
      dispatchPointer(overlay, "pointermove", startX + 80, startY, 1);
      expect(divider.style.left).toBe("60%");
      await nextFrame();
      dispatchPointer(overlay, "pointermove", startX + 120, startY, 1);
      await nextFrame();

      expect(commits).toBe(0);
      expect(onCommit).not.toHaveBeenCalled();
      expect(leftLeaf.getBoundingClientRect().width).toBeCloseTo(520, 0);

      dispatchPointer(overlay, "pointerup", startX + 140, startY, 0);
      await nextFrame();

      expect(container.dataset.resizing).toBeUndefined();
      expect(isPaneResizing()).toBe(false);
      expect(onCommit).toHaveBeenCalledTimes(1);
      expect(onCommit).toHaveBeenCalledWith("root", 0.675);

      dispatchPointer(divider, "pointerdown", startX + 140, startY, 1);
      dispatchPointer(divider, "pointermove", startX - 500, startY, 1);
      expect(divider.style.left).toBe("25%");
      dispatchPointer(divider, "pointercancel", startX - 500, startY, 0);
      expect(divider.style.left).toBe("67.5%");
      expect(onCommit).toHaveBeenCalledTimes(1);
    } finally {
      await screen.unmount();
    }
  });
});
