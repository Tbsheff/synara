import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";

import { cn } from "~/lib/utils";
import styles from "./ArcImageCompare.module.css";

export interface ArcImageCompareSide {
  readonly src: string;
  readonly label?: string | undefined;
  readonly alt?: string | undefined;
}

function isSafeImageSrc(src: string): boolean {
  const trimmed = src.trim();
  if (trimmed.startsWith("data:image/")) return true;
  if (trimmed.startsWith("https://") || trimmed.startsWith("http://")) return true;
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) return true;
  return false;
}

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

export function ArcImageCompare({
  before,
  after,
  initialPosition: initialPositionProp,
  className,
}: {
  readonly before: ArcImageCompareSide;
  readonly after: ArcImageCompareSide;
  readonly initialPosition?: number;
  readonly className?: string;
}) {
  const initialPosition = initialPositionProp ?? 50;
  const rootRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState(() => clamp(initialPosition, 0, 100));
  const draggingRef = useRef(false);

  const safeBefore = isSafeImageSrc(before.src);
  const safeAfter = isSafeImageSrc(after.src);

  if (!safeBefore || !safeAfter) {
    return (
      <div className={cn(styles.root, className)}>
        <div className={styles.fallback}>Image comparison source is unavailable.</div>
      </div>
    );
  }

  const updateFromClientX = (clientX: number) => {
    const rect = rootRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    setPosition(clamp(((clientX - rect.left) / rect.width) * 100, 0, 100));
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    draggingRef.current = true;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    updateFromClientX(event.clientX);
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    updateFromClientX(event.clientX);
  };

  const onPointerUp = () => {
    draggingRef.current = false;
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? 10 : 2;
    switch (event.key) {
      case "ArrowLeft":
        event.preventDefault();
        setPosition((previous) => clamp(previous - step, 0, 100));
        break;
      case "ArrowRight":
        event.preventDefault();
        setPosition((previous) => clamp(previous + step, 0, 100));
        break;
      case "Home":
        event.preventDefault();
        setPosition(0);
        break;
      case "End":
        event.preventDefault();
        setPosition(100);
        break;
    }
  };

  return (
    <div
      ref={rootRef}
      className={cn(styles.root, className)}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    >
      <img
        src={after.src}
        alt={after.alt ?? after.label ?? "After"}
        className={styles.img}
        draggable={false}
      />
      <div
        className={styles.beforeOverlay}
        style={{ clipPath: `inset(0 ${(100 - position).toFixed(2)}% 0 0)` }}
      >
        <img
          src={before.src}
          alt={before.alt ?? before.label ?? "Before"}
          className={styles.img}
          draggable={false}
        />
      </div>
      <div className={styles.divider} style={{ left: `${position}%` }} aria-hidden="true" />
      <div
        role="slider"
        tabIndex={0}
        className={styles.handle}
        style={{ left: `${position}%` }}
        aria-label="Compare before and after"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(position)}
        aria-valuetext={`${Math.round(position)}%`}
        onKeyDown={onKeyDown}
      >
        <svg
          width="14"
          height="14"
          viewBox="0 0 14 14"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          aria-hidden="true"
        >
          <path
            d="M4.5 3.5L1.5 7L4.5 10.5M9.5 3.5L12.5 7L9.5 10.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </div>
      {before.label ? (
        <span className={cn(styles.badge, styles.badgeBefore)}>{before.label}</span>
      ) : null}
      {after.label ? (
        <span className={cn(styles.badge, styles.badgeAfter)}>{after.label}</span>
      ) : null}
    </div>
  );
}
