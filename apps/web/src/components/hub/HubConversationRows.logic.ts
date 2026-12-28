import type { MessageId } from "@synara/contracts";

import { DEFAULT_CHAT_FONT_SIZE_PX } from "~/appSettings";
import type { MessagesTimelineRow } from "../chat/MessagesTimeline.logic";

export type HubRowGap = "none" | "part" | "line" | "assistant" | "user" | "turn";

export interface HubRowLayout {
  readonly gap: HubRowGap;
  readonly dividerAt: string | null;
  readonly threadLineFrom?: MessageId;
  readonly threadLineMoved?: true;
}

export const HUB_TRANSCRIPT_ROW_DEFAULT: HubRowLayout = { gap: "turn", dividerAt: null };

const SCALE = 1 / DEFAULT_CHAT_FONT_SIZE_PX;

export function hubTranscriptTextStyle(chatFontSizePx: number) {
  return {
    fontSize: `${15 * SCALE * chatFontSizePx}px`,
    lineHeight: `${hubTranscriptLineHeightPx(chatFontSizePx)}px`,
  };
}

export function hubTranscriptLineHeightPx(chatFontSizePx: number): number {
  return 21 * SCALE * chatFontSizePx;
}

export function hubRowGapFor(
  previous: MessagesTimelineRow | null,
  row: MessagesTimelineRow,
): HubRowGap {
  if (!previous) return "none";
  const speaker = speakerOf(row);
  if (speaker !== speakerOf(previous)) return "turn";
  const messageId = messageIdOf(row);
  if (messageId !== null && messageId === messageIdOf(previous)) return "part";
  return speaker;
}

export function describeHubRows(
  rows: readonly MessagesTimelineRow[],
  options: {
    readonly hasOlderMessages: boolean;
    readonly isHidden: (row: MessagesTimelineRow) => boolean;
    readonly endsWithThreadLine: (row: MessagesTimelineRow) => boolean;
  },
): ReadonlyMap<string, HubRowLayout> {
  const layout = new Map<string, HubRowLayout>();
  let previous: MessagesTimelineRow | null = null;
  let previousDay: string | null = null;
  for (const row of rows) {
    if (options.isHidden(row)) {
      layout.set(row.id, { gap: "none", dividerAt: null });
      continue;
    }
    const at = datedAt(row);
    const day = at === null ? null : new Date(at).toDateString();
    const startsDay =
      day !== null &&
      day !== previousDay &&
      (previousDay !== null || !(options.hasOlderMessages && previous === null));
    const gap = hubRowGapFor(previous, row);
    const followsThreadLine =
      gap === "turn" && !startsDay && previous !== null && options.endsWithThreadLine(previous);
    const lineFrom =
      followsThreadLine && previous?.kind === "message" && row.kind === "message" ? previous : null;
    if (lineFrom) {
      layout.set(lineFrom.id, { ...layout.get(lineFrom.id)!, threadLineMoved: true });
    }
    layout.set(row.id, {
      gap: followsThreadLine && !lineFrom ? "line" : gap,
      dividerAt: startsDay ? at : null,
      ...(lineFrom ? { threadLineFrom: lineFrom.message.id } : {}),
    });
    if (day !== null) previousDay = day;
    previous = row;
  }
  return layout;
}

function speakerOf(row: MessagesTimelineRow): "assistant" | "user" {
  return row.kind === "message" && row.message.role === "user" ? "user" : "assistant";
}

function messageIdOf(row: MessagesTimelineRow): string | null {
  return row.kind === "message" || row.kind === "message-segment" ? row.message.id : null;
}

function datedAt(row: MessagesTimelineRow): string | null {
  return row.kind === "message" || row.kind === "message-segment" || row.kind === "user-input"
    ? row.createdAt
    : null;
}
