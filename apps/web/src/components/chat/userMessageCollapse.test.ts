import { describe, expect, it } from "vitest";

import {
  userMessageLikelyOverflows,
  USER_MESSAGE_COLLAPSED_MAX_LINES,
} from "./userMessageCollapse";

describe("userMessageLikelyOverflows", () => {
  it("starts clamping only after the last visible line", () => {
    const visible = Array(USER_MESSAGE_COLLAPSED_MAX_LINES).fill("line").join("\n");
    expect(userMessageLikelyOverflows(visible)).toBe(false);
    expect(userMessageLikelyOverflows(visible + "\nmore")).toBe(true);
  });
});
