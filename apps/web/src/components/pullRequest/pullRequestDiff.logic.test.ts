import { describe, expect, it } from "vitest";

import { getRenderablePatch } from "~/lib/diffRendering";
import {
  buildInlineDiffFileModel,
  buildPullRequestFileTree,
  formatPullRequestHunkReference,
  type InlineDiffFileModel,
} from "./pullRequestDiff.logic";

describe("buildInlineDiffFileModel", () => {
  it("parses hunks into unified lines and paired split rows with line numbers", () => {
    const patch = [
      "diff --git a/apps/web/src/PullRequestDockPane.tsx b/apps/web/src/PullRequestDockPane.tsx",
      "index 1111111..2222222 100644",
      "--- a/apps/web/src/PullRequestDockPane.tsx",
      "+++ b/apps/web/src/PullRequestDockPane.tsx",
      "@@ -42,4 +42,5 @@ PullRequestDockPane",
      " const pr = usePullRequest(prUrl);",
      '-window.open(prUrl, "_blank");',
      "-return null;",
      '+const tab = useDockTab("pr", pr.number);',
      "+return (",
      "+  <DockPanel />",
      " );",
    ].join("\n");

    const parsed = getRenderablePatch(patch, "test");
    expect(parsed?.kind).toBe("files");
    if (!parsed || parsed.kind !== "files") return;

    const model = buildInlineDiffFileModel(parsed.files[0]!);
    expect(model.path).toBe("apps/web/src/PullRequestDockPane.tsx");
    expect(model.directory).toBe("apps/web/src");
    expect(model.filename).toBe("PullRequestDockPane.tsx");
    expect(model.additions).toBe(3);
    expect(model.deletions).toBe(2);
    expect(model.hunks).toHaveLength(1);

    const hunk = model.hunks[0]!;
    expect(hunk.header).toBe("@@ -42,4 +42,5 @@ PullRequestDockPane");
    expect(hunk.startLine).toBe(42);
    expect(hunk.endLine).toBe(46);
    expect(hunk.lines.map((line) => [line.kind, line.oldLineNumber, line.newLineNumber])).toEqual([
      ["context", 42, 42],
      ["deletion", 43, null],
      ["deletion", 44, null],
      ["addition", null, 43],
      ["addition", null, 44],
      ["addition", null, 45],
      ["context", 45, 46],
    ]);
    expect(hunk.splitRows).toHaveLength(5);
    expect(hunk.splitRows[1]?.left?.kind).toBe("deletion");
    expect(hunk.splitRows[1]?.right?.kind).toBe("addition");
    expect(hunk.splitRows[3]?.left).toBeNull();
    expect(hunk.splitRows[3]?.right?.kind).toBe("addition");
  });
});

describe("formatPullRequestHunkReference", () => {
  it("formats a compact PR file and hunk reference for composer insertion", () => {
    expect(
      formatPullRequestHunkReference({
        prNumber: 42,
        path: "apps/web/src/PullRequestDockPane.tsx",
        header: "@@ -42,6 +42,14 @@ PullRequestDockPane",
        startLine: 42,
        endLine: 55,
      }),
    ).toBe(
      "PR #42 @apps/web/src/PullRequestDockPane.tsx (lines 42-55, `@@ -42,6 +42,14 @@ PullRequestDockPane`)",
    );
  });
});

function makeTreeFile(path: string, additions = 1, deletions = 0): InlineDiffFileModel {
  const slash = path.lastIndexOf("/");
  return {
    key: path,
    path,
    directory: slash > 0 ? path.slice(0, slash) : null,
    filename: slash > 0 ? path.slice(slash + 1) : path,
    additions,
    deletions,
    type: "change",
    hunks: [],
  };
}

describe("buildPullRequestFileTree", () => {
  it("compacts single-child folders and sorts folders before files", () => {
    const tree = buildPullRequestFileTree([
      makeTreeFile("README.md", 2, 0),
      makeTreeFile("apps/dashboard/database/helpers/create-feature-flags.ts", 13, 0),
      makeTreeFile("apps/dashboard/lib/a.ts", 4, 1),
    ]);
    expect(tree).toHaveLength(2);
    expect(tree[0]).toMatchObject({
      kind: "folder",
      name: "apps/dashboard",
    });
    if (tree[0]?.kind === "folder") {
      expect(
        tree[0].children.map((child) =>
          child.kind === "folder" ? child.name : child.file.filename,
        ),
      ).toEqual(["database/helpers", "lib"]);
    }
    expect(tree[1]).toMatchObject({
      kind: "file",
      file: { path: "README.md" },
    });
  });
});
