import { describeHotPathCompilation, type HotPathModule } from "../../test/hotPathCompiler";

const INLINE_VISUAL_MODULES: readonly HotPathModule[] = [
  { relativePath: "InlineVisualBlocks.tsx", allowedBailoutReasons: [] },
  { relativePath: "InlineVisualDiagram.tsx", allowedBailoutReasons: [] },
  { relativePath: "InlineVisualTable.tsx", allowedBailoutReasons: [] },
  { relativePath: "InlineVisualCharts.tsx", allowedBailoutReasons: [] },
  { relativePath: "InlineVisualCalculator.tsx", allowedBailoutReasons: [] },
  { relativePath: "InlineVisualControls.tsx", allowedBailoutReasons: [] },
  { relativePath: "InlineVisualSurface.tsx", allowedBailoutReasons: [] },
  { relativePath: "StreamingInlineVisual.tsx", allowedBailoutReasons: [] },
  { relativePath: "arc/ArcActivityHeatmap.tsx", allowedBailoutReasons: [] },
  { relativePath: "arc/ArcAlert.tsx", allowedBailoutReasons: [] },
  { relativePath: "arc/ArcAnimatedCounter.tsx", allowedBailoutReasons: [] },
  { relativePath: "arc/ArcBarChart.tsx", allowedBailoutReasons: [] },
  { relativePath: "arc/ArcComparisonTable.tsx", allowedBailoutReasons: [] },
  { relativePath: "arc/ArcCopyButton.tsx", allowedBailoutReasons: [] },
  { relativePath: "arc/ArcDonutChart.tsx", allowedBailoutReasons: [] },
  { relativePath: "arc/ArcGauge.tsx", allowedBailoutReasons: [] },
  { relativePath: "arc/ArcImageCompare.tsx", allowedBailoutReasons: [] },
  { relativePath: "arc/ArcJsonViewer.tsx", allowedBailoutReasons: [] },
  { relativePath: "arc/ArcLineChart.tsx", allowedBailoutReasons: [] },
  { relativePath: "arc/ArcMetricStrip.tsx", allowedBailoutReasons: [] },
  { relativePath: "arc/ArcRadioCards.tsx", allowedBailoutReasons: [] },
  { relativePath: "arc/ArcScrubInput.tsx", allowedBailoutReasons: [] },
  { relativePath: "arc/ArcSlopeChart.tsx", allowedBailoutReasons: [] },
  { relativePath: "arc/ArcSparkline.tsx", allowedBailoutReasons: [] },
  { relativePath: "arc/ArcTabs.tsx", allowedBailoutReasons: [] },
  { relativePath: "arc/ArcTextShimmer.tsx", allowedBailoutReasons: [] },
  { relativePath: "arc/ArcTimeline.tsx", allowedBailoutReasons: [] },
  { relativePath: "arc/ArcTreeTable.tsx", allowedBailoutReasons: [] },
];

describeHotPathCompilation(import.meta.dirname, INLINE_VISUAL_MODULES);
