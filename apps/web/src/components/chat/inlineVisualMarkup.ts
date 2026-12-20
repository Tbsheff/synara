import {
  INLINE_VISUAL_MAX_BLOCKS,
  INLINE_VISUAL_MAX_SPEC_BYTES,
  type InlineVisualSpec,
} from "@synara/contracts";
import { compileInlineVisualExpression } from "@synara/shared/inlineVisualFormula";
import { decodeInlineVisualSpec } from "./inlineVisualBlocks.logic";

const controlTag = /^<(Number|Toggle) (.+)\/>$/u;
const attribute = /([a-z]+)=(?:"([^"<>]+)"|\{(-?\d+(?:\.\d+)?|true|false)\})(?:\s+|$)/uy;

function readAttributes(source: string, toggle: boolean) {
  const props = new Map<string, string | number | boolean>();
  const allowed = toggle
    ? ["bind", "label", "value"]
    : ["bind", "label", "value", "min", "max", "step"];
  attribute.lastIndex = 0;
  while (attribute.lastIndex < source.length) {
    const match = attribute.exec(source);
    if (!match) return null;
    const [, key, text, literal] = match;
    if (!key || !allowed.includes(key) || props.has(key)) return null;
    props.set(
      key,
      text ?? (literal === "true" || literal === "false" ? literal === "true" : Number(literal)),
    );
  }
  return props;
}

function readControl(source: string, toggle: boolean) {
  const props = readAttributes(source, toggle);
  if (!props) return null;
  const bind = props.get("bind");
  const value = props.get("value");
  if (typeof bind !== "string" || Object.hasOwn(Object.prototype, bind) || bind === "prototype")
    return null;
  if (typeof value !== "number" && typeof value !== "boolean") return null;
  if (toggle !== (typeof value === "boolean")) return null;
  if (typeof value === "number") {
    const min = props.get("min");
    const max = props.get("max");
    if (
      !Number.isFinite(value) ||
      (typeof min === "number" && value < min) ||
      (typeof max === "number" && value > max) ||
      (typeof min === "number" && typeof max === "number" && min >= max)
    )
      return null;
  }
  props.delete("value");
  return {
    bind,
    value,
    item: { kind: toggle ? "toggle" : "slider", ...Object.fromEntries(props) },
  };
}

function compileText(text: string, keys: Set<string>) {
  if (/[<>[\]`\\]/u.test(text)) return null;
  let valid = true;
  const template = text.replace(/\{([^{}]*)\}/gu, (_, expression: string) => {
    if (
      expression.length > 300 ||
      !/^[\w\s+*/%().,?!:=&|-]+$/u.test(expression) ||
      !compileInlineVisualExpression(expression, keys).ok
    )
      valid = false;
    return "{{" + expression + "}}";
  });
  if (!valid || /[{}]/u.test(text.replace(/\{[^{}]*\}/gu, ""))) return null;
  return template;
}

function compileMarkdownLine(line: string, keys: Set<string>) {
  const row = /^<Row label="([^"<>]+)">(.+)<\/Row>$/u.exec(line);
  const text = compileText(row?.[2] ?? line, keys);
  return text === null ? null : { type: "markdown", text, ...(row ? { rowLabel: row[1]! } : {}) };
}

export function compileInlineVisualMarkup(
  source: string,
  streaming: boolean,
): InlineVisualSpec | null {
  if (
    source.length > INLINE_VISUAL_MAX_SPEC_BYTES ||
    new TextEncoder().encode(source).length > INLINE_VISUAL_MAX_SPEC_BYTES
  )
    return null;
  const state = new Map<string, number | boolean>();
  const blocks: unknown[] = [];
  const lines = source.split("\n");
  for (const [index, raw] of lines.entries()) {
    const line = raw.trim();
    if (!line) continue;
    if (blocks.length >= INLINE_VISUAL_MAX_BLOCKS) return null;
    const tail = streaming && index === lines.length - 1;
    const control = controlTag.exec(line);
    if (control) {
      const parsed = readControl(control[2]!.trim(), control[1] === "Toggle");
      if (!parsed || state.has(parsed.bind)) return null;
      state.set(parsed.bind, parsed.value);
      blocks.push({ type: "controls", items: [parsed.item] });
      continue;
    }
    const block = compileMarkdownLine(line, new Set(state.keys()));
    if (!block) {
      if (tail) break;
      return null;
    }
    blocks.push(block);
  }
  if (state.size === 0) return null;
  return decodeInlineVisualSpec(JSON.stringify({ state: Object.fromEntries(state), blocks }));
}
