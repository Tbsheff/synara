import type { InlineVisualTone } from "@synara/contracts";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";

import { RotateCcwIcon } from "~/lib/icons";
import { Button } from "../ui/button";
import { cn } from "~/lib/utils";

export function InlineVisualReset({
  modified,
  label,
  onReset,
}: {
  readonly modified: boolean;
  readonly label?: string | undefined;
  readonly onReset: () => void;
}) {
  return (
    <Button
      type="button"
      size="icon-sm"
      variant="ghost"
      className="inline-visual-press size-9 shrink-0 rounded-full text-muted-foreground"
      aria-label={label ? `Reset ${label}` : "Reset"}
      title={label ? `Reset ${label}` : "Reset"}
      disabled={!modified}
      onClick={onReset}
    >
      <RotateCcwIcon aria-hidden className="size-4" />
    </Button>
  );
}

export function InlineVisualSurface({
  title,
  aside,
  card: cardProp,
  highlighted: highlightedProp,
  className,
  style,
  children,
}: {
  readonly title?: string | undefined;
  readonly aside?: ReactNode;
  readonly card?: boolean;
  readonly highlighted?: boolean;
  readonly className?: string;
  readonly style?: CSSProperties;
  readonly children: ReactNode;
}) {
  const card = cardProp ?? false;
  const highlighted = highlightedProp ?? false;
  return (
    <section
      style={style}
      className={cn(
        "min-w-0",
        card &&
          cn(
            "rounded-xl px-4 py-3.5 transition-colors duration-150",
            highlighted ? "inline-visual-card-accent" : "inline-visual-card",
          ),
        className,
      )}
    >
      {title !== undefined || aside ? (
        <header className="mb-2.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5">
          {title !== undefined ? (
            <h4 className="m-0 min-w-0 text-chat-sm font-semibold tracking-[-0.01em] text-balance text-foreground">
              {title}
            </h4>
          ) : (
            <span />
          )}
          {aside}
        </header>
      ) : null}
      {children}
    </section>
  );
}

interface ScrollFadeState {
  readonly left: boolean;
  readonly right: boolean;
}

const NO_SCROLL_FADE: ScrollFadeState = { left: false, right: false };

export function InlineVisualScrollArea({
  className,
  scrollClassName,
  fadeSurface: fadeSurfaceProp,
  onOverflowChange,
  children,
}: {
  readonly className?: string;
  readonly scrollClassName?: string;
  readonly fadeSurface?: string;
  readonly onOverflowChange?: (overflows: boolean) => void;
  readonly children: ReactNode;
}) {
  const fadeSurface = fadeSurfaceProp ?? "var(--background)";
  const scrollRef = useRef<HTMLDivElement>(null);
  const [fade, setFade] = useState<ScrollFadeState>(NO_SCROLL_FADE);

  const measure = useCallback(() => {
    const el = scrollRef.current;
    if (el === null) return;
    const maxScroll = el.scrollWidth - el.clientWidth;
    const overflows = maxScroll > 2;
    const left = overflows && el.scrollLeft > 2;
    const right = overflows && el.scrollLeft < maxScroll - 2;
    setFade((previous) =>
      previous.left === left && previous.right === right ? previous : { left, right },
    );
    onOverflowChange?.(overflows);
  }, [onOverflowChange]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el === null) return;
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    const firstChild = el.firstElementChild;
    if (firstChild) observer.observe(firstChild);
    el.addEventListener("scroll", measure, { passive: true });
    return () => {
      observer.disconnect();
      el.removeEventListener("scroll", measure);
    };
  }, [measure]);

  return (
    <div className={cn("relative min-w-0 [contain:layout_style]", className)}>
      <div ref={scrollRef} className={cn("overflow-x-auto overscroll-x-contain", scrollClassName)}>
        {children}
      </div>
      <div
        aria-hidden
        className={cn(
          "pointer-events-none absolute inset-y-0 left-0 w-7 transition-opacity duration-150 motion-reduce:transition-none",
          fade.left ? "opacity-100" : "opacity-0",
        )}
        style={{ background: `linear-gradient(to right, ${fadeSurface}, transparent)` }}
      />
      <div
        aria-hidden
        className={cn(
          "pointer-events-none absolute inset-y-0 right-0 w-7 transition-opacity duration-150 motion-reduce:transition-none",
          fade.right ? "opacity-100" : "opacity-0",
        )}
        style={{ background: `linear-gradient(to left, ${fadeSurface}, transparent)` }}
      />
    </div>
  );
}

export function seriesColor(index: number): string {
  return `var(--series-${(index % 6) + 1})`;
}

export function SeriesSwatch({ index }: { readonly index: number }) {
  return (
    <span
      aria-hidden
      className="inline-block size-2 shrink-0 rounded-full"
      style={{ background: seriesColor(index) }}
    />
  );
}

export function toneColor(tone: InlineVisualTone | "info" | undefined): string | undefined {
  switch (tone) {
    case "accent":
    case "info":
      return "var(--chart-accent)";
    case "success":
      return "var(--success)";
    case "warning":
      return "var(--warning)";
    case "danger":
      return "var(--destructive)";
    default:
      return undefined;
  }
}

export function toneSurfaceTint(tone: InlineVisualTone | "info" | undefined, percent = 9): string {
  const color = toneColor(tone);
  return color ? `color-mix(in srgb, ${color} ${percent}%, var(--background))` : "var(--surface)";
}

export function toneBorderTint(tone: InlineVisualTone | "info" | undefined, percent = 34): string {
  const color = toneColor(tone);
  return color ? `color-mix(in srgb, ${color} ${percent}%, transparent)` : "var(--rule)";
}

export function toneTextClassName(tone: InlineVisualTone | undefined): string {
  switch (tone) {
    case "accent":
      return "text-[color:color-mix(in_srgb,var(--chart-accent)_82%,var(--foreground))]";
    case "success":
      return "text-[color:color-mix(in_srgb,var(--success)_78%,var(--foreground))]";
    case "warning":
      return "text-[color:color-mix(in_srgb,var(--warning)_68%,var(--foreground))]";
    case "danger":
      return "text-[color:color-mix(in_srgb,var(--destructive)_82%,var(--foreground))]";
    default:
      return "text-muted-foreground";
  }
}
