import { describe, expect, it } from "vitest";

import {
  compileInlineVisualExpression,
  compileInlineVisualFormula,
  interpolateInlineVisualTemplate,
  isInlineVisualTruthy,
} from "./inlineVisualFormula";

const inputs = new Set(["total", "people", "tip"]);

function evaluate(source: string, values: Record<string, number> = {}) {
  const compiled = compileInlineVisualFormula(source, inputs);
  if (!compiled.ok) throw new Error(compiled.error);
  return compiled.formula.evaluate(values);
}

function evalExpr(
  source: string,
  values: Record<string, number | string | boolean> = {},
  variables?: ReadonlySet<string>,
) {
  const compiled = compileInlineVisualExpression(source, variables);
  if (!compiled.ok) throw new Error(compiled.error);
  return compiled.expression.evaluate(values);
}

describe("compileInlineVisualFormula", () => {
  it("evaluates arithmetic with precedence and right-associative powers", () => {
    expect(evaluate("1 + 2 * 3")).toBe(7);
    expect(evaluate("(1 + 2) * 3")).toBe(9);
    expect(evaluate("2 ^ 3 ^ 2")).toBe(512);
    expect(evaluate("-2 ^ 2")).toBe(-4);
    expect(evaluate("10 % 4 - .5")).toBe(1.5);
  });

  it("reads inputs and functions", () => {
    expect(
      evaluate("round(total * (1 + tip / 100) / people, 2)", { total: 100, tip: 15, people: 3 }),
    ).toBe(38.33);
    expect(evaluate("max(total, people, 1)", { total: 4, people: 9 })).toBe(9);
    expect(evaluate("sqrt(abs(-16)) + floor(1.9) + ceil(0.1)")).toBe(6);
  });

  it("returns NaN for results that are not finite", () => {
    expect(evaluate("total / people", { total: 1, people: 0 })).toBeNaN();
    expect(evaluate("sqrt(-1)")).toBeNaN();
  });

  it("rejects unknown names, bad arity, and stray syntax", () => {
    const error = (source: string) => {
      const compiled = compileInlineVisualFormula(source, inputs);
      return compiled.ok ? null : compiled.error;
    };
    expect(error("price * 2")).toBe('unknown input "price"');
    expect(error("eval(1)")).toBe('unknown function "eval"');
    expect(error("constructor")).toBe('unknown input "constructor"');
    expect(error("sqrt(1, 2)")).toBe("sqrt takes 1 value");
    expect(error("1 +")).toBe("formula ends early");
    expect(error("(1")).toBe('expected ")"');
    expect(error("1 2")).toBe('unexpected "2"');
    expect(error("total; alert(1)")).toBe('unexpected ";"');
  });
});

describe("compileInlineVisualExpression", () => {
  it("evaluates comparisons, boolean operators, negation, and nested ternaries", () => {
    expect(evalExpr("score >= 80 && !blocked", { score: 92, blocked: false })).toBe(true);
    expect(evalExpr("score >= 80 && !blocked", { score: 92, blocked: true })).toBe(false);
    expect(evalExpr("region == 'all' || region == c1", { region: "us", c1: "us" })).toBe(true);
    expect(evalExpr("region != 'eu' && latency < 100", { region: "us", latency: 42 })).toBe(true);
    expect(evalExpr("step == 0 ? 'ingest' : step == 1 ? 'parse' : 'render'", { step: 1 })).toBe(
      "parse",
    );
    expect(evalExpr("enabled ? count * 2 : 0", { enabled: true, count: 6 })).toBe(12);
  });

  it("supports string helpers and safe prototype isolation", () => {
    expect(
      evalExpr("includes(lower(name), lower(query))", { name: "Synara Web", query: "WEB" }),
    ).toBe(true);
    expect(evalExpr("upper(tag) + ' (' + str(count) + ')'", { tag: "ok", count: 3 })).toBe(
      "OK (3)",
    );
    expect(evalExpr("len('abc')")).toBe(3);
    expect(evalExpr("constructor", {})).toBe("");
    expect(isInlineVisualTruthy(0)).toBe(false);
    expect(isInlineVisualTruthy("")).toBe(false);
    expect(isInlineVisualTruthy("ok")).toBe(true);
  });

  it("rejects invalid syntax, unknown functions, and unknown variables when validated", () => {
    const error = (source: string, vars?: ReadonlySet<string>) => {
      const compiled = compileInlineVisualExpression(source, vars);
      return compiled.ok ? null : compiled.error;
    };
    expect(error("eval('1')")).toBe('unknown function "eval"');
    expect(error("'unterminated")).toBe("unterminated string");
    expect(error("foo > 1", new Set(["bar"]))).toBe('unknown input "foo"');
    expect(error("a ? b")).toBe('expected ":"');
  });
});

describe("interpolateInlineVisualTemplate", () => {
  it("interpolates expressions inside {{...}} safely and preserves plain text", () => {
    expect(interpolateInlineVisualTemplate("No placeholders here.", { x: 1 })).toBe(
      "No placeholders here.",
    );
    expect(
      interpolateInlineVisualTemplate(
        "Running **{{workers}}** workers ({{workers * rate}} req/s, mode: {{fast ? 'turbo' : 'std'}}).",
        { workers: 4, rate: 25, fast: true },
      ),
    ).toBe("Running **4** workers (100 req/s, mode: turbo).");
    expect(
      interpolateInlineVisualTemplate("Value: {{a == 'x}}' ? 'matched' : 'other'}}", { a: "x}}" }),
    ).toBe("Value: matched");
    expect(interpolateInlineVisualTemplate("Broken: {{1 +}}", {})).toBe("Broken: {{1 +}}");
  });
});
