import { defineConfig } from "react-doctor/api";

export default defineConfig({
  rootDir: "apps/web",
  blocking: "error",
  supplyChain: { enabled: false },
  rules: {
    // TypeScript and root oxlint check real redeclarations; oxlint 1.81's eslint/no-redeclare flags Effect Schema's companion `const X = Schema...; type X = typeof X.Type` pattern.
    "eslint/no-redeclare": "off",
  },
  ignore: {
    files: [
      "**/*.test.ts",
      "**/*.test.tsx",
      "**/*.browser.ts",
      "**/*.browser.tsx",
      "e2e/**",
      "src/routeTree.gen.ts",
    ],
    overrides: [
      {
        // Safari/VoiceOver drops implicit table semantics when responsive CSS switches table elements to block/flex/grid.
        files: ["src/components/chat/InlineVisualTable.tsx"],
        rules: ["jsx-a11y/no-redundant-roles"],
      },
      {
        // role="application" canvas viewport, keyboard-scrubbable charts, and scrollable error region intentionally use tabIndex={0} for keyboard access.
        files: [
          "src/components/MermaidDiagramViewer.tsx",
          "src/components/canvas/editor/CanvasViewport.tsx",
          "src/components/chat/InlineVisualCharts.tsx",
          "src/components/chat/ThreadErrorBanner.tsx",
        ],
        rules: ["jsx-a11y/no-noninteractive-tabindex"],
      },
      {
        files: ["src/components/chat/MessagesTimeline.tsx"],
        rules: ["react-hooks-js/refs"],
      },
    ],
  },
});
