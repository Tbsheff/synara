import "../index.css";

import {
  ThreadId,
  type BrowserSetPanelBoundsInput,
  type ThreadBrowserState,
} from "@synara/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { useBrowserStateStore } from "../browserStateStore";
import { BrowserPanel } from "./BrowserPanel";

const api = vi.hoisted(() => ({
  browser: {
    open: vi.fn<() => Promise<ThreadBrowserState>>(),
    hide: vi.fn(async () => {}),
    setPanelBounds: vi.fn<(input: BrowserSetPanelBoundsInput) => Promise<void>>(async () => {}),
    onState: vi.fn(() => () => {}),
    onCopyLink: vi.fn(() => () => {}),
    detachWebview: vi.fn(async () => {}),
    attachWebview: vi.fn(async () => {}),
    navigate: vi.fn<() => Promise<ThreadBrowserState>>(),
    capturePreview: vi.fn<() => Promise<string | null>>(),
  },
}));

vi.mock("../nativeApi", () => ({ readNativeApi: () => api, ensureNativeApi: () => api }));

const threadId = ThreadId.makeUnsafe("address-sync-fixture");

function makeState(
  activeTabId: string,
  tabs: ReadonlyArray<{ id: string; url: string; title: string }>,
  version: number,
): ThreadBrowserState {
  return {
    threadId,
    version,
    open: true,
    activeTabId,
    lastError: null,
    tabs: tabs.map((tab) => ({
      id: tab.id,
      url: tab.url,
      title: tab.title,
      lastCommittedUrl: tab.url,
      runtimeSurface: "native",
      status: "live",
      isLoading: false,
      canGoBack: false,
      canGoForward: false,
      faviconUrl: null,
      lastError: null,
    })),
  };
}

let queryClient: QueryClient;

beforeEach(() => {
  vi.clearAllMocks();
  const initial = makeState(
    "tab-a",
    [
      { id: "tab-a", url: "https://example.org/old", title: "Tab A" },
      { id: "tab-b", url: "https://example.org/b", title: "Tab B" },
    ],
    1,
  );
  api.browser.open.mockResolvedValue(initial);
  api.browser.navigate.mockResolvedValue(initial);
  api.browser.capturePreview.mockResolvedValue(null);
  useBrowserStateStore.setState({
    threadStatesByThreadId: { [threadId]: initial },
    recentHistoryByThreadId: {},
  });
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});

afterEach(() => {
  queryClient.clear();
  useBrowserStateStore.setState({ threadStatesByThreadId: {}, recentHistoryByThreadId: {} });
  document.body.innerHTML = "";
});

describe("BrowserPanel address bar synchronization", () => {
  it("shows a redirected URL when switching back to an untouched tab", async () => {
    const view = await render(
      <QueryClientProvider client={queryClient}>
        <div style={{ width: 640, height: 480 }}>
          <BrowserPanel mode="sidebar" threadId={threadId} onClosePanel={() => {}} />
        </div>
      </QueryClientProvider>,
    );

    const addressInput = page.getByPlaceholder("Search or enter a URL");
    await expect.element(addressInput).toHaveValue("https://example.org/old");

    useBrowserStateStore.getState().upsertThreadState(
      makeState(
        "tab-b",
        [
          { id: "tab-a", url: "https://example.org/old", title: "Tab A" },
          { id: "tab-b", url: "https://example.org/b", title: "Tab B" },
        ],
        2,
      ),
    );
    await expect.element(addressInput).toHaveValue("https://example.org/b");

    useBrowserStateStore.getState().upsertThreadState(
      makeState(
        "tab-a",
        [
          { id: "tab-a", url: "https://example.org/new", title: "Tab A" },
          { id: "tab-b", url: "https://example.org/b", title: "Tab B" },
        ],
        3,
      ),
    );
    await expect.element(addressInput).toHaveValue("https://example.org/new");

    await view.unmount();
  });

  it("syncs an untouched address input to the latest URL on blur after navigation finishes while focused", async () => {
    const view = await render(
      <QueryClientProvider client={queryClient}>
        <div style={{ width: 640, height: 480 }}>
          <button type="button">Outside focus target</button>
          <BrowserPanel mode="sidebar" threadId={threadId} onClosePanel={() => {}} />
        </div>
      </QueryClientProvider>,
    );

    const addressInput = page.getByPlaceholder("Search or enter a URL");
    await expect.element(addressInput).toHaveValue("https://example.org/old");

    await userEvent.click(addressInput);
    useBrowserStateStore.getState().upsertThreadState(
      makeState(
        "tab-a",
        [
          { id: "tab-a", url: "https://example.org/new", title: "Tab A" },
          { id: "tab-b", url: "https://example.org/b", title: "Tab B" },
        ],
        2,
      ),
    );
    await expect.element(addressInput).toHaveValue("https://example.org/old");

    await page.getByRole("button", { name: "Outside focus target" }).click();
    await expect.element(addressInput).toHaveValue("https://example.org/new");

    await view.unmount();
  });
});
