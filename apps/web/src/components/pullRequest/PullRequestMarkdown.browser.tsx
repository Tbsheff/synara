import "../../index.css";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { page, userEvent } from "vitest/browser";
import { afterEach, describe, expect, it } from "vitest";
import { render } from "vitest-browser-react";

import { PullRequestMarkdown } from "./PullRequestMarkdown";

const IMAGE = "https://static.example.invalid/synara.png";
const BODY = [
  `![Before](${IMAGE}#before)`,
  "",
  `![After](${IMAGE}#after)`,
  "",
  `[![Badge](${IMAGE}#badge)](https://example.com)`,
].join("\n");

const DATADOG_COMMENT = [
  "<a target='_blank' href='https://app.datadoghq.com/ci/pipeline-executions?query=ci_level%3Ajob&referrer=pr-comment'>",
  "<picture>",
  '<source media="(prefers-color-scheme: dark)" srcset="https://static.datadoghq.com/static/images/pr_comments/software_delivery/badges_header/pipelines-warning.svg"/>',
  '<img src="https://static.datadoghq.com/static/images/pr_comments/software_delivery/badges_header/pipelines-warning-light.svg" alt="Pipelines" align="center" />',
  "</picture>",
  "</a> ",
  "<a target='_blank' href='https://app.datadoghq.com/ci/code-analysis/library-vulnerabilities?referrer=code-annotation'>",
  "<picture>",
  '<source media="(prefers-color-scheme: dark)" srcset="https://static.datadoghq.com/static/images/pr_comments/software_delivery/badges_header/library-vulnerabilities-ok.svg"/>',
  '<img src="https://static.datadoghq.com/static/images/pr_comments/software_delivery/badges_header/library-vulnerabilities-ok-light.svg" alt="Library Vulnerabilities" align="center" />',
  "</picture>",
  "</a>",
  "<script>window.__xssRan = true;</script>",
].join("");

describe("PullRequestMarkdown images", () => {
  it("renders Datadog HTML picture badges as clickable links without raw tag source or scripts", async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const screen = await render(
      <QueryClientProvider client={queryClient}>
        <PullRequestMarkdown text={DATADOG_COMMENT} fallback="" cwd="/repo" appearance="dock" />
      </QueryClientProvider>,
    );
    try {
      const pipelinesLink = page.getByRole("link", { name: "Pipelines" });
      await expect.element(pipelinesLink).toBeInTheDocument();
      await expect
        .element(page.getByRole("link", { name: "Library Vulnerabilities" }))
        .toBeInTheDocument();
      const pipelinesImg = document.querySelector<HTMLImageElement>('img[alt="Pipelines"]')!;
      expect(pipelinesImg).not.toBeNull();
      expect(pipelinesImg.closest("picture")?.querySelector("source")?.getAttribute("srcset")).toBe(
        "https://static.datadoghq.com/static/images/pr_comments/software_delivery/badges_header/pipelines-warning.svg",
      );
      const pipelinesLinkEl = pipelinesImg.closest("a");
      expect(pipelinesLinkEl?.getAttribute("href")).toBe(
        "https://app.datadoghq.com/ci/pipeline-executions?query=ci_level%3Ajob&referrer=pr-comment",
      );
      expect(pipelinesLinkEl ? getComputedStyle(pipelinesLinkEl).display : "").toBe("inline-flex");
      expect(screen.container.textContent ?? "").not.toContain("<a target=");
      expect(screen.container.textContent ?? "").not.toContain("<picture>");
      expect(screen.container.querySelector("script")).toBeNull();
      expect((window as unknown as { __xssRan?: boolean }).__xssRan).toBeUndefined();
    } finally {
      await screen.unmount();
      queryClient.clear();
    }
  });
  it("keeps linked badges as one keyboard link without a nested preview button", async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const screen = await render(
      <QueryClientProvider client={queryClient}>
        <PullRequestMarkdown text={BODY} fallback="" cwd="/repo" />
      </QueryClientProvider>,
    );
    try {
      await expect.element(page.getByRole("link", { name: "Badge" })).toBeInTheDocument();
      await expect.element(page.getByRole("button", { name: "Badge" })).not.toBeInTheDocument();
      const badge = document.querySelector<HTMLImageElement>('img[alt="Badge"]')!;
      expect(badge.tabIndex).toBe(-1);
      expect(badge.closest("a")?.getAttribute("href")).toBe("https://example.com");
    } finally {
      await screen.unmount();
      queryClient.clear();
    }
  });

  afterEach(() => {
    document.body.innerHTML = "";
  });

  it.each(["distinct", "shared"])("opens the clicked image when URLs are %s", async (urls) => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const screen = await render(
      <QueryClientProvider client={queryClient}>
        <PullRequestMarkdown
          text={urls === "shared" ? BODY.replace(/#before|#after/g, "") : BODY}
          fallback=""
          cwd="/repo"
        />
      </QueryClientProvider>,
    );

    try {
      await page.getByRole("button", { name: "After" }).click();
      const dialog = page.getByRole("dialog", { name: "Expanded image preview" });
      await expect.element(dialog).toBeInTheDocument();
      await expect.element(page.getByText("After (2/2)")).toBeInTheDocument();

      await userEvent.keyboard("{ArrowLeft}");
      await expect.element(page.getByText("Before (1/2)")).toBeInTheDocument();

      await userEvent.keyboard("{Escape}");
      await expect.element(dialog).not.toBeInTheDocument();
    } finally {
      await screen.unmount();
      queryClient.clear();
    }
  });
});
