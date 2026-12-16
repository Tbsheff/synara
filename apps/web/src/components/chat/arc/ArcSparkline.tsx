import type { InlineVisualTone } from "@synara/contracts";
import { useId, useMemo, useRef, useState, type CSSProperties, type PointerEvent } from "react";

import { cn } from "~/lib/utils";
import { toneColor } from "../InlineVisualSurface";
import styles from "./ArcSparkline.module.css";

export interface ArcSparklineProps {
  readonly data: ReadonlyArray<number>;
  readonly label: string;
  readonly tone?: InlineVisualTone | undefined;
  readonly height?: number;
  readonly className?: string;
}

type Point = readonly [number, number];
const WIDTH = 120;
const INSET = 3;

function monotoneCurve(data: ReadonlyArray<number>): Point[] {
  const safe = data.length >= 2 ? data : [data[0] ?? 0, data[0] ?? 0];
  const min = Math.min(...safe);
  const span = Math.max(...safe) - min;
  const ys = safe.map((value) => (span > 0 ? (value - min) / span : 0.5));
  const last = ys.length - 1;
  const step = 1 / last;
  const slopes = ys.slice(1).map((y, index) => (y - ys[index]!) / step);
  const tangents = ys.map((_, index) => {
    if (index === 0 || index === last) return slopes[0] ?? 0;
    const prev = slopes[index - 1]!;
    const next = slopes[index]!;
    return (
      (Math.sign(prev) + Math.sign(next)) *
        Math.min(Math.abs(prev), Math.abs(next), Math.abs(prev + next) / 4) || 0
    );
  });
  if (last > 1) {
    tangents[0] = (3 * slopes[0]! - tangents[1]!) / 2;
    tangents[last] = (3 * slopes[last - 1]! - tangents[last - 1]!) / 2;
  }
  const samples = Math.max(1, Math.min(10, Math.round(72 / last)));
  const points: Point[] = [];
  for (let index = 0; index < last; index += 1) {
    for (let sample = 0; sample < samples; sample += 1) {
      const t = sample / samples;
      const t2 = t * t;
      const t3 = t2 * t;
      const y =
        (2 * t3 - 3 * t2 + 1) * ys[index]! +
        (t3 - 2 * t2 + t) * step * tangents[index]! +
        (3 * t2 - 2 * t3) * ys[index + 1]! +
        (t3 - t2) * step * tangents[index + 1]!;
      points.push([(index + t) * step, Math.min(1, Math.max(0, y))]);
    }
  }
  points.push([1, ys[last]!]);
  return points;
}

export function ArcSparkline({
  data,
  label,
  tone,
  height: heightProp,
  className,
}: ArcSparklineProps) {
  const height = heightProp ?? 26;
  const uid = `spark-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const svgRef = useRef<SVGSVGElement>(null);
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);

  const color = toneColor(tone) ?? "var(--chart-accent)";
  const geometry = useMemo(() => {
    const safe = data.length >= 2 ? data : [data[0] ?? 0, data[0] ?? 0];
    const min = Math.min(...safe);
    const span = Math.max(...safe) - min;
    const toY = (norm: number) => INSET + (1 - norm) * (height - INSET * 2);
    const curve = monotoneCurve(safe);
    const linePath = `M${curve.map(([x, y]) => `${(x * WIDTH).toFixed(2)},${toY(y).toFixed(2)}`).join("L")}`;
    const areaPath = `${linePath}L${WIDTH},${height}L0,${height}Z`;
    const points = safe.map((value, index) => ({
      x: (index / (safe.length - 1)) * WIDTH,
      y: toY(span > 0 ? (value - min) / span : 0.5),
      value,
    }));
    return { linePath, areaPath, points };
  }, [data, height]);

  const activePoint = hoverIndex !== null ? geometry.points[hoverIndex] : null;
  const lastPoint = geometry.points[geometry.points.length - 1];

  const onPointerMove = (event: PointerEvent<SVGSVGElement>) => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || geometry.points.length < 2) return;
    const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
    setHoverIndex(Math.round(ratio * (geometry.points.length - 1)));
  };

  return (
    <span
      className={cn(styles.root, className)}
      style={{ "--spark-color": color } as CSSProperties}
    >
      <svg
        ref={svgRef}
        className={styles.svg}
        viewBox={`0 0 ${WIDTH} ${height}`}
        height={height}
        preserveAspectRatio="none"
        role="img"
        aria-label={`${label} trend`}
        onPointerMove={onPointerMove}
        onPointerLeave={() => setHoverIndex(null)}
      >
        <defs>
          <linearGradient id={uid} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity={0.18} />
            <stop offset="100%" stopColor={color} stopOpacity={0} />
          </linearGradient>
        </defs>
        <path className={styles.area} d={geometry.areaPath} fill={`url(#${uid})`} />
        <path className={styles.line} d={geometry.linePath} vectorEffect="non-scaling-stroke" />
        {activePoint ? (
          <>
            <line
              className={styles.crosshair}
              x1={activePoint.x}
              x2={activePoint.x}
              y1={0}
              y2={height}
            />
            <circle className={styles.dot} cx={activePoint.x} cy={activePoint.y} r={3} />
          </>
        ) : lastPoint ? (
          <circle className={styles.dot} cx={lastPoint.x} cy={lastPoint.y} r={2.25} />
        ) : null}
      </svg>
    </span>
  );
}
