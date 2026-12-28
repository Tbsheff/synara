import "../../../index.css";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type {
  LibraryEntry,
  LibrarySource,
  LibraryUploadConflict,
  ProjectAgentStreamEvent,
} from "@synara/contracts";
import { ProjectId, ThreadId } from "@synara/contracts";
import { page, userEvent } from "vitest/browser";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "vitest-browser-react";

const harness = vi.hoisted(() => ({
  rootEntries: [] as LibraryEntry[],
  dirEntries: {} as Record<string, LibraryEntry[]>,
  listCalls: [] as Array<string | undefined>,
  uploaded: [] as string[],
  pins: [] as string[],
  sources: [] as LibrarySource[],
  instructions: "",
  emit: (_event: ProjectAgentStreamEvent) => {},
  fetchImpl: undefined as
    | ((input: RequestInfo | URL, init?: RequestInit) => Promise<Response>)
    | undefined,
  api: {
    projectAgent: {
      getOverview: vi.fn(async () => ({ configured: true })),
      readDocument: vi.fn(),
      subscribe: vi.fn(async () => {}),
      unsubscribe: vi.fn(async () => {}),
      onEvent: vi.fn(),
      library: {
        context: vi.fn(),
        setPinned: vi.fn(),
        planUpload: vi.fn(),
        list: vi.fn(),
        mkdir: vi.fn(),
        rename: vi.fn(),
        delete: vi.fn(),
        history: vi.fn(async () => ({ root: "/library", commits: [] })),
        restore: vi.fn(),
        status: vi.fn(async () => ({
          root: "/library",
          remoteConfigured: false,
          lastPushAt: null,
          lastPushError: null,
        })),
      },
    },
    projects: {
      readFile: vi.fn(async () => ({
        relativePath: "note.md",
        contents: "# note\n",
        truncated: false,
        version: null,
        encoding: "utf8",
        lineEnding: "lf",
      })),
      onFileChange: vi.fn(() => () => undefined),
    },
    git: {
      readWorkingTreeDiff: vi.fn(async () => ({ patch: "", truncated: false })),
    },
  },
}));

vi.mock("~/nativeApi", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/nativeApi")>()),
  readNativeApi: () => harness.api,
  ensureNativeApi: () => harness.api,
}));

vi.mock("./GroupSettingsDialog", () => ({
  GroupSettingsDialog: (props: { open: boolean; initialSection?: string }) =>
    props.open ? <div role="dialog">Settings: {props.initialSection}</div> : null,
}));

import { toastManager } from "~/components/ui/toast";
import { useStore } from "~/store";
import { LibraryPanel } from "./LibraryPanel";

const projectId = ProjectId.makeUnsafe("group-1");

const fileEntry = (name: string, relativePath = name): LibraryEntry => ({
  name,
  relativePath,
  kind: "file",
  sizeBytes: 10,
  modifiedAt: "2026-01-01T00:00:00Z",
});

const dirEntry = (name: string): LibraryEntry => ({
  name,
  relativePath: name,
  kind: "directory",
  sizeBytes: 0,
  modifiedAt: "2026-01-01T00:00:00Z",
});

const libraryContext = () => ({
  root: "/library",
  entries: harness.rootEntries,
  pins: harness.rootEntries.filter((entry) => harness.pins.includes(entry.relativePath)),
  sources: harness.sources,
});

const showContext = () =>
  harness.api.projectAgent.library.context.mockImplementation(async () => libraryContext());

const planUpload = (conflicts: LibraryUploadConflict[] = [], oversized: string[] = []) =>
  harness.api.projectAgent.library.planUpload.mockImplementation(
    async (input: { files: Array<{ path: string }> }) => ({
      accepted: input.files.map((file) => file.path).filter((path) => !oversized.includes(path)),
      skipped: [],
      oversized,
      maxFileBytes: 25 * 1024 * 1024,
      conflicts,
    }),
  );

const acceptUploads = () => {
  harness.fetchImpl = async (input) => {
    const params = new URL(String(input)).searchParams;
    harness.uploaded.push(
      [params.get("relativePath"), params.get("name")].filter(Boolean).join("/"),
    );
    return new Response("{}", { status: 201 });
  };
};

function pickFiles(container: Element, kind: "files" | "folder", paths: readonly string[]) {
  const input = container.querySelector<HTMLInputElement>(
    kind === "folder" ? "input[webkitdirectory]" : "input[type=file]:not([webkitdirectory])",
  )!;
  const transfer = new DataTransfer();
  for (const path of paths) {
    const file = new File([path], path.split("/").at(-1)!);
    if (kind === "folder") Object.defineProperty(file, "webkitRelativePath", { value: path });
    transfer.items.add(file);
  }
  Object.defineProperty(input, "files", {
    configurable: true,
    value: paths.map((path, index) => {
      const file = transfer.files[index]!;
      if (kind === "folder") Object.defineProperty(file, "webkitRelativePath", { value: path });
      return file;
    }),
  });
  input.dispatchEvent(new Event("change", { bubbles: true }));
}

afterEach(() => {
  vi.unstubAllGlobals();
  useStore.setState(useStore.getInitialState(), true);
});

beforeEach(async () => {
  await page.viewport(560, 720);
  harness.pins = [];
  harness.sources = [];
  harness.instructions = "";
  harness.fetchImpl = undefined;
  const agent = harness.api.projectAgent;
  agent.library.context.mockReset().mockRejectedValue(new Error("Unknown method"));
  agent.library.planUpload.mockReset();
  agent.library.mkdir.mockClear();
  agent.library.rename.mockClear();
  agent.library.delete.mockClear();
  agent.library.setPinned
    .mockReset()
    .mockImplementation(async (input: { relativePath: string; pinned: boolean }) => {
      harness.pins = harness.pins.filter((pin) => pin !== input.relativePath);
      if (input.pinned) harness.pins.push(input.relativePath);
      return { pins: libraryContext().pins };
    });
  agent.readDocument.mockReset().mockImplementation(async () => ({
    document: { content: harness.instructions, revision: 1 },
    head: { conflictPending: false },
  }));
  agent.onEvent.mockReset().mockImplementation((listener: typeof harness.emit) => {
    harness.emit = listener;
    return () => {};
  });
  harness.rootEntries = [];
  harness.dirEntries = {};
  harness.listCalls = [];
  harness.uploaded = [];
  harness.api.projectAgent.library.list.mockImplementation(
    async (input: { relativePath?: string }) => {
      harness.listCalls.push(input.relativePath);
      return {
        root: "/library",
        entries: input.relativePath
          ? (harness.dirEntries[input.relativePath] ?? [])
          : harness.rootEntries,
      };
    },
  );
  harness.api.projectAgent.library.mkdir.mockResolvedValue({ commitSha: "a" });
  harness.api.projectAgent.library.rename.mockResolvedValue({ commitSha: "b" });
  harness.api.projectAgent.library.delete.mockResolvedValue({ commitSha: "c" });
  harness.api.projectAgent.library.restore.mockResolvedValue({ commitSha: "d" });
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => {
    if (harness.fetchImpl) return harness.fetchImpl(input, init);
    return Promise.reject(new Error("unexpected fetch"));
  });
});

function renderPanel() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <div style={{ position: "relative", width: 480, height: 640 }}>
        <LibraryPanel open variant="docked" projectId={projectId} onClose={() => {}} />
      </div>
    </QueryClientProvider>,
  );
}

describe("LibraryPanel", () => {
  it("finds a file before opening its folder and appends the next search page", async () => {
    harness.rootEntries = [dirEntry("Reports")];
    const { container } = await renderPanel();
    await expect.element(page.getByText("Reports", { exact: true })).toBeVisible();
    harness.api.projectAgent.library.list.mockImplementation(
      async (input: { query?: string; cursor?: number }) => ({
        root: "/library",
        entries: input.query
          ? [
              fileEntry(
                input.cursor ? "Guide.txt" : "Guide.md",
                input.cursor ? "Reports/Guide.txt" : "Reports/Guide.md",
              ),
            ]
          : harness.rootEntries,
        nextCursor: input.cursor ? null : 1,
        truncated: false,
      }),
    );
    await page.getByRole("button", { name: "Search Context", exact: true }).click();
    const search = container.querySelector("input:not([type=file])")!;
    await page.elementLocator(search).fill("Guide");
    await expect.element(page.getByText("Guide.md", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Load more results" }).click();
    await expect.element(page.getByText("Guide.txt", { exact: true })).toBeVisible();
    expect(harness.listCalls).not.toContain("Reports");
    expect(harness.api.projectAgent.library.list).toHaveBeenCalledWith({
      projectId,
      query: "Guide",
      cursor: 1,
    });
  });

  it("keeps the search results and loaded pages when the library refreshes", async () => {
    harness.rootEntries = [dirEntry("Reports")];
    const { container } = await renderPanel();
    await expect.element(page.getByText("Reports", { exact: true })).toBeVisible();
    let name = "Guide";
    harness.api.projectAgent.library.list.mockImplementation(
      async (input: { query?: string; cursor?: number }) => {
        const file = `${name}.${input.cursor ? "txt" : "md"}`;
        return {
          root: "/library",
          entries: input.query ? [fileEntry(file, `Reports/${file}`)] : [...harness.rootEntries],
          nextCursor: input.cursor ? null : 1,
          truncated: false,
        };
      },
    );
    await page.getByRole("button", { name: "Search Context", exact: true }).click();
    const search = container.querySelector("input:not([type=file])")!;
    await page.elementLocator(search).fill("Guide");
    await page.getByRole("button", { name: "Load more results" }).click();
    await expect.element(page.getByText("Guide.txt", { exact: true })).toBeVisible();

    name = "Guide v2";
    window.dispatchEvent(new Event("focus"));
    await expect.element(page.getByText("Guide v2.md", { exact: true })).toBeVisible();
    await expect.element(page.getByText("Guide v2.txt", { exact: true })).toBeVisible();
    expect(page.getByText("Guide.txt", { exact: true }).query()).toBeNull();
  });

  it("lists entries and toggles between list and grid views", async () => {
    harness.rootEntries = [dirEntry("Artifacts"), fileEntry("note.md")];
    const { container } = await renderPanel();

    await expect.element(page.getByText("Artifacts", { exact: true })).toBeVisible();
    await expect.element(page.getByText("note.md", { exact: true })).toBeVisible();
    expect(container.querySelector('[data-library-view="list"]')).not.toBeNull();

    for (const [name, view] of [
      ["Grid", "grid"],
      ["List", "list"],
    ] as const) {
      await page.getByRole("button", { name: "View options" }).click();
      await page.getByRole("menuitemradio", { name }).click();
      await userEvent.keyboard("{Escape}");
      await expect
        .poll(() => container.querySelector(`[data-library-view="${view}"]`))
        .not.toBeNull();
    }
  });

  it("refreshes in place on focus without leaving the open folder", async () => {
    harness.rootEntries = [dirEntry("Artifacts")];
    harness.dirEntries = {
      Artifacts: [
        {
          name: "deep",
          relativePath: "Artifacts/deep",
          kind: "directory",
          sizeBytes: 0,
          modifiedAt: "2026-01-01T00:00:00Z",
        },
      ],
      "Artifacts/deep": [fileEntry("inner.md", "Artifacts/deep/inner.md")],
    };
    await renderPanel();

    await page.getByRole("button", { name: /^Artifacts/ }).click();
    await expect.element(page.getByRole("button", { name: /^deep/ })).toBeVisible();
    await page.getByRole("button", { name: /^deep/ }).click();
    await expect.element(page.getByText("inner.md", { exact: true })).toBeVisible();

    const callsBeforeFocus = harness.listCalls.length;
    window.dispatchEvent(new Event("focus"));
    await vi.waitFor(() =>
      expect(harness.listCalls.length).toBeGreaterThanOrEqual(callsBeforeFocus + 3),
    );

    const refreshCalls = harness.listCalls.slice(callsBeforeFocus);
    expect(refreshCalls).toContain(undefined);
    expect(refreshCalls).toContain("Artifacts");
    expect(refreshCalls).toContain("Artifacts/deep");
    await expect.element(page.getByText("inner.md", { exact: true })).toBeVisible();
  });

  it("coalesces a focus burst into at most one follow-up refresh", async () => {
    harness.rootEntries = [dirEntry("Artifacts")];
    harness.dirEntries = { Artifacts: [] };
    await renderPanel();
    await expect.element(page.getByText("Artifacts", { exact: true })).toBeVisible();

    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const immediateList = harness.api.projectAgent.library.list.getMockImplementation()!;
    harness.api.projectAgent.library.list.mockImplementation(
      async (input: { relativePath?: string }) => {
        await gate;
        return immediateList(input);
      },
    );

    const callsBeforeFocus = harness.listCalls.length;
    window.dispatchEvent(new Event("focus"));
    window.dispatchEvent(new Event("focus"));
    window.dispatchEvent(new Event("focus"));
    release();

    await vi.waitFor(() => expect(harness.listCalls.length).toBe(callsBeforeFocus + 4));
  });

  it("previews a file in a dialog and returns to the list when it closes", async () => {
    harness.rootEntries = [fileEntry("note.md")];
    await renderPanel();

    await page.getByRole("button", { name: /^note\.md/ }).click();
    const dialog = page.getByRole("dialog");
    await expect.element(dialog).toHaveTextContent("note.md");

    await dialog.getByRole("button", { name: "Close", exact: true }).click();
    await expect.poll(() => page.getByRole("dialog").query()).toBeNull();
    await expect.element(page.getByRole("button", { name: /^note\.md/ })).toBeVisible();
  });

  it("opens a folder in place, keeps it after a reload of the listings and goes back", async () => {
    harness.rootEntries = [dirEntry("Reports")];
    harness.dirEntries = { Reports: [fileEntry("inner.md", "Reports/inner.md")] };
    await renderPanel();

    await page.getByRole("button", { name: /^Reports/ }).click();
    await expect.element(page.getByRole("button", { name: /^inner\.md/ })).toBeVisible();
    await page.getByRole("button", { name: "All files" }).click();
    await expect.element(page.getByRole("button", { name: /^Reports/ })).toBeVisible();
    expect(page.getByRole("button", { name: /^inner\.md/ }).query()).toBeNull();
  });

  it("creates a folder inside the open folder", async () => {
    harness.rootEntries = [dirEntry("Reports")];
    harness.dirEntries = { Reports: [] };
    const { container } = await renderPanel();
    await page.getByRole("button", { name: /^Reports/ }).click();
    await expect.element(page.getByText("This folder is empty.")).toBeVisible();
    await page.getByRole("button", { name: "New", exact: true }).click();
    await page.getByRole("menuitem", { name: "New folder" }).click();
    const input = page.getByRole("textbox", { name: "New folder name" });
    await expect.element(input).toBeVisible();
    await input.fill("Drafts");
    await userEvent.keyboard("{Enter}");
    await expect
      .poll(() => harness.api.projectAgent.library.mkdir.mock.calls)
      .toEqual([[{ projectId, relativePath: "Reports/Drafts" }]]);
    expect(container.querySelector('input[aria-label="New folder name"]')).toBeNull();
  });

  it("renames and deletes a file from its row menu", async () => {
    harness.rootEntries = [fileEntry("note.md")];
    await renderPanel();

    await page.getByRole("button", { name: "Actions for note.md" }).click();
    await page.getByRole("menuitem", { name: "Rename" }).click();
    const input = page.getByRole("textbox", { name: "Rename note.md" });
    await expect.element(input).toBeVisible();
    await input.fill("renamed.md");
    await userEvent.keyboard("{Enter}");
    await expect
      .poll(() => harness.api.projectAgent.library.rename.mock.calls)
      .toEqual([[{ projectId, from: "note.md", to: "renamed.md" }]]);

    await page.getByRole("button", { name: /^note\.md/ }).click({ button: "right" });
    await page.getByRole("menuitem", { name: "Delete" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
    await expect
      .poll(() => harness.api.projectAgent.library.delete.mock.calls)
      .toEqual([[{ projectId, relativePath: "note.md" }]]);
  });

  it("grows taller and wider on expand and restores on collapse", async () => {
    harness.rootEntries = Array.from({ length: 40 }, (_, index) => fileEntry(`note-${index}.md`));
    const { container } = await renderPanel();

    const surface = () =>
      container.querySelector<HTMLElement>("[data-environment-panel-variant] > div")!;
    await expect.element(page.getByRole("button", { name: /^note-0\.md/ })).toBeVisible();

    const collapsed = surface().getBoundingClientRect();
    await page.getByRole("button", { name: "Expand library" }).click();
    await vi.waitFor(() => {
      const rect = surface().getBoundingClientRect();
      expect(rect.height).toBeGreaterThan(collapsed.height);
      expect(rect.width).toBeGreaterThan(collapsed.width);
    });
    const expanded = surface().getBoundingClientRect();

    await page.getByRole("button", { name: "Collapse library" }).click();
    await vi.waitFor(() => {
      const rect = surface().getBoundingClientRect();
      expect(rect.height).toBeLessThan(expanded.height);
      expect(rect.width).toBeLessThan(expanded.width);
    });
  });

  it("adds a folder with its structure and leaves hidden files behind", async () => {
    showContext();
    planUpload();
    acceptUploads();
    const { container } = await renderPanel();
    await page.getByRole("button", { name: "New", exact: true }).click();
    await expect.element(page.getByRole("menuitem", { name: "Upload folder" })).toBeVisible();
    await userEvent.keyboard("{Escape}");
    harness.rootEntries = [dirEntry("docs")];
    pickFiles(container, "folder", [
      "docs/readme.md",
      "docs/guides/start.md",
      "docs/.env",
      "docs/node_modules/pkg/index.js",
    ]);

    await expect.element(page.getByRole("button", { name: /^docs/ })).toBeVisible();
    expect(harness.uploaded).toEqual(["docs/readme.md", "docs/guides/start.md"]);
    expect(harness.api.projectAgent.library.planUpload).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["Replace", ["docs/a.md", "plan.md"]],
    ["Keep both", ["docs (2)/a.md", "plan.md"]],
    ["Cancel", []],
  ])("asks before a taken name is used: %s", async (choice, uploaded) => {
    showContext();
    acceptUploads();
    planUpload([{ name: "docs", kind: "directory", keepBothName: "docs (2)", replaceable: true }]);
    const { container } = await renderPanel();
    await expect.element(page.getByText("Drag a file here to pin it")).toBeVisible();
    pickFiles(container, "folder", ["docs/a.md", "plan.md"]);
    const dialog = page.getByRole("alertdialog");
    await expect.element(dialog.getByText("Keep both saves as docs (2)")).toBeVisible();
    expect(harness.uploaded).toEqual([]);
    await dialog.getByRole("button", { name: choice }).click();
    await expect.poll(() => harness.uploaded).toEqual(uploaded);
    await expect.element(page.getByRole("button", { name: "New", exact: true })).toBeEnabled();
  });

  it("names a file that is too large and still adds the rest", async () => {
    showContext();
    acceptUploads();
    planUpload([], ["movie.mp4"]);
    const { container } = await renderPanel();
    await expect.element(page.getByText("Drag a file here to pin it")).toBeVisible();
    pickFiles(container, "files", ["movie.mp4", "note.md"]);
    await expect
      .element(page.getByRole("alert"))
      .toHaveTextContent("movie.mp4 is over the 25.0 MB file limit, so it was not added.");
    await expect.poll(() => harness.uploaded).toEqual(["note.md"]);
  });

  it("shows progress and says how far a stopped or failed upload got", async () => {
    showContext();
    planUpload();
    const replies: Array<(response: Response) => void> = [];
    harness.fetchImpl = (_input, init) =>
      new Promise((resolve, reject) => {
        replies.push(resolve);
        init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
      });
    const { container } = await renderPanel();
    await expect.element(page.getByText("Drag a file here to pin it")).toBeVisible();
    pickFiles(container, "files", ["a.md", "b.md", "c.md"]);
    await expect.poll(() => replies.length).toBe(1);
    replies[0]!(new Response("{}", { status: 201 }));
    await expect
      .element(page.getByRole("progressbar", { name: "Adding 1 of 3 files" }))
      .toHaveAttribute("aria-valuenow", "33");
    await page.getByRole("button", { name: "Stop" }).click();
    await expect
      .element(page.getByRole("alert"))
      .toHaveTextContent("Stopped after adding 1 of 3 files.");

    pickFiles(container, "files", ["a.md", "b.md"]);
    await expect.poll(() => replies.length).toBe(3);
    replies[2]!(new Response(JSON.stringify({ error: "Disk is full." }), { status: 500 }));
    await expect
      .element(page.getByRole("alert"))
      .toHaveTextContent("Added 0 of 2 files, then stopped: Disk is full.");
  });

  it("reports an upload that fails after the panel is gone", async () => {
    showContext();
    planUpload();
    const toast = vi.spyOn(toastManager, "add");
    let reply!: (response: Response) => void;
    harness.fetchImpl = () => new Promise((resolve) => (reply = resolve));
    const { container, unmount } = await renderPanel();
    await expect.element(page.getByText("Drag a file here to pin it")).toBeVisible();
    pickFiles(container, "files", ["a.md"]);
    await expect.element(page.getByRole("progressbar")).toBeVisible();
    await unmount();
    reply(new Response(JSON.stringify({ error: "Disk is full." }), { status: 500 }));
    await expect
      .poll(() => toast.mock.calls.at(-1)?.[0])
      .toMatchObject({
        type: "error",
        title: "Disk is full.",
      });
    toast.mockRestore();
  });

  it("pins a dragged file, keeps it after a reload and unpins it from its menu", async () => {
    showContext();
    harness.rootEntries = [fileEntry("plan.md"), fileEntry("notes.md")];
    const first = await renderPanel();
    const pinned = page.getByRole("region", { name: "Pinned" });
    await userEvent.dragAndDrop(
      page.getByRole("button", { name: /^plan\.md/ }),
      page.getByTestId("library-pin-drop"),
    );
    await expect.element(pinned.getByRole("button", { name: /^plan\.md/ })).toBeVisible();
    await first.unmount();

    await renderPanel();
    await expect.element(pinned.getByRole("button", { name: /^plan\.md/ })).toBeVisible();
    await pinned.getByRole("button", { name: "Actions for plan.md" }).click();
    await page.getByRole("menuitem", { name: "Unpin" }).click();
    await expect.element(pinned.getByText("Drag a file here to pin it")).toBeVisible();
    expect(harness.api.projectAgent.library.setPinned).toHaveBeenLastCalledWith({
      projectId,
      relativePath: "plan.md",
      pinned: false,
    });
  });

  it("previews the instructions, follows a saved edit and opens the editor", async () => {
    showContext();
    harness.instructions = "# Instructions\n\nLead with the result.";
    useStore.setState({
      projects: [
        { id: projectId, name: "Demo", cwd: "/demo", defaultModelSelection: null },
      ] as never,
    });
    await renderPanel();
    const preview = page.getByTestId("library-instructions-preview");
    await expect.element(preview).toHaveTextContent(/^Lead with the result\.$/);
    await page.getByRole("button", { name: "Edit instructions" }).click();
    await expect.element(page.getByRole("dialog")).toHaveTextContent("Settings: general");

    harness.instructions = "Ask before you publish.";
    harness.emit({
      type: "document-head-updated",
      head: { projectId, logicalPath: "instructions.md" },
    } as ProjectAgentStreamEvent);
    await expect.element(preview).toHaveTextContent("Ask before you publish.");
  });

  it("lists user files and thread files together with where they came from", async () => {
    showContext();
    const threadId = ThreadId.makeUnsafe("3f1c2f0a-1111-4111-8111-000000000001");
    const report = `Artifacts/${threadId}/report.md`;
    harness.rootEntries = [fileEntry("plan.md"), fileEntry("report.md", report)];
    harness.sources = [
      { relativePath: "plan.md", addedBy: "user", threadId: null, threadTitle: null },
      { relativePath: report, addedBy: "thread", threadId, threadTitle: "Summarize survey" },
    ];
    await renderPanel();
    await expect
      .element(page.getByRole("button", { name: /^plan\.md.*Added by you/ }))
      .toBeVisible();
    await expect
      .element(page.getByRole("button", { name: /^report\.md.*Summarize survey/ }))
      .toBeVisible();
    expect(page.getByText("Artifacts", { exact: true }).query()).toBeNull();
  });

  it("clears a no-match search and exits history on Escape without browse controls", async () => {
    harness.rootEntries = [fileEntry("plan.md")];
    const { container } = await renderPanel();
    await expect.element(page.getByRole("button", { name: /^plan\.md/ })).toBeVisible();

    await page.getByRole("button", { name: "Search Context", exact: true }).click();
    const search = container.querySelector("input:not([type=file])")!;
    await page.elementLocator(search).fill("missing-item");
    await expect.element(page.getByText("Nothing matches.")).toBeVisible();
    await page.getByRole("button", { name: "Clear" }).click();
    await expect.element(page.getByRole("button", { name: /^plan\.md/ })).toBeVisible();

    await page.getByRole("button", { name: "View options" }).click();
    await page.getByRole("menuitem", { name: "Library history" }).click();
    await expect
      .element(page.getByRole("button", { name: "Back to library from history" }))
      .toBeVisible();
    expect(page.getByRole("button", { name: "Search Context", exact: true }).query()).toBeNull();

    await userEvent.keyboard("{Escape}");
    await expect.element(page.getByRole("button", { name: /^plan\.md/ })).toBeVisible();
  });

  it("handles one Escape at a time when a menu is open or an outer listener watches Escape", async () => {
    harness.rootEntries = [fileEntry("plan.md")];
    const outerEscape = vi.fn();
    const onOuterKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) outerEscape();
    };
    window.addEventListener("keydown", onOuterKeyDown);
    try {
      await renderPanel();
      await page.getByRole("button", { name: "View options" }).click();
      await page.getByRole("menuitem", { name: "Library history" }).click();
      await expect
        .element(page.getByRole("button", { name: "Back to library from history" }))
        .toBeVisible();

      await userEvent.keyboard("{Escape}");
      await expect.element(page.getByRole("button", { name: /^plan\.md/ })).toBeVisible();
      expect(outerEscape).not.toHaveBeenCalled();

      await userEvent.keyboard("{Escape}");
      expect(outerEscape).toHaveBeenCalledTimes(1);
    } finally {
      window.removeEventListener("keydown", onOuterKeyDown);
    }
  });
});
