import { useCallback, useEffect, useRef, useState } from "react";

export type CopyFeedbackState = "idle" | "copied" | "error";

async function tryNavigatorClipboardWrite(text: string): Promise<boolean> {
  if (!navigator.clipboard?.writeText) return false;
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export async function writeClipboard(text: string): Promise<void> {
  if (await tryNavigatorClipboardWrite(text)) return;
  const active = document.activeElement as HTMLElement | null;
  const selection = document.getSelection();
  const ranges = selection
    ? Array.from({ length: selection.rangeCount }, (_, index) => selection.getRangeAt(index))
    : [];
  const area = document.createElement("textarea");
  area.value = text;
  area.style.cssText = `position:absolute;left:-9999px;top:${window.scrollY || document.documentElement.scrollTop}px;width:1px;height:1px;font-size:16px;border:0;padding:0;margin:0;`;
  document.body.appendChild(area);
  area.contentEditable = "true";
  area.readOnly = false;
  const range = document.createRange();
  range.selectNodeContents(area);
  selection?.removeAllRanges();
  selection?.addRange(range);
  area.select();
  area.setSelectionRange(0, text.length);
  area.contentEditable = "false";
  area.readOnly = true;
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } catch {
    ok = false;
  }
  area.remove();
  if (selection) {
    selection.removeAllRanges();
    ranges.forEach((savedRange) => selection.addRange(savedRange));
  }
  active?.focus?.({ preventScroll: true });
  if (!ok) throw new Error("Copy failed");
}

export function useCopyFeedback(duration = 1800) {
  const [state, setState] = useState<CopyFeedbackState>("idle");
  const timeout = useRef<ReturnType<typeof setTimeout> | null>(null);

  const reset = useCallback(() => {
    if (timeout.current !== null) clearTimeout(timeout.current);
    timeout.current = null;
    setState("idle");
  }, []);

  useEffect(
    () => () => {
      if (timeout.current !== null) clearTimeout(timeout.current);
    },
    [],
  );

  const copy = useCallback(
    async (value: string) => {
      if (timeout.current !== null) clearTimeout(timeout.current);
      try {
        await writeClipboard(value);
        setState("copied");
        timeout.current = setTimeout(reset, duration);
        return true;
      } catch {
        setState("error");
        timeout.current = setTimeout(reset, duration);
        return false;
      }
    },
    [duration, reset],
  );

  return { state, copy, reset };
}
