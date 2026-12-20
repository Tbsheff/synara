import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { PullRequestMarkdown } from "./PullRequestMarkdown";

const DATADOG_COMMENT_FIXTURE = [
  "<a target='_blank' href='https://app.datadoghq.com/ci/pipeline-executions?query=ci_level%3Ajob+%40ci.status%3Aerror&referrer=pr-comment'>",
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
].join("");

function renderPullRequestMarkdown(text: string): string {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  try {
    return renderToStaticMarkup(
      <QueryClientProvider client={queryClient}>
        <PullRequestMarkdown text={text} fallback="_No description provided._" cwd="/repo" />
      </QueryClientProvider>,
    );
  } finally {
    queryClient.clear();
  }
}

describe("PullRequestMarkdown", () => {
  it("renders Datadog HTML badge comments as clickable pictures and links instead of raw tag text", () => {
    const html = renderPullRequestMarkdown(DATADOG_COMMENT_FIXTURE);

    expect(html).not.toContain("&lt;a");
    expect(html).not.toContain("&lt;picture");
    expect(html).not.toContain("&lt;source");
    expect(html).not.toContain("&lt;img");

    expect(html).toContain(
      'href="https://app.datadoghq.com/ci/pipeline-executions?query=ci_level%3Ajob+%40ci.status%3Aerror&amp;referrer=pr-comment"',
    );
    expect(html).toContain(
      'href="https://app.datadoghq.com/ci/code-analysis/library-vulnerabilities?referrer=code-annotation"',
    );
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toContain('class="chat-markdown-image-link"');
    expect(html).toContain("<picture>");
    expect(html).toContain(
      'srcSet="https://static.datadoghq.com/static/images/pr_comments/software_delivery/badges_header/pipelines-warning.svg"',
    );
    expect(html).toContain(
      'src="https://static.datadoghq.com/static/images/pr_comments/software_delivery/badges_header/pipelines-warning-light.svg"',
    );
    expect(html).toContain('alt="Pipelines"');
    expect(html).toContain('alt="Library Vulnerabilities"');
  });

  it("keeps plain markdown and text-only comments working as expected", () => {
    const markdown = renderPullRequestMarkdown(
      "## Summary\n\nLooks **good** — see [the docs](https://example.com/docs) and [http link](http://example.com) and `index.ts`.\n\n- [x] Verified",
    );
    expect(markdown).toContain("<h2>");
    expect(markdown).toContain("<strong>");
    expect(markdown).toContain('href="https://example.com/docs"');
    expect(markdown).toContain('href="http://example.com"');
    expect(markdown).toContain('type="checkbox"');

    const plainText = renderPullRequestMarkdown("Just a plain text comment.");
    expect(plainText).toContain("<p>");
    expect(plainText).toContain("Just a plain text comment.");
  });

  it("strips unsafe HTML elements, event handlers, non-https images, and unsafe URL schemes", () => {
    const html = renderPullRequestMarkdown(
      [
        '<script>alert("xss")</script>',
        '<iframe src="https://evil.example/frame">frame fallback</iframe>',
        '<object data="https://evil.example/obj">obj fallback</object>',
        '<embed src="https://evil.example/embed" />',
        '<form action="https://evil.example/submit"><input name="token" /><button>Go</button></form>',
        '<a href="javascript:alert(1)" onclick="alert(2)">Bad JS Link</a>',
        '<a href="data:text/html,evil">Bad Data Link</a>',
        '<a href="file:///etc/passwd">Bad File Link</a>',
        '<a href="thread://thread-1">Bad Thread Link</a>',
        '<img src="http://insecure.example/badge.svg" alt="HTTP Image" onerror="alert(3)" />',
        '<img src="data:image/svg+xml,<svg/>" alt="Data Image" />',
        '<picture><source srcset="javascript:alert(4)" /><source srcset="http://insecure.example/dark.svg" /><img src="https://static.datadoghq.com/safe.svg" alt="Safe Fallback" /></picture>',
      ].join("\n"),
    );

    expect(html).not.toContain("<script");
    expect(html).not.toContain('alert("xss")');
    expect(html).not.toContain("<iframe");
    expect(html).not.toContain("frame fallback");
    expect(html).not.toContain("<object");
    expect(html).not.toContain("obj fallback");
    expect(html).not.toContain("<embed");
    expect(html).not.toContain("<form");
    expect(html).not.toContain("<input");
    expect(html).not.toContain("<button");
    expect(html).not.toContain("onclick");
    expect(html).not.toContain("onerror");
    expect(html).not.toContain("javascript:");
    expect(html).not.toContain("data:text/html");
    expect(html).not.toContain("data:image/svg+xml");
    expect(html).not.toContain("file:///etc/passwd");
    expect(html).not.toContain("thread://thread-1");
    expect(html).not.toContain("http://insecure.example");
    expect(html).not.toContain('alt="HTTP Image"');
    expect(html).not.toContain('alt="Data Image"');

    expect(html).toContain("Bad JS Link");
    expect(html).toContain('src="https://static.datadoghq.com/safe.svg"');
    expect(html).toContain('alt="Safe Fallback"');
    expect(html).not.toContain("<source");
  });

  it("keeps nested details content inside the outer disclosure without leaking outer tail text", () => {
    const html = renderPullRequestMarkdown(
      "<details><summary>A</summary><details><summary>B</summary>inside</details>outer tail</details>",
    );
    expect(html).toContain(">A<");
    expect(html).not.toContain("outer tail");
    expect(html).not.toContain("&lt;/details&gt;");
  });
});
