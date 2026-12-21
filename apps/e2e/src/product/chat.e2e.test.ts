import fs from "node:fs/promises";
import path from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Browser, Page } from "playwright";

import { workspaceRpc } from "../harness/rpc";
import {
  ARTIFACTS_DIR,
  composer,
  launchBrowser,
  newThread,
  openPage,
  openWorkspace,
  sendMessage,
} from "./browser";
import { startProductStack, type ProductStack } from "./stack";

async function threadWithMessage(text: string) {
  const threads = await stack.readThreads();
  return threads.find((thread) => thread.messages.some((message) => message.text.includes(text)));
}

type PersistedThread = NonNullable<Awaited<ReturnType<typeof threadWithMessage>>>;

async function expectPersisted(text: string, check: (thread: PersistedThread) => boolean) {
  await expect
    .poll(
      async () => {
        const thread = await threadWithMessage(text);
        return thread ? check(thread) : false;
      },
      { timeout: 30_000 },
    )
    .toBe(true);
}

let stack: ProductStack;
let browser: Browser;

beforeAll(async () => {
  stack = await startProductStack();
  browser = await launchBrowser();
});

afterAll(async () => {
  try {
    await browser?.close();
  } finally {
    await stack?.close();
  }
});

async function withPage(name: string, run: (page: Page) => Promise<void>) {
  const testPage = await openPage(browser, name, { worktreesDir: stack.worktreesDir });
  try {
    await openWorkspace(testPage.page, stack.webOrigin);
    await run(testPage.page);
  } catch (error) {
    const entries = await stack.readProviderLog().catch(() => []);
    const dir = path.join(ARTIFACTS_DIR, name);
    await fs
      .mkdir(dir, { recursive: true })
      .then(() =>
        Promise.allSettled([
          fs.writeFile(
            path.join(dir, "provider.jsonl"),
            entries.map((entry) => JSON.stringify(entry)).join("\n"),
          ),
          fs.copyFile(
            path.join(stack.workspace.baseDir, "workspace.log"),
            path.join(dir, "workspace.log"),
          ),
        ]),
      )
      .catch(() => undefined);
    await testPage.finish(true).catch(() => undefined);
    throw error;
  }
  await testPage.finish(false);
}

describe("product chat critical paths", () => {
  it("creates a thread and streams a provider reply", async () => {
    await withPage("create-thread", async (page) => {
      await newThread(page);
      const text = "Hello fixture";
      await sendMessage(page, text);

      await page
        .getByRole("main")
        .getByText(`Fixture reply to: ${text}`, { exact: false })
        .waitFor({
          timeout: 60_000,
        });
      await expect
        .poll(async () => stack.readProviderLog(), { timeout: 30_000 })
        .toContainEqual(expect.objectContaining({ kind: "turn-start", text }));
      await expectPersisted(
        text,
        (thread) =>
          thread.messages.some((message) => message.role === "user" && message.text === text) &&
          thread.messages.some(
            (message) =>
              message.role === "assistant" && message.text.includes(`Fixture reply to: ${text}`),
          ),
      );
    });
  });

  it("queues a follow-up while running and steers it into the live turn", async () => {
    await withPage("steer-and-queue", async (page) => {
      await newThread(page);
      await sendMessage(page, "HOLD steer fixture");
      await page
        .getByRole("main")
        .getByText(/Fixture reply to: HOLD steer fixture/)
        .waitFor({
          timeout: 60_000,
        });

      await sendMessage(page, "first follow-up");
      const steer = page.getByRole("button", { name: "Steer", exact: true });
      await steer.waitFor({ timeout: 30_000 });
      await steer.click();

      await expect
        .poll(async () => stack.readProviderLog(), { timeout: 30_000 })
        .toContainEqual(expect.objectContaining({ kind: "turn-steer", text: "first follow-up" }));

      await sendMessage(page, "second follow-up");
      await page.getByRole("button", { name: "Steer", exact: true }).waitFor({
        timeout: 30_000,
      });

      await fs.writeFile(stack.workspace.finishTurnPath, "finish");
      await expect
        .poll(
          async () => {
            const entries = await stack.readProviderLog();
            return entries.filter(
              (entry) => entry.kind === "turn-start" && entry.text === "second follow-up",
            ).length;
          },
          { timeout: 60_000 },
        )
        .toBe(1);
      await page
        .getByRole("main")
        .getByText(/Fixture reply to: second follow-up/)
        .waitFor({ timeout: 60_000 });
      await expectPersisted(
        "HOLD steer fixture",
        (thread) =>
          ["first follow-up", "second follow-up"].every((text) =>
            thread.messages.some((message) => message.role === "user" && message.text === text),
          ) &&
          thread.messages.some(
            (message) =>
              message.role === "assistant" && message.text.includes("steered: first follow-up"),
          ) &&
          thread.messages.some(
            (message) =>
              message.role === "assistant" &&
              message.text.includes("Fixture reply to: second follow-up"),
          ),
      );
    });
  });

  it("switches the model and sends the new turn with it", async () => {
    await withPage("switch-model", async (page) => {
      await newThread(page);
      await page.getByLabel("Change model and reasoning").click();
      await page.getByText("6 Nova", { exact: true }).first().click();

      await expect
        .poll(async () => (await composer(page).isVisible()) && page.getByText(/6 Nova/).count())
        .toBeGreaterThan(0);

      await sendMessage(page, "Nova fixture");
      await page
        .getByRole("main")
        .getByText(/Fixture reply to: Nova fixture/)
        .waitFor({ timeout: 60_000 });
      await expect
        .poll(async () => stack.readProviderLog(), { timeout: 30_000 })
        .toContainEqual(
          expect.objectContaining({
            kind: "turn-start",
            text: "Nova fixture",
            model: "gpt-6-nova",
          }),
        );
      await expectPersisted(
        "Nova fixture",
        (thread) => thread.modelSelection.model === "gpt-6-nova",
      );
    });
  });

  it("toggles the thread sidebar without losing the thread", async () => {
    await withPage("toggle-sidebar", async (page) => {
      await newThread(page);
      await sendMessage(page, "sidebar fixture");
      await page
        .getByRole("main")
        .getByText(/Fixture reply to: sidebar fixture/)
        .waitFor({ timeout: 60_000 });

      const toggle = page.getByLabel("Toggle thread sidebar");
      const sidebar = page.locator('[data-slot="sidebar"][data-side="left"]');
      const state = () => sidebar.getAttribute("data-state");
      await expect.poll(state).toBe("expanded");
      await toggle.click();
      await expect.poll(state).toBe("collapsed");
      await toggle.click();
      await expect.poll(state).toBe("expanded");
      await sidebar.getByRole("button", { name: "sidebar fixture", exact: true }).waitFor();
      await expectPersisted("sidebar fixture", (thread) =>
        thread.messages.some(
          (message) => message.role === "assistant" && message.text.includes("Fixture reply"),
        ),
      );
    });
  });

  it("surfaces a provider failure and recovers on the next message", async () => {
    await withPage("provider-recovery", async (page) => {
      const failureText = "fixture provider failure: FAIL_FIXTURE";
      await newThread(page);
      await sendMessage(page, "FAIL_FIXTURE");

      await page.getByText(failureText, { exact: false }).first().waitFor({ timeout: 60_000 });
      await expect
        .poll(async () => stack.readProviderLog(), { timeout: 30_000 })
        .toContainEqual(
          expect.objectContaining({ kind: "provider-failure", text: "FAIL_FIXTURE" }),
        );
      await expectPersisted(
        "FAIL_FIXTURE",
        (thread) =>
          thread.messages.some(
            (message) => message.role === "user" && message.text === "FAIL_FIXTURE",
          ) &&
          !thread.messages.some((message) => message.role === "assistant") &&
          thread.session?.status === "ready",
      );

      await sendMessage(page, "recovered fixture");
      await page
        .getByRole("main")
        .getByText(/Fixture reply to: recovered fixture/)
        .waitFor({ timeout: 60_000 });
      await expectPersisted(
        "recovered fixture",
        (thread) =>
          thread.messages.some(
            (message) => message.role === "user" && message.text === "FAIL_FIXTURE",
          ) &&
          thread.messages.some(
            (message) =>
              message.role === "assistant" &&
              message.text.includes("Fixture reply to: recovered fixture"),
          ),
      );
    });
  });

  it("streams a Hub reply", async () => {
    const projectId = crypto.randomUUID();
    await using rpc = await workspaceRpc(stack.workspace.origin);
    await rpc.request("orchestration.dispatchCommand", {
      type: "project.create",
      commandId: crypto.randomUUID(),
      projectId,
      kind: "group",
      title: "Integration Hub",
      workspaceRoot: path.join(stack.workspace.baseDir, "groups", projectId),
      createWorkspaceRootIfMissing: true,
      createdAt: new Date().toISOString(),
    });
    const overview = await rpc.request<{ config: { coordinatorThreadId: string } }>(
      "projectAgent.configure",
      {
        requestId: crypto.randomUUID(),
        projectId,
        coordinatorName: "Integration lead",
        coordinatorModelSelection: { provider: "codex", model: "gpt-6-astra" },
      },
    );
    await rpc.request("projectAgent.linkProject", {
      requestId: crypto.randomUUID(),
      projectId,
      linkedProjectId: stack.projectId,
    });

    await withPage("hub", async (page) => {
      await page.getByText("Integration Hub", { exact: true }).first().click({ timeout: 6000 });

      await sendMessage(page, "HOLD integration probe");
      await page
        .getByText("Hub stream started", { exact: false })
        .first()
        .waitFor({ timeout: 20000 });
      await expectPersisted("Hub stream started", (thread) => !!thread.session?.activeTurnId);
      await fs.writeFile(path.join(stack.workspace.baseDir, "linked-project"), stack.projectId);
      await composer(page).fill("Retain this draft");
      await page.getByText("Review evidence", { exact: false }).first().waitFor({ timeout: 15000 });
      await expect
        .poll(
          async () =>
            (await stack.readProviderLog()).filter((entry) => entry.kind === "delegation").length,
        )
        .toBe(2);
      await fs.mkdir(ARTIFACTS_DIR, { recursive: true });
      await page.screenshot({ path: path.join(ARTIFACTS_DIR, "desktop.png") });
      await fs.writeFile(stack.workspace.finishTurnPath, "finish");
      await expectPersisted(
        "Observation 80",
        (thread) => thread.id === overview.config.coordinatorThreadId,
      );
      await page.getByText("Observation 80", { exact: true }).waitFor({ timeout: 8000 });
      const scroller = page.locator('[data-chat-scroll-container="true"]').first();
      const offset = () => scroller.evaluate((el) => el.scrollTop);
      await expect.poll(offset).toBeGreaterThan(200);
      await scroller.hover();
      await page.mouse.wheel(0, -450);
      await page.getByRole("button", { name: "Scroll to bottom" }).waitFor({ timeout: 5000 });
      const before = await offset();
      await page.getByRole("tab", { name: "Context" }).click();
      await page.getByRole("tab", { name: /Overview/ }).click();
      await expectPersisted(
        "Reviewed evidence successfully",
        (thread) => thread.id !== overview.config.coordinatorThreadId,
      );
      const worker = await threadWithMessage("Reviewed evidence successfully");
      expect(worker?.modelSelection.provider).toBe("codex");
      if (!worker) throw new Error("Missing Hub worker");
      const relativePath = "Artifacts/" + worker.id;
      const { root } = await rpc.request<{ root: string }>("projectAgent.library.list", {
        projectId,
      });
      expect(path.relative(stack.workspace.baseDir, root).startsWith("..")).toBe(false);
      const folder = path.join(root, relativePath);
      await fs.mkdir(folder, { recursive: true });
      await fs.writeFile(
        path.join(folder, "report.md"),
        "# Fixture findings\n\nCollected by Synara.",
      );
      await page
        .getByRole("tabpanel", { name: "Overview" })
        .getByText("Reviewed evidence successfully", { exact: true })
        .waitFor({ timeout: 8000 });
      await page.screenshot({ path: path.join(ARTIFACTS_DIR, "review.png") });
      expect(Math.abs((await offset()) - before)).toBeLessThan(4);
      await page.setViewportSize({ width: 390, height: 844 });
      await page
        .getByRole("tabpanel", { name: "Overview" })
        .getByText("Review evidence", { exact: true })
        .first()
        .waitFor({ timeout: 8000 });
      await page.screenshot({ path: path.join(ARTIFACTS_DIR, "mobile.png") });
      const openWorker = page
        .getByRole("tabpanel", { name: "Overview" })
        .getByRole("button", { name: /^Review evidence/ })
        .first();
      await openWorker.click({ timeout: 5000 });
      await page.getByTestId("hub-worker-status-pill").waitFor({ timeout: 5000 });
      await page.getByText("Write the fixture report.", { exact: true }).waitFor({ timeout: 5000 });
      await page
        .getByText("Finished working.", { exact: true })
        .waitFor({ state: "hidden", timeout: 5000 });
      await page.screenshot({ path: path.join(ARTIFACTS_DIR, "worker-mobile.png") });
      const details = page.getByRole("button", { name: "Show details", exact: true });
      await details.press("Enter", { timeout: 5000 });
      await page
        .getByText(/Report durable progress with/)
        .first()
        .waitFor({ timeout: 5000 });
      const hide = page.getByRole("button", { name: "Hide details", exact: true });
      expect(await hide.and(page.locator(":focus")).count()).toBe(1);
      await hide.press("Enter", { timeout: 5000 });
      await page.setViewportSize({ width: 1440, height: 1000 });
      await page.screenshot({ path: path.join(ARTIFACTS_DIR, "worker-desktop.png") });
      await page.getByRole("tab", { name: /Overview/ }).click({ timeout: 5000 });
      expect(await composer(page).filter({ visible: true }).innerText()).toContain(
        "Retain this draft",
      );
      const current = await rpc.request<{ hubWorkItems: unknown[] }>("projectAgent.getOverview", {
        projectId,
      });
      expect(current.hubWorkItems).toHaveLength(1);
      await page.getByRole("button", { name: "Library", exact: true }).click({ timeout: 8000 });
      const delivery = page.getByTitle(relativePath, { exact: true });
      await delivery.waitFor({ timeout: 8000 });
      expect(await delivery.innerText()).toContain("Review evidence");
      await delivery.click({ timeout: 8000 });
      await page.getByRole("button", { name: "report.md" }).click({ timeout: 8000 });
      await page.getByRole("heading", { name: "Fixture findings" }).waitFor({ timeout: 8000 });
      await page.screenshot({ path: path.join(ARTIFACTS_DIR, "preview.png") });
    });
  });
});
