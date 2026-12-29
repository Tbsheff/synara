import "../index.css";

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";

import { useComposerDraftStore } from "../composerDraftStore";
import {
  closeHubChat,
  COORDINATOR_ID,
  createHubServer,
  hubMessage,
  hubServerWorker,
  loadHubChatCode,
  openHubChat,
  OTHER_REPOSITORY_ID,
  QUESTION_ID,
  resetHubClient,
  WORKER_ID,
  workerQuestionThread,
} from "../test/hubChatHarness";
import "./ChatView";

const block = (name: string, card: unknown) => `\`\`\`${name}\n${JSON.stringify(card)}\n\`\`\``;

const suggestionMessages = () => [
  hubMessage("request", "user", "What should we do next?"),
  hubMessage(
    "ideas",
    "assistant",
    `Three small jobs are ready.\n\n${block("synara-threads", {
      threads: [
        { title: "Repair sign-in", repository: "web-app", brief: "Return to the asked page." },
        { title: "Speed up search", repository: "api-server", brief: "Add the missing index." },
        { title: "Draft release notes", brief: "Summarize this week's changes." },
      ],
    })}`,
  ),
];

const setupMessages = () => [
  hubMessage("request", "user", "Recommend a setup."),
  hubMessage(
    "setup",
    "assistant",
    `This is what I would add.\n\n${block("synara-setup", {
      repositories: [{ projectId: OTHER_REPOSITORY_ID, reason: "web-app calls this API." }],
      schedules: [
        { title: "Dependency report", cadence: "Mondays at 9:00 AM", task: "List old packages." },
        { title: "Flaky tests", cadence: "Weekdays at 8:00 AM", task: "List flaky tests." },
      ],
    })}`,
  ),
];

const startButton = (title: string) => page.getByRole("button", { name: `Start ${title}` });
const suggestions = () => page.getByRole("region", { name: "Suggested threads" });
const setup = () => page.getByRole("region", { name: "Setup recommendations" });
const decisions = () => page.getByRole("region", { name: "Decisions for you" });

describe("Hub cards in the coordinator chat", () => {
  beforeAll(async () => {
    await hubServerWorker.start({ onUnhandledRequest: "bypass", quiet: true });
    await loadHubChatCode();
  }, 60_000);
  afterAll(() => hubServerWorker.stop());
  beforeEach(resetHubClient);
  afterEach(closeHubChat);

  it("starts one suggestion once on a double click, keeps the draft, and shows its thread after a reload", async () => {
    const server = createHubServer({ messages: suggestionMessages() });
    await openHubChat(server);
    useComposerDraftStore.getState().setPrompt(COORDINATOR_ID, "Half-written thought");

    await startButton("Repair sign-in").dblClick();
    await expect.element(suggestions().getByText("Sent", { exact: true })).toBeVisible();
    expect(server.starts).toHaveLength(1);
    const start = server.starts[0]!;
    expect(start).toMatchObject({ threadId: COORDINATOR_ID, dispatchMode: "queue" });
    expect(start.message.role).toBe("user");
    expect(start.message.text).toContain("1. Repair sign-in (web-app): Return to the asked page.");
    expect(start.message.text).not.toContain("Speed up search");
    expect(useComposerDraftStore.getState().draftsByThreadId[COORDINATOR_ID]?.prompt).toBe(
      "Half-written thought",
    );

    server.addWorkItem({
      title: "Repair sign-in",
      sourceMessageId: start.message.messageId,
      taskKey: "suggested-1",
    });
    await expect.element(suggestions().getByText("Working", { exact: true })).toBeVisible();

    await closeHubChat();
    await openHubChat(server);
    await expect
      .element(suggestions().getByRole("button", { name: "Repair sign-in", exact: true }))
      .toBeVisible();
    await expect.element(startButton("Repair sign-in")).not.toBeInTheDocument();
    await expect.element(startButton("Speed up search")).toBeVisible();
    expect(server.starts).toHaveLength(1);
  });

  it("starts all remaining suggestions in one message", async () => {
    const server = createHubServer({ messages: suggestionMessages() });
    await openHubChat(server);
    await startButton("Speed up search").click();
    await expect.element(startButton("Speed up search")).not.toBeInTheDocument();
    await page.getByRole("button", { name: "Start all 2 threads" }).dblClick();
    await expect
      .element(suggestions().getByRole("button", { name: /^Start / }))
      .not.toBeInTheDocument();
    expect(server.starts).toHaveLength(2);
    const text = server.starts[1]!.message.text;
    expect(text).toContain("1. Repair sign-in");
    expect(text).toContain("3. Draft release notes: Summarize this week's changes.");
    expect(text).not.toContain("Speed up search");
  });

  it("answers a worker's question from the coordinator chat, only after a click", async () => {
    const server = createHubServer({
      messages: [hubMessage("request", "user", "Repair sign-in.")],
      worker: workerQuestionThread(),
    });
    await openHubChat(server);
    await expect.element(decisions().getByText("Repair the sign-in redirect")).toBeVisible();
    await expect.element(decisions().getByText("Recommended", { exact: true })).toBeVisible();
    const recommended = decisions().getByRole("button", { name: /Ship it alone/ });
    await expect.element(recommended).toHaveAttribute("aria-pressed", "false");
    expect(server.answers).toHaveLength(0);

    await decisions().getByRole("button", { name: /^Hold/ }).click();
    await expect.element(decisions()).not.toBeInTheDocument();
    expect(server.answers).toHaveLength(1);
    expect(server.answers[0]).toMatchObject({
      threadId: WORKER_ID,
      requestId: QUESTION_ID,
      lifecycleGeneration: "generation-1",
      answers: { release: "Hold" },
    });
    expect(server.starts).toHaveLength(0);
  });

  it("replaces the loading note with the start of the conversation when a new hub is empty", async () => {
    await openHubChat(createHubServer({ messages: [] }));
    await expect.element(page.getByText("Here are a few ways to begin.")).toBeVisible();
    await expect.element(page.getByText("Loading conversation")).not.toBeInTheDocument();
  });

  it("skips a worker's question once, with no answers", async () => {
    const server = createHubServer({
      messages: [hubMessage("request", "user", "Repair sign-in.")],
      worker: workerQuestionThread(),
    });
    await openHubChat(server);
    await decisions().getByRole("button", { name: "Skip", exact: true }).dblClick();
    await expect.element(decisions()).not.toBeInTheDocument();
    expect(server.answers).toHaveLength(1);
    expect(server.answers[0]).toMatchObject({ threadId: WORKER_ID, requestId: QUESTION_ID });
    expect(server.answers[0]).toHaveProperty("answers", {});
  });

  it("keeps the first answer when the user skips the second question", async () => {
    const worker = workerQuestionThread();
    const activity = worker.activities[0]!;
    const payload = JSON.parse(JSON.stringify(activity.payload));
    const [first] = payload.questions;
    const second = { ...first, id: "tests", question: "Add a test first?" };
    const server = createHubServer({
      messages: [hubMessage("request", "user", "Repair sign-in.")],
      worker: {
        ...worker,
        activities: [{ ...activity, payload: { ...payload, questions: [first, second] } }],
      },
    });
    await openHubChat(server);
    await decisions().getByRole("button", { name: /^Hold/ }).click();
    await expect.element(decisions().getByText("Add a test first?")).toBeVisible();
    expect(server.answers).toHaveLength(0);
    await decisions().getByRole("button", { name: "Skip", exact: true }).click();
    await expect.poll(() => server.answers.length).toBe(1);
    expect(server.answers[0]).toHaveProperty("answers", { release: "Hold" });
  });

  it("clears the card when the user answers in the worker's own pane", async () => {
    const server = createHubServer({
      messages: [hubMessage("request", "user", "Repair sign-in.")],
      worker: workerQuestionThread(),
    });
    await openHubChat(server, [1500, 900]);
    await decisions().getByRole("button", { name: "Repair the sign-in redirect" }).click();
    await expect.element(decisions()).not.toBeInTheDocument();
    await page.getByRole("button", { name: /Ship it alone/ }).click();
    await expect.poll(() => server.answers.length).toBe(1);
    expect(server.answers[0]).toMatchObject({
      threadId: WORKER_ID,
      answers: { release: "Ship it alone (Recommended)" },
    });
    await page.getByRole("button", { name: "Back", exact: true }).click();
    await expect.element(decisions()).not.toBeInTheDocument();
  });

  it("applies only the recommendations left on, once, and remembers it after a reload", async () => {
    const server = createHubServer({ messages: setupMessages() });
    await openHubChat(server);
    await setup().getByRole("switch", { name: "Flaky tests" }).click();
    expect(server.links).toHaveLength(0);
    expect(server.starts).toHaveLength(0);

    await setup().getByRole("button", { name: "Update setup" }).dblClick();
    await expect.element(setup().getByText("Setup updated")).toBeVisible();
    expect(server.links).toEqual([OTHER_REPOSITORY_ID]);
    expect(server.starts).toHaveLength(1);
    expect(server.starts[0]!.message.text).toContain("api-server");
    expect(server.starts[0]!.message.text).toContain(
      "- Dependency report (Mondays at 9:00 AM): List old packages.",
    );
    expect(server.starts[0]!.message.text).not.toContain("Flaky tests");

    await closeHubChat();
    await openHubChat(server);
    await expect.element(setup().getByText("Setup updated")).toBeVisible();
    await expect.element(setup().getByText("Linked", { exact: true })).toBeVisible();
    await expect.element(setup().getByText("Requested", { exact: true })).toBeVisible();
    await expect.element(setup().getByText("Not added", { exact: true })).toBeVisible();
    await expect.element(setup().getByRole("switch")).not.toBeInTheDocument();
  });

  it("changes nothing when the user ignores the recommendations", async () => {
    const server = createHubServer({
      messages: [...setupMessages(), hubMessage("other", "user", "Repair sign-in instead.")],
    });
    await openHubChat(server);
    await expect.element(setup().getByRole("button", { name: "Update setup" })).toBeVisible();
    expect(server.links).toHaveLength(0);
    expect(server.starts).toHaveLength(0);
  });

  it("offers a recommended setup on the first hub until the user writes first", async () => {
    const welcome = hubMessage("welcome", "assistant", "Welcome to your hub.");
    const server = createHubServer({ messages: [welcome] });
    await openHubChat(server);
    const recommend = page.getByRole("button", { name: "Recommend a setup" });
    await recommend.dblClick();
    await expect.element(recommend).not.toBeInTheDocument();
    expect(server.starts).toHaveLength(1);
    expect(server.starts[0]!.message.text).toContain("Don't change anything yet.");
    expect(server.links).toHaveLength(0);
    await closeHubChat();

    await openHubChat(
      createHubServer({ messages: [welcome, hubMessage("first", "user", "Repair sign-in.")] }),
    );
    await expect.element(page.getByText("Repair sign-in.")).toBeVisible();
    await expect.element(recommend).not.toBeInTheDocument();
  });

  it("returns focus to the coordinator composer when closing the worker pane from the outer Threads tab", async () => {
    const server = createHubServer({
      messages: [hubMessage("welcome", "assistant", "Worker started.")],
      worker: workerQuestionThread(),
    });
    await openHubChat(server, [1500, 900]);
    await decisions().getByRole("button", { name: "Repair the sign-in redirect" }).click();
    await expect.element(page.getByRole("button", { name: "Back", exact: true })).toBeVisible();

    await page.getByTestId("hub-panel-tab-threads").click();
    await expect
      .element(page.getByRole("button", { name: "Back", exact: true }))
      .not.toBeInTheDocument();
    await vi.waitFor(() => {
      const active = document.activeElement;
      expect(active?.closest('[data-testid="composer-editor"]')).not.toBeNull();
      expect(active?.closest("[data-right-dock-content]")).toBeNull();
    });
  });
});
