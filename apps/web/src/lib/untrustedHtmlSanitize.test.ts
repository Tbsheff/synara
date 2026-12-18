import { describe, expect, it } from "vitest";

import { isSafeHttpUrl, isSafeHttpsUrl, sanitizeHttpsSrcSet } from "./untrustedHtmlSanitize";

describe("untrustedHtmlSanitize URL helpers", () => {
  it("allows only http and https URLs for links", () => {
    expect(isSafeHttpUrl("https://app.datadoghq.com/ci/pipeline-executions?a=1&b=2")).toBe(true);
    expect(isSafeHttpUrl("http://example.com/path")).toBe(true);
    expect(isSafeHttpUrl("  https://example.com  ")).toBe(true);

    expect(isSafeHttpUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeHttpUrl("JAVASCRIPT:alert(1)")).toBe(false);
    expect(isSafeHttpUrl("data:text/html,<script>alert(1)</script>")).toBe(false);
    expect(isSafeHttpUrl("file:///etc/passwd")).toBe(false);
    expect(isSafeHttpUrl("thread://thread-1")).toBe(false);
    expect(isSafeHttpUrl("synara://thread/1")).toBe(false);
    expect(isSafeHttpUrl("mailto:user@example.com")).toBe(false);
    expect(isSafeHttpUrl("//evil.com/phish")).toBe(false);
    expect(isSafeHttpUrl("/relative/path")).toBe(false);
    expect(isSafeHttpUrl("https://example.com/\nfoo")).toBe(false);
  });

  it("allows only https URLs for images", () => {
    expect(isSafeHttpsUrl("https://static.datadoghq.com/badge.svg")).toBe(true);

    expect(isSafeHttpsUrl("http://static.datadoghq.com/badge.svg")).toBe(false);
    expect(isSafeHttpsUrl("http://127.0.0.1:3773/secret")).toBe(false);
    expect(isSafeHttpsUrl("data:image/svg+xml,<svg/>")).toBe(false);
    expect(isSafeHttpsUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeHttpsUrl("//static.datadoghq.com/badge.svg")).toBe(false);
    expect(isSafeHttpsUrl("/synara.png")).toBe(false);
  });

  it("sanitizes srcset candidates to https URLs only", () => {
    expect(
      sanitizeHttpsSrcSet(
        "https://static.datadoghq.com/static/images/pr_comments/software_delivery/badges_header/pipelines-warning.svg",
      ),
    ).toBe(
      "https://static.datadoghq.com/static/images/pr_comments/software_delivery/badges_header/pipelines-warning.svg",
    );

    expect(
      sanitizeHttpsSrcSet(
        "https://example.com/a.svg 1x, http://insecure.example.com/b.svg 2x, https://example.com/c.svg 2x",
      ),
    ).toBe("https://example.com/a.svg 1x, https://example.com/c.svg 2x");

    expect(sanitizeHttpsSrcSet("https://cdn.example.com/w_200,h_100/badge.svg")).toBe(
      "https://cdn.example.com/w_200,h_100/badge.svg",
    );

    expect(sanitizeHttpsSrcSet("javascript:alert(1)")).toBeNull();
    expect(sanitizeHttpsSrcSet("data:image/svg+xml;base64,PHN2Zz4=")).toBeNull();
    expect(sanitizeHttpsSrcSet("data:image/png;base64,https://example.com/a.png")).toBeNull();
    expect(sanitizeHttpsSrcSet("http://example.com/badge.svg")).toBeNull();
  });
});
