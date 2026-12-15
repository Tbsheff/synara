import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ThreadAttributionHeader } from "./ThreadAttributionHeader";

describe("ThreadAttributionHeader", () => {
  it("renders a clickable muted thread attribution button with curved stem", () => {
    const markup = renderToStaticMarkup(
      <ThreadAttributionHeader
        title="Show full WellSky questionnaire in QA chart review"
        onOpen={() => {}}
      />,
    );

    expect(markup).toContain("data-thread-attribution-header");
    expect(markup).toContain("<button");
    expect(markup).toContain("<svg");
    expect(markup).toContain("Show full WellSky questionnaire in QA chart review");
  });

  it("renders a static span when no onOpen handler is provided", () => {
    const markup = renderToStaticMarkup(
      <ThreadAttributionHeader title="Background audit" trailing={<span>PR #42</span>} />,
    );

    expect(markup).not.toContain("<button");
    expect(markup).toContain("Background audit");
    expect(markup).toContain("PR #42");
  });
});
