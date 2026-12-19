import { ThreadId } from "@synara/contracts";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import "../../index.css";

const route = vi.hoisted(() => ({ threadId: "toast-thread" }));
vi.mock("@tanstack/react-router", () => ({ useParams: () => route.threadId }));
vi.mock("../../hooks/useDiffRouteSearch", () => ({ useDiffRouteSearch: () => ({}) }));

import { AnchoredToastProvider, ToastProvider, anchoredToastManager, toastManager } from "./toast";
import { installGlassOverlayCutout } from "../../lib/glassOverlayCutout";
import { buildGitActionFailureToast } from "../GitActionsControl.logic";

let root: Root;
let host: HTMLDivElement;

function renderToasts() {
  flushSync(() =>
    root.render(
      <ToastProvider>
        <button data-testid="outside">Outside the toast</button>
      </ToastProvider>,
    ),
  );
}

function dismissButton(): HTMLButtonElement {
  return document.querySelector<HTMLButtonElement>('[data-slot="toast-close"]')!;
}

function addTimedToast(onClose: () => void) {
  flushSync(() =>
    toastManager.add({
      title: "Thread notice",
      timeout: 0,
      onClose,
      data: { threadId: ThreadId.makeUnsafe("toast-thread"), dismissAfterVisibleMs: 1_000 },
    }),
  );
}

it("shows the failed Git step and copyable error until dismissed", async () => {
  const message = "Codex authentication failed (401 Unauthorized). Check credentials in Settings.";
  flushSync(() =>
    toastManager.add(
      buildGitActionFailureToast({
        message,
        phase: "pr",
        threadId: ThreadId.makeUnsafe("toast-thread"),
      }),
    ),
  );
  expect(document.querySelector('[data-slot="toast-description"]')?.textContent).toBe(message);
  expect(document.querySelector('[data-slot="toast-title"]')?.textContent).toBe(
    "PR creation failed",
  );
  expect(document.querySelector('button[aria-label="Copy error message"]')).not.toBeNull();
  await vi.advanceTimersByTimeAsync(20_000);
  expect(document.querySelector('[data-slot="toast-description"]')?.textContent).toBe(message);
});

beforeEach(() => {
  route.threadId = "toast-thread";
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  renderToasts();
});

afterEach(() => {
  flushSync(() => root.unmount());
  host.remove();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("toast focus and visible lifetime", () => {
  it("pauses while a toast control has focus and resumes the remaining visible time", async () => {
    const onClose = vi.fn();
    addTimedToast(onClose);
    await vi.advanceTimersByTimeAsync(400);
    dismissButton().focus();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(onClose).not.toHaveBeenCalled();

    host.querySelector<HTMLButtonElement>("button")!.focus();
    await vi.advanceTimersByTimeAsync(599);
    expect(onClose).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("does not restart a hidden thread's timer from a queued focus event", async () => {
    const onClose = vi.fn();
    addTimedToast(onClose);
    dismissButton().focus();
    await Promise.resolve();

    host.querySelector<HTMLButtonElement>("button")!.focus();
    route.threadId = "another-thread";
    renderToasts();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(onClose).not.toHaveBeenCalled();

    route.threadId = "toast-thread";
    renderToasts();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("keeps the dismiss control accessible while focused and runs its callback once", async () => {
    const onClose = vi.fn();
    flushSync(() => toastManager.add({ title: "Notice", timeout: 0, data: { onClose } }));
    const button = dismissButton();
    flushSync(() => button.focus());
    expect(button.getAttribute("aria-hidden")).not.toBe("true");
    flushSync(() => button.click());
    await Promise.resolve();
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("waits for archive undo, then clears focus before closing", async () => {
    let finishUndo!: (restored: boolean) => void;
    const onClose = vi.fn();
    const onNoUndo = vi.fn();
    flushSync(() =>
      toastManager.add({
        timeout: 0,
        onClose,
        data: {
          dismissAfterVisibleMs: 1_000,
          archiveUndo: {
            onUndo: () =>
              new Promise<boolean>((resolve) => {
                finishUndo = resolve;
              }),
            onViewArchived: () => {},
            onNoUndo,
          },
        },
      }),
    );
    const undo = Array.from(document.querySelectorAll("button")).find(
      (button) => button.textContent === "Undo",
    )!;
    flushSync(() => {
      undo.focus();
      undo.click();
    });
    expect(dismissButton().disabled).toBe(true);
    dismissButton().click();
    expect(onNoUndo).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(onClose).not.toHaveBeenCalled();
    finishUndo(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(onClose).toHaveBeenCalledOnce();
    expect(onNoUndo).not.toHaveBeenCalled();
    expect(document.activeElement).not.toBe(undo);
  });

  it("starts archive cleanup only after the Undo toast's visible lifetime", async () => {
    const onNoUndo = vi.fn();
    flushSync(() =>
      toastManager.add({
        timeout: 0,
        data: {
          dismissAfterVisibleMs: 1_000,
          archiveUndo: { onUndo: () => true, onViewArchived: () => {}, onNoUndo },
        },
      }),
    );
    dismissButton().focus();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(onNoUndo).not.toHaveBeenCalled();
    host.querySelector<HTMLButtonElement>('button[data-testid="outside"]')!.focus();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(onNoUndo).toHaveBeenCalledOnce();
  });
});

describe("collapsed top-center stack", () => {
  it("hides toasts behind the front one so wider ones do not peek out", () => {
    flushSync(() =>
      toastManager.add({ title: "A much longer older notification title", timeout: 0 }),
    );
    flushSync(() => toastManager.add({ title: "Newer", timeout: 0 }));
    const [front, behind] = Array.from(
      document.querySelectorAll<HTMLElement>('[data-slot="toast-viewport"] > [data-position]'),
    );
    expect(front!.textContent).toContain("Newer");
    expect(getComputedStyle(front!).pointerEvents).not.toBe("none");
    expect(behind!.textContent).toContain("older notification");
    expect(getComputedStyle(behind!).pointerEvents).toBe("none");
  });
});

describe("toast isolation from chat surface", () => {
  it("does not rerender the chat surface or re-clip the translucent app root when toasts appear, update, or disappear", async () => {
    const html = document.documentElement;
    const previousMaterial = html.dataset.windowMaterial;
    const previousScope = html.dataset.windowTranslucency;
    html.dataset.windowMaterial = "translucent";
    html.dataset.windowTranslucency = "window";

    const appRoot = document.createElement("div");
    appRoot.style.cssText = "position:fixed;inset:0";
    document.body.append(appRoot);
    const disposeCutout = installGlassOverlayCutout(appRoot);
    const appReactRoot = createRoot(appRoot);
    const clips: string[] = [];
    const clipObserver = new MutationObserver(() => clips.push(appRoot.style.clipPath));
    clipObserver.observe(appRoot, { attributes: true, attributeFilter: ["style"] });

    let chatRenderCount = 0;
    function ChatSurfaceSpy() {
      chatRenderCount += 1;
      return <div data-testid="chat-surface">Thread messages</div>;
    }

    const waitFrames = async (count = 3) => {
      for (let index = 0; index < count; index += 1) {
        await new Promise((resolve) => window.requestAnimationFrame(resolve));
      }
    };

    try {
      flushSync(() => root.render(null));
      flushSync(() => {
        appReactRoot.render(
          <ToastProvider position="top-center">
            <AnchoredToastProvider>
              <ChatSurfaceSpy />
            </AnchoredToastProvider>
          </ToastProvider>,
        );
      });
      await waitFrames();
      expect(chatRenderCount).toBe(1);
      expect(appRoot.style.clipPath).toBe("");
      expect(clips.filter(Boolean)).toEqual([]);

      let toastId!: ReturnType<typeof toastManager.add>;
      flushSync(() => {
        toastId = toastManager.add({
          type: "warning",
          title: "Input needed",
          description: "Opus Neon Swarm QA Review Refactor: User input requested.",
          timeout: 0,
          data: {
            allowCrossThreadVisibility: true,
            compactContextual: true,
            threadId: ThreadId.makeUnsafe("other-thread"),
            dismissAfterVisibleMs: 8_000,
          },
          actionProps: {
            "aria-label": "Open Input needed",
            children: "Open",
            onClick: () => {},
          },
        });
      });
      await waitFrames();
      expect(document.querySelector('[data-slot="toast-title"]')?.textContent).toBe("Input needed");
      expect(chatRenderCount).toBe(1);
      expect(appRoot.style.clipPath).toBe("");
      expect(clips.filter(Boolean)).toEqual([]);

      flushSync(() => {
        toastManager.update(toastId, {
          description: "Updated input needed description.",
        });
      });
      await waitFrames();
      expect(chatRenderCount).toBe(1);
      expect(appRoot.style.clipPath).toBe("");
      expect(clips.filter(Boolean)).toEqual([]);

      flushSync(() => {
        toastManager.close(toastId);
      });
      await waitFrames();
      expect(chatRenderCount).toBe(1);
      expect(appRoot.style.clipPath).toBe("");
      expect(clips.filter(Boolean)).toEqual([]);

      const anchor = appRoot.querySelector<HTMLElement>('[data-testid="chat-surface"]')!;
      let anchoredId!: ReturnType<typeof anchoredToastManager.add>;
      flushSync(() => {
        anchoredId = anchoredToastManager.add({
          title: "Copied",
          timeout: 0,
          positionerProps: { anchor },
        });
      });
      await waitFrames();
      expect(chatRenderCount).toBe(1);
      expect(appRoot.style.clipPath).toBe("");
      expect(clips.filter(Boolean)).toEqual([]);

      flushSync(() => {
        anchoredToastManager.close(anchoredId);
      });
      await waitFrames();
      expect(chatRenderCount).toBe(1);
      expect(appRoot.style.clipPath).toBe("");
      expect(clips.filter(Boolean)).toEqual([]);
    } finally {
      clipObserver.disconnect();
      flushSync(() => appReactRoot.unmount());
      disposeCutout();
      appRoot.remove();
      if (previousMaterial === undefined) delete html.dataset.windowMaterial;
      else html.dataset.windowMaterial = previousMaterial;
      if (previousScope === undefined) delete html.dataset.windowTranslucency;
      else html.dataset.windowTranslucency = previousScope;
    }
  });
});
