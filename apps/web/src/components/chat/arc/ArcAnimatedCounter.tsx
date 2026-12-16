import {
  AnimatePresence,
  animate,
  motion,
  useMotionValue,
  useReducedMotion,
  useTransform,
  type MotionValue,
} from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";

import { cn } from "~/lib/utils";
import { motionTokens } from "./motion-tokens";
import styles from "./ArcAnimatedCounter.module.css";

export interface ArcAnimatedCounterProps {
  readonly value: number;
  readonly prefix?: string | undefined;
  readonly suffix?: string | undefined;
  readonly decimals?: number | undefined;
  readonly locale?: string | undefined;
  readonly className?: string | undefined;
}

type CounterPart =
  | { readonly key: string; readonly digit: number }
  | { readonly key: string; readonly text: string };

const DIGITS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] as const;
const PRESENCE = {
  initial: { width: 0, opacity: 0 },
  animate: { width: "auto", opacity: 1 },
  exit: { width: 0, opacity: 0 },
};

function partsFor(value: number, decimals: number | undefined, locale: string): CounterPart[] {
  if (!Number.isFinite(value)) return [{ key: "nan", text: "—" }];
  const maximum = decimals ?? (Number.isInteger(value) ? 0 : Math.abs(value) < 1 ? 4 : 2);
  const minimum = decimals ?? 0;
  const parts = new Intl.NumberFormat(locale, {
    minimumFractionDigits: minimum,
    maximumFractionDigits: maximum,
    numberingSystem: "latn",
  }).formatToParts(value);
  let place = parts.reduce(
    (count, part) => count + (part.type === "integer" ? part.value.length : 0),
    0,
  );
  let fraction = 0;
  return parts.flatMap((part, index): CounterPart[] => {
    if (part.type === "integer") {
      return [...part.value].map((char) => ({ key: `i${--place}`, digit: Number(char) }));
    }
    if (part.type === "fraction") {
      return [...part.value].map((char) => ({ key: `f${fraction++}`, digit: Number(char) }));
    }
    return [
      {
        key:
          part.type === "group"
            ? `g${place}`
            : part.type === "decimal"
              ? "d"
              : `${part.type}${index}`,
        text: part.value,
      },
    ];
  });
}

function DigitGlyph({
  position,
  digit,
}: {
  readonly position: MotionValue<number>;
  readonly digit: number;
}) {
  const offset = useTransform(position, (current) => ((((digit - current) % 10) + 15) % 10) - 5);
  const y = useTransform(offset, (current) => `${current}em`);
  const opacity = useTransform(offset, (current) => Math.max(0, 1 - Math.abs(current)));
  const visibility = useTransform(offset, (current) =>
    Math.abs(current) >= 1 ? "hidden" : "visible",
  );
  return (
    <motion.span className={styles.glyph} style={{ y, opacity, visibility }}>
      {digit}
    </motion.span>
  );
}

function DigitColumn({
  digit,
  direction,
  reduceMotion,
}: {
  readonly digit: number;
  readonly direction: number;
  readonly reduceMotion: boolean;
}) {
  const position = useMotionValue(digit);
  const wheelRef = useRef({ digit, target: digit });

  useEffect(() => {
    const state = wheelRef.current;
    if (state.digit === digit) return;
    const step =
      direction < 0 ? -((state.digit - digit + 10) % 10) : (digit - state.digit + 10) % 10;
    state.target += step;
    state.digit = digit;
    if (reduceMotion) {
      position.jump(state.target);
      return;
    }
    const controls = animate(position, state.target, motionTokens.spring.smooth);
    return () => controls.stop();
  }, [digit, direction, position, reduceMotion]);

  return (
    <motion.span
      className={styles.column}
      {...PRESENCE}
      transition={reduceMotion ? { duration: 0 } : motionTokens.spring.morph}
    >
      <span className={styles.sizer}>0</span>
      {DIGITS.map((item) => (
        <DigitGlyph key={item} position={position} digit={item} />
      ))}
    </motion.span>
  );
}

export function ArcAnimatedCounter({
  value,
  prefix: prefixProp,
  suffix: suffixProp,
  decimals,
  locale: localeProp,
  className,
}: ArcAnimatedCounterProps) {
  const prefix = prefixProp ?? "";
  const suffix = suffixProp ?? "";
  const locale = localeProp ?? "en-US";
  const reduceMotion = useReducedMotion() ?? false;
  const [tracked, setTracked] = useState({ value, direction: 1 });
  let direction = tracked.direction;
  if (!Object.is(tracked.value, value)) {
    direction =
      Number.isFinite(value) && Number.isFinite(tracked.value)
        ? value > tracked.value
          ? 1
          : -1
        : tracked.direction;
    setTracked({ value, direction });
  }

  const parts = useMemo(() => partsFor(value, decimals, locale), [value, decimals, locale]);
  const text = `${prefix}${parts.map((part) => ("text" in part ? part.text : part.digit)).join("")}${suffix}`;

  return (
    <span className={cn(styles.counter, className)}>
      <span className={styles.srOnly}>{text}</span>
      <span className={styles.value} aria-hidden="true">
        {prefix ? <span className={styles.symbol}>{prefix}</span> : null}
        <AnimatePresence initial={false}>
          {parts.map((part) =>
            "digit" in part ? (
              <DigitColumn
                key={part.key}
                digit={part.digit}
                direction={direction}
                reduceMotion={reduceMotion}
              />
            ) : (
              <motion.span
                key={part.key}
                className={styles.symbol}
                {...PRESENCE}
                transition={reduceMotion ? { duration: 0 } : motionTokens.spring.morph}
              >
                {part.text}
              </motion.span>
            ),
          )}
        </AnimatePresence>
        {suffix ? <span className={styles.symbol}>{suffix}</span> : null}
      </span>
    </span>
  );
}
