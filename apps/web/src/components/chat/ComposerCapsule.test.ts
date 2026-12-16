import { describe, expect, it } from "vitest";

import {
  COMPOSER_CAPSULE_POPOVER_COLLISION_AVOIDANCE,
  resolveComposerCapsuleAnchor,
  resolveComposerCapsuleBoundary,
} from "./ComposerCapsule";

function mockElement(closestMap: Record<string, Element | null>): Element {
  return {
    closest(selector: string) {
      return closestMap[selector] ?? null;
    },
  } as unknown as Element;
}

describe("ComposerCapsule popover anchoring", () => {
  it("keeps top placement without flipping alignment or axis horizontally", () => {
    expect(COMPOSER_CAPSULE_POPOVER_COLLISION_AVOIDANCE).toEqual({
      side: "flip",
      align: "shift",
      fallbackAxisSide: "none",
    });
  });

  it("anchors to the enclosing composer capsule row when present", () => {
    const row = {} as Element;
    const trigger = mockElement({ "[data-composer-capsule-row]": row });
    expect(resolveComposerCapsuleAnchor(trigger)).toBe(row);
  });

  it("falls back to the trigger when rendered outside a capsule row", () => {
    const trigger = mockElement({});
    expect(resolveComposerCapsuleAnchor(trigger)).toBe(trigger);
    expect(resolveComposerCapsuleAnchor(null)).toBeNull();
  });

  it("scopes collision bounds to the enclosing chat column boundary", () => {
    const boundary = {} as Element;
    const selector =
      "[data-composer-popover-boundary], [data-hub-worker-pane], main, [data-slot='sidebar-inset']";
    const trigger = mockElement({ [selector]: boundary });
    expect(resolveComposerCapsuleBoundary(trigger)).toBe(boundary);
    expect(resolveComposerCapsuleBoundary(mockElement({}))).toBe("clipping-ancestors");
    expect(resolveComposerCapsuleBoundary(null)).toBe("clipping-ancestors");
  });
});
