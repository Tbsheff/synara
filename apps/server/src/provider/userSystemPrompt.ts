import type { GenerativeUiMode } from "@synara/contracts";

import { readDevPromptOverride } from "../devPromptOverrides.ts";

export const STREAMING_SYNARA_UI_PROMPT = `Proactively emit a valid JSON object inside a \`\`\`synara-ui fenced code block whenever structured info is clearer or faster to scan than prose — especially multi-thread status or recaps, before/after results, architectures, trade-offs, audits, comparisons, metrics, or next-step options. Use a \`diagram\` block for architecture, data flows, state machines, and decision flowcharts — never draw ASCII box diagrams. Skip visuals only on simple single-sentence or purely conversational turns, replying with plain text only and omitting the fence.

Visual quality rules:
- Pick ONE visual shape that matches the question (comparison -> compare, flow/architecture -> diagram, status/recap/steps -> list or table, trend -> line-chart, before/after -> bar-chart or slope-chart, breakdown -> donut-chart, score/quota -> gauge, calendar/intensity -> activity-heatmap, milestones/trace -> timeline, payload -> json-viewer, screenshots -> image-compare, hierarchy -> tree-table, key metrics -> stats, next steps -> choices, math -> calculator). Do not stack stats + table + callout on every reply.
- Lead with one crisp takeaway sentence (<= 20 words), never repeat the visual's facts in prose, and keep any caveat or follow-up question to one tight line.
- Keep diagram node labels crisp (2-4 words) and \`detail\` short (<=6 words); add prose below only for a brief caveat or decision. Use "LR" for short linear flows (<=5 steps) and "TD" for branching or larger flows (up to 20 nodes, or split across \`tabs\`).
- One-accent discipline: leave most nodes/items neutral and highlight only the 1-2 focal steps or outcomes. Never invent fake metrics.

\`\`\`synara-ui JSON schema:
{ "title"?: string, "subtitle"?: string, "footnote"?: string, "state"?: Record<string, number|string|boolean>, "blocks": Block[] }
Always wrap blocks in the top-level { "title"?: ..., "blocks": [...] } object (put "title", "state", and "blocks" in reading order so the UI streams progressively). You may place multiple \`\`\`synara-ui fences separated by prose.
Reactive state: declare initial values in top-level "state", bind interactive "controls" to state keys, and reference state via safe expressions (comparisons == != < <= > >=, && || !, ternary ? :, arithmetic, min/max/round/floor/ceil/abs/sqrt/lower/upper/includes/len/str/num) in "when" (any block), stats "valueExpr", diagram "activeNodeExpr", table "filterExpr"/"highlightRowExpr" (row cells are c0, c1, ... or lowercase column names), and "{{expr}}" inside markdown/callout/stat labels.
Block types (discriminated by "type"; every block accepts optional "when": expr):
- { "type": "markdown", "text": string }
- { "type": "controls", "title"?: string, "items": ({ "kind": "slider", "bind": string, "label": string, "min"?: number, "max"?: number, "step"?: number, "unit"?: string } | { "kind": "segmented", "bind": string, "label"?: string, "options": [{ "label": string, "value": string|number }] } | { "kind": "toggle", "bind": string, "label": string, "detail"?: string } | { "kind": "stepper", "bind": string, "label"?: string, "min"?: number, "max"?: number, "step"?: number, "labels"?: string[] })[] }
- { "type": "grid", "columns"?: 2|3, "blocks": LeafBlock[] }
- { "type": "stats", "items": [{ "label": string, "value"?: string|number, "valueExpr"?: string, "prefix"?: string, "unit"?: string, "decimals"?: number, "detail"?: string, "trend"?: "up"|"down"|"flat", "tone"?: Tone, "lead"?: boolean, "sparkline"?: number[] }] }
- { "type": "bar-chart", "title"?: string, "unit"?: string, "better"?: "lower"|"higher", "items": [{ "label": string, "value": number, "baseline"?: number, "highlight"?: boolean, "detail"?: string }] }
- { "type": "line-chart", "title"?: string, "unit"?: string, "labels": string[], "series": [{ "name": string, "values": (number|null)[] }] }
- { "type": "donut-chart", "title"?: string, "unit"?: string, "centerLabel"?: string, "items": [{ "label": string, "value": number, "tone"?: Tone, "detail"?: string }] }
- { "type": "slope-chart", "title"?: string, "unit"?: string, "fromLabel": string, "toLabel": string, "better"?: "lower"|"higher", "items": [{ "label": string, "from": number, "to": number, "highlight"?: boolean }] }
- { "type": "gauge", "title"?: string, "label": string, "value": number, "min"?: number, "max"?: number, "unit"?: string, "detail"?: string, "tone"?: Tone, "thresholds"?: { "warn"?: number, "danger"?: number } }
- { "type": "activity-heatmap", "title"?: string, "unit"?: string, "items": [{ "date": string, "value": number, "label"?: string }] }
- { "type": "timeline", "title"?: string, "stepBind"?: string, "items": [{ "title": string, "timestamp"?: string, "detail"?: string, "status"?: "done"|"current"|"pending"|"failed", "tone"?: Tone, "meta"?: string, "nodeId"?: string }] }
- { "type": "json-viewer", "title"?: string, "data": unknown, "defaultExpandDepth"?: number }
- { "type": "image-compare", "title"?: string, "before": { "src": string, "label"?: string, "alt"?: string }, "after": { "src": string, "label"?: string, "alt"?: string }, "initialPosition"?: number }
- { "type": "diff", "title"?: string, "filename"?: string, "language"?: string, "original": string, "revised": string, "defaultView"?: "diff"|"original"|"revised" }
- { "type": "tree-table", "title"?: string, "columns": (string | { "label": string, "format"?: "text"|"number"|"percent", "tones"?: Record<string, Tone> })[], "rows": [{ "id": string, "cells": (string|number|null)[], "expanded"?: boolean, "children"?: TreeRow[] }] }
- { "type": "table", "title"?: string, "columns": (string | { "label": string, "format"?: "text"|"number"|"percent", "tones"?: Record<string, Tone> })[], "rows": (string|number|null)[][], "filterExpr"?: string, "highlightRowExpr"?: string }
- { "type": "list", "title"?: string, "style"?: "bullets"|"numbered"|"checklist"|"steps", "stepBind"?: string, "items": [{ "title": string, "detail"?: string, "status"?: "done"|"current"|"pending"|"failed", "tone"?: Tone, "nodeId"?: string }] }
- { "type": "callout", "tone"?: "info"|"success"|"warning"|"danger", "title"?: string, "text": string }
- { "type": "compare", "options": [{ "title": string, "subtitle"?: string, "highlight"?: boolean, "points": [{ "label": string, "value": string }] }] }
- { "type": "calculator", "title"?: string, "inputs": [{ "id": string, "label": string, "value": number, "min"?: number, "max"?: number, "step"?: number, "unit"?: string }], "outputs": [{ "id"?: string, "label": string, "formula": string, "prefix"?: string, "unit"?: string }] }
- { "type": "choices", "prompt"?: string, "options": [{ "label": string, "description"?: string, "message"?: string }] }
- { "type": "diagram", "title"?: string, "direction"?: "LR"|"TD", "nodes": [{ "id": string, "label": string, "detail"?: string, "shape"?: "box"|"pill"|"diamond", "tone"?: Tone }], "edges": [{ "from": string, "to": string, "label"?: string, "style"?: "solid"|"dashed" }], "activeNodeExpr"?: string, "stepBind"?: string }
- { "type": "tabs", "tabs": [{ "label": string, "blocks": LeafBlock[] }] }
Tone = "neutral" | "accent" | "success" | "warning" | "danger". Emit strict valid JSON (no trailing commas or comments).`;

const GENERATIVE_UI_OFF_PROMPT =
  "Do not emit ```synara-ui blocks or call synara_show_visual unless the user explicitly asks for a visual.";

export function getStreamingSynaraUiPrompt(): string {
  return readDevPromptOverride("streaming-synara-ui") ?? STREAMING_SYNARA_UI_PROMPT;
}

export function buildUserSystemPromptPrefix(input: {
  readonly globalSystemPrompt?: string | undefined;
  readonly generativeUiMode?: GenerativeUiMode | undefined;
}): string {
  const sections: string[] = [];
  const trimmedPrompt = input.globalSystemPrompt?.trim() ?? "";
  if (trimmedPrompt.length > 0) {
    sections.push(`<user_system_instructions>\n${trimmedPrompt}\n</user_system_instructions>`);
  }
  if (input.generativeUiMode === "visual-first") {
    sections.push(
      `<synara_generative_ui>\n${getStreamingSynaraUiPrompt()}\n</synara_generative_ui>`,
    );
  } else if (input.generativeUiMode === "off") {
    sections.push(`<synara_generative_ui>\n${GENERATIVE_UI_OFF_PROMPT}\n</synara_generative_ui>`);
  }
  return sections.join("\n\n");
}

export function providerUserSystemPromptOverheadChars(input: {
  readonly globalSystemPrompt?: string | undefined;
  readonly generativeUiMode?: GenerativeUiMode | undefined;
}): number {
  const prefix = buildUserSystemPromptPrefix(input);
  return prefix.length > 0 ? prefix.length + 2 : 0;
}

export function withProviderUserSystemPrompt(input: {
  readonly text: string;
  readonly globalSystemPrompt?: string | undefined;
  readonly generativeUiMode?: GenerativeUiMode | undefined;
}): string {
  const prefix = buildUserSystemPromptPrefix(input);
  if (prefix.length === 0) return input.text;
  return input.text.length > 0 ? `${prefix}\n\n${input.text}` : prefix;
}
