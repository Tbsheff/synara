import type { LibraryEntry } from "@synara/contracts";
import { describe, expect, it, vi } from "vitest";

import {
  groupHubArtifactsByThreadId,
  hubArtifactTextExcerpt,
  isHubArtifactNew,
  loadRecentHubArtifacts,
  resolveHubArtifactPreviewKind,
  selectRecentHubArtifacts,
} from "./hubArtifacts.logic";

const entry = (
  relativePath: string,
  modifiedAt = "2026-12-15T10:00:00.000Z",
  overrides: Partial<LibraryEntry> = {},
): LibraryEntry => ({
  name: relativePath.split("/").at(-1)!,
  relativePath,
  kind: "file",
  sizeBytes: 100,
  modifiedAt,
  ...overrides,
});

describe("selectRecentHubArtifacts", () => {
  it("keeps visible files under Artifacts, newest first", () => {
    const artifacts = selectRecentHubArtifacts([
      entry("Artifacts/t1/old.md", "2026-12-14T10:00:00.000Z"),
      entry("Artifacts/t2/new.png", "2026-12-16T10:00:00.000Z"),
      entry("Artifacts/.gitkeep"),
      entry("Artifacts/t2", undefined, { kind: "directory" }),
      entry("Notes/Artifacts/copy.md"),
    ]);
    expect(artifacts.map((artifact) => artifact.name)).toEqual(["new.png", "old.md"]);
  });
});

describe("loadRecentHubArtifacts", () => {
  it("follows cursors so a new file on a later page still comes first", async () => {
    const listPage = vi
      .fn()
      .mockResolvedValueOnce({
        root: "/hub",
        entries: [entry("Artifacts/a.md")],
        nextCursor: 50,
      })
      .mockResolvedValueOnce({
        root: "/hub",
        entries: [entry("Artifacts/z.md", "2026-12-16T10:00:00.000Z")],
        nextCursor: null,
      });
    const { root, artifacts } = await loadRecentHubArtifacts(listPage);
    expect(root).toBe("/hub");
    expect(artifacts.map((artifact) => artifact.name)).toEqual(["z.md", "a.md"]);
    expect(listPage.mock.calls).toEqual([[undefined], [50]]);
  });

  it("stops after a fixed number of pages", async () => {
    const listPage = vi.fn(async () => ({ root: "/hub", entries: [], nextCursor: 50 }));
    await loadRecentHubArtifacts(listPage);
    expect(listPage).toHaveBeenCalledTimes(10);
  });
});

describe("isHubArtifactNew", () => {
  const artifact = { relativePath: "Artifacts/a.md", modifiedAt: "2026-12-16T10:00:00.000Z" };
  const baselineAt = "2026-12-15T10:00:00.000Z";

  it("marks files that arrived after tracking began, until that version is opened", () => {
    expect(isHubArtifactNew(artifact, undefined)).toBe(false);
    expect(isHubArtifactNew(artifact, { baselineAt, openedVersions: {} })).toBe(true);
    const opened = { baselineAt, openedVersions: { [artifact.relativePath]: artifact.modifiedAt } };
    expect(isHubArtifactNew(artifact, opened)).toBe(false);
    expect(isHubArtifactNew({ ...artifact, modifiedAt: "2026-12-17T10:00:00.000Z" }, opened)).toBe(
      true,
    );
    expect(isHubArtifactNew({ ...artifact, modifiedAt: baselineAt }, opened)).toBe(false);
  });
});

describe("previews", () => {
  it("reads only small files it can draw", () => {
    const kind = (path: string, sizeBytes = 100) =>
      resolveHubArtifactPreviewKind({ relativePath: path, sizeBytes });
    expect(kind("Artifacts/a.PNG", 9_000_000)).toBe("image");
    expect(kind("Artifacts/a.html")).toBe("html");
    expect(kind("Artifacts/a.md")).toBe("text");
    expect(kind("Artifacts/a.md", 9_000_000)).toBe("icon");
    expect(kind("Artifacts/a.zip")).toBe("icon");
    expect(kind("Artifacts/Makefile")).toBe("icon");
  });

  it("shows the first lines without heading marks or blank lines", () => {
    expect(hubArtifactTextExcerpt("# Title\n\n  \nBody line  \n")).toBe("Title\nBody line");
  });
});

describe("groupHubArtifactsByThreadId", () => {
  it("matches encoded folders to their thread and skips files outside a thread folder", () => {
    const artifact = (path: string) => ({ ...entry(path), previewKind: "text" as const });
    const plan = artifact("Artifacts/thread%2F1/plan.md");
    const chart = artifact("Artifacts/thread%2F1/out/chart.png");
    const grouped = groupHubArtifactsByThreadId([
      plan,
      chart,
      artifact("Artifacts/loose.md"),
      artifact("Artifacts/50%/notes.md"),
    ]);
    expect(grouped.get("thread/1")).toEqual([plan, chart]);
    expect([...grouped.keys()]).toEqual(["thread/1", "50%"]);
  });
});
