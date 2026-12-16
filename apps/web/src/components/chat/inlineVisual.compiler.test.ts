import { describeHotPathCompilation, type HotPathModule } from "../../test/hotPathCompiler";

const INLINE_VISUAL_MODULES: readonly HotPathModule[] = [
  { relativePath: "InlineVisualBlocks.tsx", allowedBailoutReasons: [] },
  { relativePath: "InlineVisualDiagram.tsx", allowedBailoutReasons: [] },
  { relativePath: "InlineVisualTable.tsx", allowedBailoutReasons: [] },
  { relativePath: "InlineVisualCharts.tsx", allowedBailoutReasons: [] },
  { relativePath: "InlineVisualCalculator.tsx", allowedBailoutReasons: [] },
  { relativePath: "InlineVisualSurface.tsx", allowedBailoutReasons: [] },
  { relativePath: "StreamingInlineVisual.tsx", allowedBailoutReasons: [] },
];

describeHotPathCompilation(import.meta.dirname, INLINE_VISUAL_MODULES);
