import { describe, expect, it } from "vitest";
import {
  providerUserSystemPromptOverheadChars,
  STREAMING_SYNARA_UI_PROMPT,
  withProviderUserSystemPrompt,
} from "./userSystemPrompt.ts";

describe("userSystemPrompt", () => {
  it("returns original text when prompt is empty and mode is auto", () => {
    expect(
      withProviderUserSystemPrompt({
        text: "Hello",
        globalSystemPrompt: "   ",
        generativeUiMode: "auto",
      }),
    ).toBe("Hello");
    expect(
      providerUserSystemPromptOverheadChars({
        globalSystemPrompt: "",
        generativeUiMode: "auto",
      }),
    ).toBe(0);
  });

  it("prepends user instructions and visual-first schema when configured", () => {
    const out = withProviderUserSystemPrompt({
      text: "Compare these",
      globalSystemPrompt: "Be concise.",
      generativeUiMode: "visual-first",
    });
    expect(out).toContain("<user_system_instructions>\nBe concise.\n</user_system_instructions>");
    expect(out).toContain(
      `<synara_generative_ui>\n${STREAMING_SYNARA_UI_PROMPT}\n</synara_generative_ui>`,
    );
    expect(STREAMING_SYNARA_UI_PROMPT).toContain("one crisp takeaway sentence (<= 20 words)");
    expect(STREAMING_SYNARA_UI_PROMPT).toContain("never repeat the visual's facts in prose");
    expect(STREAMING_SYNARA_UI_PROMPT).toContain("Keep direct answers plain");
    expect(out).toContain('<Number bind="n"');
    expect(out).toContain('"collapsed":true');
    expect(out).toContain("Compare verified differences");
    expect(out).toContain("Never assume linear speedup");
    expect(out.endsWith("\n\nCompare these")).toBe(true);
    expect(
      providerUserSystemPromptOverheadChars({
        globalSystemPrompt: "Be concise.",
        generativeUiMode: "visual-first",
      }),
    ).toBe(out.length - "Compare these".length);
  });

  it("includes opt-out guidance when generativeUiMode is off", () => {
    const out = withProviderUserSystemPrompt({
      text: "Hi",
      generativeUiMode: "off",
    });
    expect(out).toContain("Do not emit ```synara-ui blocks");
  });
});
