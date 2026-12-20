import type { InlineVisualBlock } from "@synara/contracts";
import { compileInlineVisualFormula } from "@synara/shared/inlineVisualFormula";
import { useMemo } from "react";

import { useTranslation } from "~/i18n";
import { cn } from "~/lib/utils";
import { ArcAnimatedCounter } from "./arc/ArcAnimatedCounter";
import { ArcRulerSlider, ArcScrubInput } from "./arc/ArcScrubInput";
import { useInlineVisualState } from "./inlineVisualBlocks.logic";
import { InlineVisualSurface } from "./InlineVisualSurface";

type CalculatorBlock = Extract<InlineVisualBlock, { type: "calculator" }>;

export function InlineVisualCalculator({
  block,
  stateKey,
}: {
  readonly block: CalculatorBlock;
  readonly stateKey: string;
}) {
  const { t, formatLocale } = useTranslation();

  const [edits, setEdits] = useInlineVisualState<Readonly<Record<string, number>>>(
    stateKey,
    () => ({}),
  );
  const values = useMemo(
    () =>
      Object.fromEntries(
        block.inputs.map((input) => [
          input.id,
          Object.prototype.hasOwnProperty.call(edits, input.id) ? edits[input.id]! : input.value,
        ]),
      ),
    [block.inputs, edits],
  );
  const isModified = block.inputs.some(
    (input) =>
      Object.prototype.hasOwnProperty.call(edits, input.id) && edits[input.id] !== input.value,
  );

  const formulas = useMemo(() => {
    const ids = new Set(block.inputs.map((input) => input.id));
    return block.outputs.map((output) => {
      const compiled = compileInlineVisualFormula(output.formula, ids);
      if (output.id !== undefined) ids.add(output.id);
      return compiled.ok ? compiled.formula : null;
    });
  }, [block]);

  const results: number[] = [];
  const scope: Record<string, number> = { ...values };
  block.outputs.forEach((output, index) => {
    const result = formulas[index]?.evaluate(scope) ?? Number.NaN;
    results.push(result);
    if (output.id !== undefined) scope[output.id] = result;
  });

  const setValue = (id: string, value: number) =>
    setEdits((previous) => ({ ...previous, [id]: value }));

  return (
    <InlineVisualSurface
      title={block.title}
      aside={
        isModified ? (
          <span className="flex items-center gap-2 text-ui-xs whitespace-nowrap text-muted-foreground">
            <span aria-live="polite">Modified</span>
            <button
              type="button"
              onClick={() => setEdits({})}
              className="inline-visual-press inline-visual-hit-target cursor-pointer rounded-md px-2 py-0.5 font-medium text-foreground hover:bg-[var(--visual-surface-hover)] focus-visible:outline-2 focus-visible:outline-[var(--ring)]"
            >
              Reset
            </button>
          </span>
        ) : null
      }
    >
      <div
        className={cn(
          "grid gap-x-6 gap-y-4",
          block.outputs.length > 0 && "@lg/visual:grid-cols-[minmax(0,1fr)_minmax(0,0.82fr)]",
        )}
      >
        <div className="flex min-w-0 flex-col gap-3.5">
          {block.inputs.map((input) => {
            const value = values[input.id] ?? input.value;
            const bounded = input.min !== undefined && input.max !== undefined;
            const ariaLabel = t("common:symbol6", {
              value0: input.label,
              value1: input.unit ? ` (${input.unit})` : "",
            });
            return bounded ? (
              <ArcRulerSlider
                key={input.id}
                label={input.label}
                ariaLabel={ariaLabel}
                value={value}
                min={input.min!}
                max={input.max!}
                step={input.step ?? defaultStep(input.min!, input.max!)}
                unit={input.unit}
                onChange={(next) => setValue(input.id, next)}
              />
            ) : (
              <ArcScrubInput
                key={input.id}
                label={input.label}
                ariaLabel={ariaLabel}
                value={value}
                min={input.min}
                max={input.max}
                step={input.step ?? 1}
                unit={input.unit}
                onChange={(next) => setValue(input.id, next)}
              />
            );
          })}
        </div>
        {block.outputs.length > 0 ? (
          <dl className="m-0 flex min-w-0 flex-col justify-center gap-2.5 border-t border-[var(--rule)] pt-3 @lg/visual:border-t-0 @lg/visual:border-s @lg/visual:ps-5 @lg/visual:pt-0">
            {block.outputs.map((output, index) => {
              const result = results[index] ?? Number.NaN;
              const unitSuffix = output.unit ? (output.unit === "%" ? "%" : ` ${output.unit}`) : "";
              return (
                <div
                  key={`${output.label}:${index}`}
                  className={cn(
                    "flex min-w-0 items-baseline justify-between gap-3",
                    index > 0 && "border-t border-[var(--rule)] pt-2.5",
                    output.emphasis && "flex-col items-start gap-0.5",
                  )}
                >
                  <dt className="min-w-0 text-chat-sm text-pretty text-muted-foreground">
                    {output.label}
                  </dt>
                  <dd
                    className={cn(
                      "m-0 shrink-0 tabular-nums [overflow-wrap:anywhere]",
                      output.emphasis
                        ? "text-chat-display font-semibold tracking-[-0.025em] text-foreground"
                        : "text-chat font-semibold text-foreground",
                    )}
                    aria-live="polite"
                  >
                    <ArcAnimatedCounter
                      value={result}
                      prefix={output.prefix}
                      suffix={unitSuffix}
                      decimals={output.decimals}
                      locale={formatLocale}
                    />
                  </dd>
                </div>
              );
            })}
          </dl>
        ) : null}
      </div>
    </InlineVisualSurface>
  );
}

function defaultStep(min: number, max: number): number {
  const rough = (max - min) / 100;
  if (!(rough > 0)) return 1;
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  return [1, 2, 5, 10].map((factor) => factor * magnitude).find((step) => step >= rough)!;
}
