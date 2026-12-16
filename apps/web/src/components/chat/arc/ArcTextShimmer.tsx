import {
  animate,
  motion,
  useInView,
  useMotionValue,
  usePageInView,
  useReducedMotion,
  useTransform,
  type AnimationPlaybackControls,
} from "motion/react";
import { useEffect, useRef } from "react";

import { cn } from "~/lib/utils";
import { motionTokens } from "./motion-tokens";
import styles from "./ArcTextShimmer.module.css";

const BAND = 2.2;
const FALLOFF = [
  [-1, 0],
  [-0.5, 0.5],
  [-0.2, 0.9],
  [0, 1],
  [0.2, 0.9],
  [0.5, 0.5],
  [1, 0],
] as const;

const pct = (value: number) => `${(value * 100).toFixed(1)}%`;

function shimmerImage(t: number, settle: number): string {
  const base = `color-mix(in srgb, var(--ts-highlight) ${pct(settle)}, var(--ts-base))`;
  const stops = FALLOFF.map(
    ([offset, strength]) =>
      `color-mix(in srgb, var(--ts-highlight) ${pct(strength)}, ${base}) calc(${(t * 100).toFixed(2)}% + ${((2 * t - 1 + offset) * BAND).toFixed(3)}em)`,
  );
  return `linear-gradient(90deg, ${base}, ${stops.join(", ")}, ${base})`;
}

export interface ArcTextShimmerProps {
  readonly children: string;
  readonly active?: boolean;
  readonly duration?: number;
  readonly className?: string;
}

export function ArcTextShimmer({
  children,
  active: activeProp,
  duration: durationProp,
  className,
}: ArcTextShimmerProps) {
  const active = activeProp ?? true;
  const duration = durationProp ?? 1.8;
  const ref = useRef<HTMLSpanElement>(null);
  const reduced = useReducedMotion() ?? false;
  const inView = useInView(ref, { margin: "64px" });
  const pageVisible = usePageInView();
  const sweep = useMotionValue(0);
  const settle = useMotionValue(active ? 0 : 1);
  const backgroundImage = useTransform(() => shimmerImage(sweep.get(), settle.get()));
  const running = active && !reduced && inView && pageVisible;

  useEffect(() => {
    if (reduced) sweep.jump(0);
    if (!running) return;
    let controls: AnimationPlaybackControls | undefined;
    const pass = (delay: number) => {
      if (sweep.get() >= 1) sweep.jump(0);
      controls = animate(sweep, 1, {
        duration: duration * (1 - sweep.get()),
        delay,
        ease: "linear",
        onComplete: () => pass(duration * 0.32),
      });
    };
    pass(sweep.get() > 0 ? 0 : 0.12);
    return () => controls?.stop();
  }, [running, reduced, duration, sweep]);

  useEffect(() => {
    if (active) {
      const dim = animate(settle, 0, {
        duration: reduced ? 0 : motionTokens.duration.standard,
        ease: [...motionTokens.ease.standard],
      });
      return () => dim.stop();
    }
    const t = sweep.get();
    const glide =
      !reduced && t > 0 && t < 1
        ? animate(sweep, 1, {
            duration: Math.min(0.42, duration * (1 - t) * 0.5),
            ease: [...motionTokens.ease.enter],
          })
        : undefined;
    const solid = animate(settle, 1, {
      duration: reduced ? motionTokens.duration.instant : 0.36,
      ease: [...motionTokens.ease.standard],
    });
    return () => {
      glide?.stop();
      solid.stop();
    };
  }, [active, reduced, duration, sweep, settle]);

  return (
    <span
      ref={ref}
      className={cn(styles.shimmer, className)}
      data-state={active ? "active" : "idle"}
      aria-busy={active || undefined}
    >
      <motion.span className={styles.label} style={{ backgroundImage }}>
        {children}
      </motion.span>
    </span>
  );
}
