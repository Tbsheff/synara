import { describe, expect, it } from "vitest";

import {
  collectWrappedTerminalLinkLine,
  extractTerminalLinks,
  isTerminalLinkActivation,
  resolvePathLinkTarget,
  resolveWrappedTerminalLinkRange,
  wrappedTerminalLinkRangeIntersectsBufferLine,
  type TerminalBufferLineLike,
} from "./terminal-links";

function createBufferLine(text: string, isWrapped = false): TerminalBufferLineLike {
  return {
    isWrapped,
    translateToString: (trimRight = false) => (trimRight ? text.replace(/\s+$/u, "") : text),
  };
}

describe("extractTerminalLinks", () => {
  it("finds http urls and path tokens", () => {
    const line =
      "failed at https://example.com/docs and src/components/ThreadTerminalDrawer.tsx:42";
    expect(extractTerminalLinks(line)).toEqual([
      {
        kind: "url",
        text: "https://example.com/docs",
        start: 10,
        end: 34,
      },
      {
        kind: "path",
        text: "src/components/ThreadTerminalDrawer.tsx:42",
        start: 39,
        end: 81,
      },
    ]);
  });

  it("trims trailing punctuation from links", () => {
    const line = "(https://example.com/docs), ./src/main.ts:12.";
    expect(extractTerminalLinks(line)).toEqual([
      {
        kind: "url",
        text: "https://example.com/docs",
        start: 1,
        end: 25,
      },
      {
        kind: "path",
        text: "./src/main.ts:12",
        start: 28,
        end: 44,
      },
    ]);
  });

  it("keeps the drive letter on Windows paths written with forward slashes", () => {
    const links = extractTerminalLinks("open C:/Users/julius/project/src/main.ts:12");
    expect(links).toEqual([
      {
        kind: "path",
        text: "C:/Users/julius/project/src/main.ts:12",
        start: 5,
        end: 43,
      },
    ]);
    expect(resolvePathLinkTarget(links[0]!.text, "C:\\Users\\julius\\project")).toBe(
      "C:/Users/julius/project/src/main.ts:12",
    );
  });

  it("leaves backslash Windows paths and POSIX paths unchanged", () => {
    const line =
      "C:\\Users\\julius\\project\\src\\main.ts:12 and /Users/julius/project/src/main.ts:12 from host:/var/www/site";
    expect(extractTerminalLinks(line)).toEqual([
      {
        kind: "path",
        text: "C:\\Users\\julius\\project\\src\\main.ts:12",
        start: 0,
        end: 38,
      },
      {
        kind: "path",
        text: "/Users/julius/project/src/main.ts:12",
        start: 43,
        end: 79,
      },
      {
        kind: "path",
        text: "/var/www/site",
        start: 90,
        end: 103,
      },
    ]);
  });

  it("does not read the end of a host name as a drive", () => {
    expect(extractTerminalLinks("docker cp web-a:/app/x git@h:/repo")).toEqual([
      { kind: "path", text: "/app/x", start: 16, end: 22 },
      { kind: "path", text: "/repo", start: 29, end: 34 },
    ]);
  });

  it("trims trailing diagnostic colons from paths with line and column numbers", () => {
    expect(extractTerminalLinks("/tmp/a.ts:12:3: error")).toEqual([
      { kind: "path", text: "/tmp/a.ts:12:3", start: 0, end: 14 },
    ]);
    expect(resolvePathLinkTarget("/tmp/a.ts:12:3", "/repo")).toBe("/tmp/a.ts:12:3");
  });

  it("iteratively strips nested unbalanced closing delimiters around links", () => {
    expect(extractTerminalLinks("[(https://example.test/a)]")).toEqual([
      { kind: "url", text: "https://example.test/a", start: 2, end: 24 },
    ]);
    expect(extractTerminalLinks("{[(https://en.wikipedia.org/wiki/Foo_(bar))]},")).toEqual([
      { kind: "url", text: "https://en.wikipedia.org/wiki/Foo_(bar)", start: 3, end: 42 },
    ]);
  });

  it("matches uppercase and mixed-case HTTP(S) URL schemes as external links", () => {
    expect(extractTerminalLinks("HTTPS://example.test/a")).toEqual([
      { kind: "url", text: "HTTPS://example.test/a", start: 0, end: 22 },
    ]);
    expect(extractTerminalLinks("Http://example.test/b")).toEqual([
      { kind: "url", text: "Http://example.test/b", start: 0, end: 21 },
    ]);
  });

  it("preserves whitespace inside quoted absolute and relative file paths", () => {
    expect(extractTerminalLinks('open "/tmp/Project Notes.md"')).toEqual([
      { kind: "path", text: "/tmp/Project Notes.md", start: 6, end: 27 },
    ]);
    expect(extractTerminalLinks("open '/tmp/Project Notes.md:12:3'")).toEqual([
      { kind: "path", text: "/tmp/Project Notes.md:12:3", start: 6, end: 32 },
    ]);
    expect(extractTerminalLinks('open "C:\\Program Files\\Synara\\main.ts"')).toEqual([
      { kind: "path", text: "C:\\Program Files\\Synara\\main.ts", start: 6, end: 37 },
    ]);
  });

  it("keeps leading @ segments on scoped relative paths", () => {
    const links = extractTerminalLinks("@scope/src/a.ts:12");
    expect(links).toEqual([{ kind: "path", text: "@scope/src/a.ts:12", start: 0, end: 18 }]);
    expect(resolvePathLinkTarget(links[0]!.text, "/repo")).toBe("/repo/@scope/src/a.ts:12");
    expect(extractTerminalLinks("packages/@scope/src/a.ts:4")).toEqual([
      { kind: "path", text: "packages/@scope/src/a.ts:4", start: 0, end: 26 },
    ]);
  });
});

describe("resolvePathLinkTarget", () => {
  it("resolves relative paths against cwd", () => {
    expect(
      resolvePathLinkTarget(
        "src/components/ThreadTerminalDrawer.tsx:42:7",
        "/Users/julius/project",
      ),
    ).toBe("/Users/julius/project/src/components/ThreadTerminalDrawer.tsx:42:7");
  });

  it("keeps absolute paths unchanged", () => {
    expect(
      resolvePathLinkTarget("/Users/julius/project/src/main.ts:12", "/Users/julius/project"),
    ).toBe("/Users/julius/project/src/main.ts:12");
  });
});

describe("collectWrappedTerminalLinkLine", () => {
  it("reconstructs a wrapped line from any physical row", () => {
    const firstSegment = "see https://example.com/a";
    const secondSegment = "/bc?x=1";
    const lines = [
      createBufferLine("prompt> "),
      createBufferLine(firstSegment),
      createBufferLine(secondSegment, true),
      createBufferLine("done"),
    ];

    const fromFirstRow = collectWrappedTerminalLinkLine(2, (index) => lines[index]);
    const fromWrappedRow = collectWrappedTerminalLinkLine(3, (index) => lines[index]);

    expect(fromFirstRow).toEqual({
      text: `${firstSegment}${secondSegment}`,
      segments: [
        {
          bufferLineNumber: 2,
          text: firstSegment,
          startIndex: 0,
          endIndex: firstSegment.length,
        },
        {
          bufferLineNumber: 3,
          text: secondSegment,
          startIndex: firstSegment.length,
          endIndex: firstSegment.length + secondSegment.length,
        },
      ],
    });
    expect(fromWrappedRow).toEqual(fromFirstRow);
  });

  it("preserves trailing spaces on continued segments for downstream offsets", () => {
    const firstSegment = "prefix   ";
    const secondSegment = "https://example.com/path";
    const lines = [createBufferLine(firstSegment), createBufferLine(secondSegment, true)];

    const wrappedLine = collectWrappedTerminalLinkLine(2, (index) => lines[index]);

    expect(wrappedLine?.text).toBe(`${firstSegment}${secondSegment}`);
    expect(extractTerminalLinks(wrappedLine?.text ?? "")).toEqual([
      {
        kind: "url",
        text: secondSegment,
        start: firstSegment.length,
        end: firstSegment.length + secondSegment.length,
      },
    ]);
  });
});

describe("resolveWrappedTerminalLinkRange", () => {
  it("maps wrapped URL matches back to the correct buffer rows", () => {
    const prefix = "see ";
    const firstSegment = `${prefix}https://example.com/a`;
    const secondSegment = "/bc?x=1";
    const lines = [
      createBufferLine("prompt> "),
      createBufferLine(firstSegment),
      createBufferLine(secondSegment, true),
    ];
    const wrappedLine = collectWrappedTerminalLinkLine(2, (index) => lines[index]);

    expect(wrappedLine).not.toBeNull();
    if (!wrappedLine) {
      throw new Error("Expected wrapped terminal line to be present.");
    }

    const [match] = extractTerminalLinks(wrappedLine.text);
    expect(match).toEqual({
      kind: "url",
      text: "https://example.com/a/bc?x=1",
      start: prefix.length,
      end: firstSegment.length + secondSegment.length,
    });
    if (!match) {
      throw new Error("Expected wrapped URL match to be present.");
    }

    const range = resolveWrappedTerminalLinkRange(wrappedLine, match);

    expect(range).toEqual({
      start: { x: prefix.length + 1, y: 2 },
      end: { x: secondSegment.length, y: 3 },
    });
    expect(wrappedTerminalLinkRangeIntersectsBufferLine(range, 2)).toBe(true);
    expect(wrappedTerminalLinkRangeIntersectsBufferLine(range, 3)).toBe(true);
    expect(wrappedTerminalLinkRangeIntersectsBufferLine(range, 4)).toBe(false);
  });

  it("maps link columns using terminal cell widths for wide CJK and emoji prefixes", () => {
    const cjkLine = "界 /tmp/a.ts";
    const cjkWrapped = collectWrappedTerminalLinkLine(1, (index) =>
      index === 0 ? createBufferLine(cjkLine) : null,
    );
    expect(cjkWrapped).not.toBeNull();
    const [cjkMatch] = extractTerminalLinks(cjkLine);
    expect(resolveWrappedTerminalLinkRange(cjkWrapped!, cjkMatch!)).toEqual({
      start: { x: 4, y: 1 },
      end: { x: 12, y: 1 },
    });

    const emojiLine = "🚀 /tmp/a.ts";
    const emojiWrapped = collectWrappedTerminalLinkLine(1, (index) =>
      index === 0 ? createBufferLine(emojiLine) : null,
    );
    const [emojiMatch] = extractTerminalLinks(emojiLine);
    expect(resolveWrappedTerminalLinkRange(emojiWrapped!, emojiMatch!)).toEqual({
      start: { x: 4, y: 1 },
      end: { x: 12, y: 1 },
    });

    const wideEndLine = "/tmp/界";
    const wideEndWrapped = collectWrappedTerminalLinkLine(1, (index) =>
      index === 0 ? createBufferLine(wideEndLine) : null,
    );
    const [wideEndMatch] = extractTerminalLinks(wideEndLine);
    expect(resolveWrappedTerminalLinkRange(wideEndWrapped!, wideEndMatch!)).toEqual({
      start: { x: 1, y: 1 },
      end: { x: 7, y: 1 },
    });
  });

  it("uses xterm buffer cells directly when getCell is available", () => {
    const cells = [
      { getChars: () => "界", getWidth: () => 2 },
      { getChars: () => "", getWidth: () => 0 },
      { getChars: () => "", getWidth: () => 1 },
      ..."/tmp/a.ts".split("").map((ch) => ({ getChars: () => ch, getWidth: () => 1 })),
    ];
    const line: TerminalBufferLineLike = {
      isWrapped: false,
      length: cells.length,
      getCell: (x) => cells[x],
      translateToString: () => "界 /tmp/a.ts",
    };
    const wrapped = collectWrappedTerminalLinkLine(1, (index) => (index === 0 ? line : null));
    const [match] = extractTerminalLinks(wrapped!.text);
    expect(resolveWrappedTerminalLinkRange(wrapped!, match!)).toEqual({
      start: { x: 4, y: 1 },
      end: { x: 12, y: 1 },
    });
  });
});

describe("isTerminalLinkActivation", () => {
  it("requires cmd on macOS", () => {
    expect(
      isTerminalLinkActivation(
        {
          metaKey: true,
          ctrlKey: false,
        },
        "MacIntel",
      ),
    ).toBe(true);
    expect(
      isTerminalLinkActivation(
        {
          metaKey: false,
          ctrlKey: true,
        },
        "MacIntel",
      ),
    ).toBe(false);
  });

  it("requires ctrl on non-macOS", () => {
    expect(
      isTerminalLinkActivation(
        {
          metaKey: false,
          ctrlKey: true,
        },
        "Win32",
      ),
    ).toBe(true);
    expect(
      isTerminalLinkActivation(
        {
          metaKey: true,
          ctrlKey: false,
        },
        "Linux",
      ),
    ).toBe(false);
  });
});
