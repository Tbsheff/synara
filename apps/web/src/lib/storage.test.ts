import { describe, expect, it } from "vitest";
import {
  createDeferredPersistStorage,
  flushDeferredStorage,
  flushStorageBeforePageHide,
} from "./storage";

describe("createDeferredPersistStorage", () => {
  it("keeps the pending write after a transient quota failure so a subsequent flush persists it", () => {
    let full = true;
    let stored: string | null = null;
    const storage = createDeferredPersistStorage<{ prompt: string }>({
      getStorage: () => ({
        getItem: () => stored,
        setItem: (_name, value) => {
          if (full) {
            throw new DOMException("Storage full", "QuotaExceededError");
          }
          stored = value;
        },
        removeItem: () => {
          stored = null;
        },
      }),
      partialize: (state) => state,
    });
    flushStorageBeforePageHide(storage.flush, {});

    storage.setItem("draft", { state: { prompt: "save" }, version: 1 });
    expect(() => flushDeferredStorage()).toThrow("Storage full");
    expect(storage.getItem("draft")).toBeNull();

    full = false;
    flushDeferredStorage();
    expect(storage.getItem("draft")).toEqual({ state: { prompt: "save" }, version: 1 });
  });
});
