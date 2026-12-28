import "../index.css";

import { ProjectId, ThreadId } from "@synara/contracts";
import { beforeEach, expect, it, vi } from "vitest";
import { render } from "vitest-browser-react";
import { page, userEvent } from "vitest/browser";

const harness = vi.hoisted(() => ({
  configure: vi.fn(),
  linkProject: vi.fn(),
  moveThread: vi.fn(),
  dispatchCommand: vi.fn(),
  getShellSnapshot: vi.fn(),
}));

const api = {
  projectAgent: {
    configure: harness.configure,
    linkProject: harness.linkProject,
    listSummaries: async () => ({ summaries: [] }),
    onEvent: () => () => {},
  },
  hubMove: { moveThread: harness.moveThread },
  orchestration: {
    dispatchCommand: harness.dispatchCommand,
    getShellSnapshot: harness.getShellSnapshot,
  },
};

let currentApi: unknown = api;

vi.mock("../nativeApi", () => ({
  readNativeApi: () => currentApi,
  ensureNativeApi: () => api,
  readNativeApiServerCapability: () => false,
  onNativeApiServerCapabilitiesChange: () => () => {},
}));

import type { MovableChat } from "../lib/chatHubMove";
import { useStore } from "../store";
import type { Project, SidebarThreadSummary } from "../types";
import { useWorkspacePathsStore } from "../workspacePathsStore";
import { useProjectAgentSummariesStore } from "./chat/project/useProjectAgentSummaries";
import { NewHubDialog } from "./NewHubDialog";

const REPOSITORY_ID = ProjectId.makeUnsafe("web-shop");
const COORDINATOR_ID = ThreadId.makeUnsafe("coordinator");

const overview = (projectId: string, linkedProjectIds: string[]) => ({
  projectId,
  config: { projectId, coordinatorThreadId: COORDINATOR_ID, coordinatorName: "Atlas", revision: 1 },
  linkedProjectIds,
  coordinatorStatus: "idle",
});

let uploads: { name: string | null; folder: string | null; body: string }[];
let failingUploads: Set<string>;

beforeEach(() => {
  uploads = [];
  failingUploads = new Set();
  currentApi = api;
  useStore.setState(useStore.getInitialState(), true);
  useProjectAgentSummariesStore.setState(useProjectAgentSummariesStore.getInitialState(), true);
  useWorkspacePathsStore.setState({ groupsWorkspaceRoot: "/Users/tester/Groups" });
  useStore.setState({
    projects: [
      { id: REPOSITORY_ID, kind: "project", name: "web-shop", cwd: "/repos/web-shop", scripts: [] },
    ] as unknown as Project[],
    syncServerShellSnapshot: () => {},
  });
  harness.configure.mockReset();
  harness.linkProject.mockReset();
  harness.moveThread.mockReset();
  harness.dispatchCommand.mockReset();
  harness.getShellSnapshot.mockReset();
  harness.configure.mockImplementation(async ({ projectId }) => overview(projectId, []));
  harness.linkProject.mockImplementation(async ({ projectId, linkedProjectId }) =>
    overview(projectId, [linkedProjectId]),
  );
  harness.dispatchCommand.mockResolvedValue({ sequence: 1 });
  harness.getShellSnapshot.mockImplementation(async () => ({
    projects: [{ id: harness.dispatchCommand.mock.calls[0]![0].projectId, kind: "group" }],
    threads: [],
  }));
  vi.spyOn(window, "fetch").mockImplementation(async (input, init) => {
    const url = new URL(String(input), window.location.href);
    const name = url.searchParams.get("name")!;
    uploads.push({
      name,
      folder: url.searchParams.get("relativePath"),
      body: await (init!.body as File).text(),
    });
    return failingUploads.has(name)
      ? Response.json({ error: "The disk is full." }, { status: 507 })
      : Response.json({});
  });
  return () => {
    vi.restoreAllMocks();
    useStore.setState(useStore.getInitialState(), true);
    useWorkspacePathsStore.setState(useWorkspacePathsStore.getInitialState(), true);
  };
});

function chooseFiles(label: "Upload files" | "Upload folder", files: readonly File[]) {
  const input = document.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
  const transfer = new DataTransfer();
  for (const file of files) transfer.items.add(file);
  input.files = transfer.files;
  input.dispatchEvent(new Event("change", { bubbles: true }));
}

function folderFile(path: string, text: string) {
  const file = new File([text], path.slice(path.lastIndexOf("/") + 1));
  Object.defineProperty(file, "webkitRelativePath", { value: path });
  return file;
}

async function openFilledDialog(sourceChat?: MovableChat) {
  const onCreated = vi.fn();
  const onOpenChange = vi.fn();
  await render(
    <NewHubDialog
      open
      modelSelection={{ provider: "codex", model: "gpt-5-codex" }}
      sourceChat={sourceChat}
      onOpenChange={onOpenChange}
      onCreated={onCreated}
    />,
  );
  await page.getByRole("textbox", { name: "Name", exact: true }).fill("Atlas");
  await page.getByRole("button", { name: "Add context" }).click();
  await page.getByRole("menuitem", { name: "Add repository" }).click();
  await page.getByRole("button", { name: "web-shop", exact: true }).click();
  await expect.element(page.getByRole("button", { name: "Remove web-shop" })).toBeVisible();
  return { onCreated, onOpenChange };
}

it("creates a hub with a repository, files and a folder", async () => {
  const { onCreated, onOpenChange } = await openFilledDialog();
  await page.getByRole("textbox", { name: /What do you want to work on/ }).fill("Ship it");
  chooseFiles("Upload files", [new File(["goals"], "goals.txt")]);
  const input = document.querySelector<HTMLInputElement>('input[aria-label="Upload folder"]')!;
  Object.defineProperty(input, "files", {
    configurable: true,
    value: [
      folderFile("brief/docs/brand.md", "blue"),
      folderFile("brief/.env", "secret"),
      folderFile("brief/node_modules/x/index.js", "x"),
    ],
  });
  input.dispatchEvent(new Event("change", { bubbles: true }));
  await expect.element(page.getByText("brief/docs/brand.md")).toBeVisible();

  await page.getByRole("button", { name: "Create hub" }).click();

  await vi.waitFor(() =>
    expect(onCreated).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ coordinatorThreadId: COORDINATOR_ID }),
    ),
  );
  expect(onOpenChange).toHaveBeenCalledWith(false);
  expect(harness.configure).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ goal: "Ship it" }),
  );
  expect(harness.linkProject).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ linkedProjectId: REPOSITORY_ID }),
  );
  expect(uploads).toEqual([
    { name: "goals.txt", folder: null, body: "goals" },
    { name: "brand.md", folder: "brief/docs", body: "blue" },
  ]);
});

it("refuses more files than the Library takes at a time and keeps the earlier choice", async () => {
  await openFilledDialog();
  const input = document.querySelector<HTMLInputElement>('input[aria-label="Upload folder"]')!;
  Object.defineProperty(input, "files", {
    configurable: true,
    value: Array.from({ length: 1_001 }, (_, index) => folderFile(`big/${index}.txt`, "")),
  });
  input.dispatchEvent(new Event("change", { bubbles: true }));
  await expect
    .element(page.getByRole("alert"))
    .toHaveTextContent("You picked 1,001 files. Add up to 1,000 at a time.");
  expect(page.getByText("big/0.txt").elements()).toHaveLength(0);

  chooseFiles("Upload files", [new File(["goals"], "goals.txt")]);
  await expect.element(page.getByText("goals.txt")).toBeVisible();
  await expect.element(page.getByRole("button", { name: "Remove web-shop" })).toBeVisible();
  await expect.element(page.getByRole("alert")).not.toBeInTheDocument();
});

it.each([
  [
    "names one file over the file limit and adds the rest",
    [26],
    "0.bin is over the 25.0 MB file limit, so it was not added.",
    true,
  ],
  [
    "refuses files that are over the total limit together",
    Array.from({ length: 83 }, () => 25),
    "You can add up to 2.0 GB at a time.",
    false,
  ],
] as const)("%s", async (_name, megabytes, message, addsSmallFile) => {
  await openFilledDialog();
  const input = document.querySelector<HTMLInputElement>('input[aria-label="Upload files"]')!;
  const large = megabytes.map((size, index) =>
    Object.defineProperty(new File([], `${index}.bin`), "size", { value: size * 1024 * 1024 }),
  );
  Object.defineProperty(input, "files", {
    configurable: true,
    value: [...large, new File(["goals"], "goals.txt")],
  });
  input.dispatchEvent(new Event("change", { bubbles: true }));
  await expect.element(page.getByRole("alert")).toHaveTextContent(message);
  expect(page.getByText("goals.txt").elements()).toHaveLength(addsSmallFile ? 1 : 0);
  expect(page.getByText("0.bin", { exact: true }).elements()).toHaveLength(0);
});

it("keeps the hub when an upload fails and retries only that file", async () => {
  failingUploads.add("goals.txt");
  const { onCreated, onOpenChange } = await openFilledDialog();
  chooseFiles("Upload files", [new File(["goals"], "goals.txt"), new File(["plan"], "plan.txt")]);
  await page.getByRole("button", { name: "Create hub" }).click();

  await expect.element(page.getByText("The disk is full.")).toBeVisible();
  await expect.element(page.getByRole("alert")).toHaveTextContent("1 item was not added.");
  await expect.element(page.getByRole("button", { name: "Open hub" })).toBeEnabled();
  expect(onCreated).not.toHaveBeenCalled();
  expect(onOpenChange).not.toHaveBeenCalled();

  failingUploads.clear();
  await page.getByRole("button", { name: "Retry" }).click();

  await vi.waitFor(() => expect(onCreated).toHaveBeenCalledOnce());
  expect(uploads.map(({ name }) => name)).toEqual(["goals.txt", "plan.txt", "goals.txt"]);
  expect(harness.dispatchCommand).toHaveBeenCalledOnce();
  expect(harness.configure).toHaveBeenCalledOnce();
  expect(harness.linkProject).toHaveBeenCalledOnce();
});

it("uploads a different file that replaces an added one, and a hidden file picked by name", async () => {
  failingUploads.add("plan.txt");
  const { onCreated } = await openFilledDialog();
  chooseFiles("Upload files", [
    new File(["old"], "goals.txt"),
    new File(["plan"], "plan.txt"),
    new File(["rules"], ".editorconfig"),
  ]);
  await page.getByRole("button", { name: "Create hub" }).click();
  await expect.element(page.getByText("The disk is full.")).toBeVisible();

  failingUploads.clear();
  chooseFiles("Upload files", [new File(["new"], "goals.txt")]);
  await page.getByRole("button", { name: "Retry" }).click();

  await vi.waitFor(() => expect(onCreated).toHaveBeenCalledOnce());
  expect(uploads.map(({ name, body }) => [name, body])).toEqual([
    ["goals.txt", "old"],
    ["plan.txt", "plan"],
    [".editorconfig", "rules"],
    ["goals.txt", "new"],
    ["plan.txt", "plan"],
  ]);
});

it("still hands the chat over when the dialog is closed after a failed upload", async () => {
  failingUploads.add("goals.txt");
  const { onCreated } = await openFilledDialog({
    id: ThreadId.makeUnsafe("chat"),
    title: "Fix the cart",
    repository: null,
  });
  chooseFiles("Upload files", [new File(["goals"], "goals.txt")]);
  await page.getByRole("button", { name: "Create hub" }).click();
  await expect.element(page.getByText("The disk is full.")).toBeVisible();
  await userEvent.keyboard("{Escape}");
  expect(onCreated).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ coordinatorThreadId: COORDINATOR_ID }),
  );
});

it("stops when the user switches computers while the hub is set up", async () => {
  const { onCreated } = await openFilledDialog();
  const otherLink = vi.fn();
  chooseFiles("Upload files", [new File(["goals"], "goals.txt")]);
  harness.configure.mockImplementationOnce(async ({ projectId }) => {
    currentApi = { ...api, projectAgent: { ...api.projectAgent, linkProject: otherLink } };
    return overview(projectId, []);
  });
  await page.getByRole("button", { name: "Create hub" }).click();

  await expect.element(page.getByRole("alert")).toHaveTextContent("You switched to another");
  expect(otherLink).not.toHaveBeenCalled();
  expect(uploads).toEqual([]);
  expect(useProjectAgentSummariesStore.getState().summariesByProjectId.size).toBe(0);

  currentApi = api;
  await page.getByRole("button", { name: "Create hub" }).click();
  await vi.waitFor(() => expect(onCreated).toHaveBeenCalledOnce());
  expect(harness.dispatchCommand).toHaveBeenCalledOnce();
  expect(uploads).toHaveLength(1);
});

it("submits from a textarea with Ctrl+Enter for keyboard-only creation", async () => {
  const onCreated = vi.fn();
  await render(
    <NewHubDialog
      open
      modelSelection={{ provider: "codex", model: "gpt-5-codex" }}
      onOpenChange={vi.fn()}
      onCreated={onCreated}
    />,
  );
  await page.getByRole("textbox", { name: "Name", exact: true }).fill("Atlas");
  const goal = page.getByRole("textbox", { name: /What do you want to work on/ });
  await goal.fill("Ship fast");
  await userEvent.keyboard("{Control>}{Enter}{/Control}");
  await vi.waitFor(() =>
    expect(onCreated).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ coordinatorThreadId: COORDINATOR_ID }),
    ),
  );
  expect(harness.configure).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ goal: "Ship fast" }),
  );
});

const chat = (id: string, title: string, extra: Partial<SidebarThreadSummary> = {}) =>
  ({
    id: ThreadId.makeUnsafe(id),
    projectId: REPOSITORY_ID,
    title,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    archivedAt: null,
    session: null,
    latestTurn: null,
    ...extra,
  }) as unknown as SidebarThreadSummary;

it("moves the picked chats into the new hub and keeps the hub when a move fails", async () => {
  useStore.setState({
    sidebarThreadSummaryById: {
      [ThreadId.makeUnsafe("cart")]: chat("cart", "Fix the cart"),
      [ThreadId.makeUnsafe("busy")]: chat("busy", "Busy chat", { hasPendingApprovals: true }),
    },
  });
  harness.moveThread.mockRejectedValueOnce(new Error("The connection was lost."));
  harness.moveThread.mockResolvedValue({ workerThreadId: ThreadId.makeUnsafe("moved") });
  const { onCreated } = await openFilledDialog();
  await page.getByRole("button", { name: "Add context" }).click();
  await page.getByRole("menuitem", { name: "Add chats" }).click();
  await expect
    .element(page.getByRole("checkbox", { name: /Busy chat/ }))
    .toHaveAttribute("aria-disabled", "true");
  await page.getByText("Fix the cart").click();
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByRole("button", { name: "Create hub" }).click();

  await expect.element(page.getByText("The connection was lost.")).toBeVisible();
  await expect.element(page.getByRole("button", { name: "Open hub" })).toBeEnabled();
  await page.getByRole("button", { name: "Retry" }).click();

  await vi.waitFor(() => expect(onCreated).toHaveBeenCalledOnce());
  expect(harness.configure).toHaveBeenCalledOnce();
  expect(harness.moveThread.mock.calls.map(([input]) => input.sourceThreadId)).toEqual([
    "cart",
    "cart",
  ]);
});

it("asks for a name instead of creating a hub without one, and sends the picked icon", async () => {
  const onCreated = vi.fn();
  await render(
    <NewHubDialog
      open
      modelSelection={{ provider: "codex", model: "gpt-5-codex" }}
      onOpenChange={vi.fn()}
      onCreated={onCreated}
    />,
  );
  await page.getByRole("button", { name: "Create hub" }).click();
  await expect.element(page.getByRole("alert")).toHaveTextContent("Enter a name for the hub.");
  await expect.element(page.getByRole("textbox", { name: "Name", exact: true })).toHaveFocus();
  expect(harness.dispatchCommand).not.toHaveBeenCalled();

  await userEvent.keyboard("Atlas");
  await page.getByRole("button", { name: "Customize hub icon and color" }).click();
  await page.getByRole("radio", { name: "Star", exact: true }).click();
  await page.getByRole("radio", { name: "Violet", exact: true }).click();
  await userEvent.keyboard("{Escape}");
  await page.getByRole("button", { name: "Create hub" }).click();
  await vi.waitFor(() => expect(onCreated).toHaveBeenCalledOnce());
  expect(harness.configure).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ coordinatorIcon: "star", coordinatorColor: "violet" }),
  );
});
