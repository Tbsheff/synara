import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useState } from "react";

import { cn } from "~/lib/utils";
import { motionTokens } from "./motion-tokens";
import { useCopyFeedback, type CopyFeedbackState } from "./use-copy-feedback";
import styles from "./ArcCopyButton.module.css";

export interface ArcCopyButtonProps {
  readonly value: string;
  readonly label?: string;
  readonly copiedLabel?: string;
  readonly className?: string;
  readonly iconOnly?: boolean;
  readonly size?: number;
  readonly disabled?: boolean;
  readonly onCopied?: () => void;
}

const EASE = [...motionTokens.ease.standard] as [number, number, number, number];
const INSTANT = { duration: 0 } as const;
const ICON_MOTION = {
  initial: { opacity: 0, scale: 0.25, filter: "blur(4px)" },
  animate: { opacity: 1, scale: 1, filter: "blur(0px)" },
  exit: {
    opacity: 0,
    scale: 0.25,
    filter: "blur(4px)",
    transition: { duration: motionTokens.duration.instant, ease: EASE },
  },
  transition: { type: "spring" as const, duration: 0.3, bounce: 0 },
};
const ICON_REDUCED = {
  initial: { opacity: 0 },
  animate: { opacity: 1 },
  exit: { opacity: 0, transition: INSTANT },
  transition: INSTANT,
};

function CopyOutlineIcon({ size }: { readonly size: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="9" y="9" width="12" height="12" rx="2.5" />
      <path d="M5 15c-1.1 0-2-.9-2-2V5c0-1.1.9-2 2-2h8c1.1 0 2 .9 2 2" />
    </svg>
  );
}

function CopyGlyph({
  state,
  pulse,
  size,
  reduced,
}: {
  readonly state: CopyFeedbackState;
  readonly pulse: number;
  readonly size: number;
  readonly reduced: boolean;
}) {
  const motionProps = reduced ? ICON_REDUCED : ICON_MOTION;
  const key = state === "copied" ? `copied-${pulse}` : state;
  return (
    <span
      className={styles.glyph}
      style={{ width: size, height: size }}
      data-state={state}
      aria-hidden="true"
    >
      <AnimatePresence initial={false}>
        <motion.span key={key} className={styles.glyphLayer} {...motionProps}>
          {state === "copied" ? (
            <svg
              width={size}
              height={size}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <motion.path
                d="M5 12.5l4.5 4.5L19 7.5"
                initial={reduced ? false : { pathLength: 0 }}
                animate={{ pathLength: 1 }}
                transition={
                  reduced
                    ? INSTANT
                    : { duration: motionTokens.duration.standard, ease: EASE, delay: 0.05 }
                }
              />
            </svg>
          ) : state === "error" ? (
            <svg
              width={size}
              height={size}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <circle cx="12" cy="12" r="9" />
              <path d="M12 7.5v5" />
              <path d="M12 16.2h.01" />
            </svg>
          ) : (
            <CopyOutlineIcon size={size} />
          )}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

export function ArcCopyButton({
  value,
  label: labelProp,
  copiedLabel,
  className,
  iconOnly: iconOnlyProp,
  size: sizeProp,
  disabled,
  onCopied,
}: ArcCopyButtonProps) {
  const label = labelProp ?? "Copy";
  const iconOnly = iconOnlyProp ?? true;
  const size = sizeProp ?? 14;
  const { state, copy } = useCopyFeedback(1800);
  const reduced = useReducedMotion() ?? false;
  const [pulse, setPulse] = useState(0);

  async function handleCopy() {
    if (await copy(value)) {
      setPulse((count) => count + 1);
      onCopied?.();
    }
  }

  const tooltipText = state === "copied" ? (copiedLabel ?? "Copied") : label;

  return (
    <>
      <motion.button
        type="button"
        className={cn(styles.button, iconOnly && styles.iconOnly, className)}
        onClick={() => void handleCopy()}
        aria-label={label}
        title={tooltipText}
        data-copy-state={state}
        {...(disabled !== undefined ? { disabled } : {})}
        {...(disabled || reduced ? {} : { whileTap: { scale: 0.96 } })}
        transition={motionTokens.spring.snappy}
      >
        <CopyGlyph state={state} pulse={pulse} size={size} reduced={reduced} />
        {!iconOnly ? <span>{tooltipText}</span> : null}
      </motion.button>
      <span className={styles.srOnly} role="status" aria-live="polite">
        {state === "idle"
          ? ""
          : state === "error"
            ? `${label}: Could not copy`
            : `${label}: Copied`}
      </span>
    </>
  );
}
