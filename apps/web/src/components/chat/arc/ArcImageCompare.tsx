import type { ThreadId } from "@synara/contracts";
import { LIBRARY_SCREENSHOT_ROUTE_PATH } from "@synara/shared/binaryTransfer";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "~/i18n";
import { resolveWsHttpUrl } from "~/lib/wsHttpUrl";
import { readFileAsDataUrl } from "~/lib/composerSend";
import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";

import styles from "./ArcImageCompare.module.css";

export interface ArcImageCompareSide {
  readonly src: string;
  readonly label?: string | undefined;
  readonly alt?: string | undefined;
}

async function fetchLibraryScreenshot(threadId: ThreadId, source: string, signal: AbortSignal) {
  const params = new URLSearchParams({ threadId, src: source });
  const url = resolveWsHttpUrl(LIBRARY_SCREENSHOT_ROUTE_PATH + "?" + params.toString(), {
    requireBackend: true,
  });
  const response = await fetch(url, {
    method: "POST",
    credentials: "include",
    signal,
    redirect: "error",
  });
  if (!response.ok || response.headers.get("content-type") !== "image/png")
    throw new Error("Screenshot unavailable");
  return readFileAsDataUrl(
    new File([await response.blob()], "screenshot.png", { type: "image/png" }),
  );
}

function useComparisonImage(src: string, threadId: ThreadId | undefined) {
  const source = src.trim();
  const library = source.startsWith("file:///") && !!threadId;
  const result = useQuery({
    queryKey: ["library-screenshot", threadId, source],
    enabled: library,
    retry: false,
    gcTime: 0,
    queryFn: async ({ signal }) => {
      if (!threadId) throw new Error("Missing thread");
      return fetchLibraryScreenshot(threadId, source, signal);
    },
  });
  if (library) return result.isError ? null : result.data;
  if (
    source.startsWith("data:image/") ||
    source.startsWith("https://") ||
    source.startsWith("http://") ||
    (source.startsWith("/") && !source.startsWith("//") && !source.includes("\\"))
  )
    return source;
  return null;
}

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

export function ArcImageCompare({
  threadId,
  before,
  after,
  initialPosition: initialPositionProp,
  className,
}: {
  readonly threadId?: ThreadId | undefined;
  readonly before: ArcImageCompareSide;
  readonly after: ArcImageCompareSide;
  readonly initialPosition?: number;
  readonly className?: string;
}) {
  const initialPosition = initialPositionProp ?? 50;
  const rootRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState(() => clamp(initialPosition, 0, 100));
  const draggingRef = useRef(false);

  const { t } = useTranslation();
  const safeBefore = useComparisonImage(before.src, threadId);
  const safeAfter = useComparisonImage(after.src, threadId);
  const [failed, setFailed] = useState(false);
  if (failed || safeBefore === null || safeAfter === null)
    return (
      <p className="m-0 text-chat-sm text-muted-foreground">
        {t("chat:comparisonImageUnavailable")}
      </p>
    );
  if (!safeBefore || !safeAfter) return <div aria-busy="true" className="h-10" />;

  const updateFromClientX = (clientX: number) => {
    const rect = rootRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    setPosition(clamp(((clientX - rect.left) / rect.width) * 100, 0, 100));
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (!event.isPrimary || event.button !== 0) return;
    draggingRef.current = true;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    updateFromClientX(event.clientX);
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current || !event.isPrimary) return;
    updateFromClientX(event.clientX);
  };

  const onPointerUp = () => {
    draggingRef.current = false;
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? 10 : 1;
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
    <div className={className}>
      <div
        ref={rootRef}
        className={styles.root}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onLostPointerCapture={onPointerUp}
      >
        <img
          src={safeAfter}
          onError={() => setFailed(true)}
          alt={after.alt ?? after.label ?? t("chat:toolCallDetails_after")}
          className={styles.img}
          draggable={false}
        />
        <div
          className={styles.beforeOverlay}
          style={{ clipPath: `inset(0 ${(100 - position).toFixed(2)}% 0 0)` }}
        >
          <img
            src={safeBefore}
            onError={() => setFailed(true)}
            alt={before.alt ?? before.label ?? t("chat:toolCallDetails_before")}
            className={styles.img}
            draggable={false}
          />
        </div>
        <div className={styles.divider} style={{ left: `${position}%` }} aria-hidden="true" />
        <div
          role="slider"
          tabIndex={0}
          className={styles.handle}
          style={{ left: `clamp(14px, ${position}%, 100% - 14px)` }}
          aria-label={t("chat:comparisonSlider")}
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
      </div>
      <div className="mt-1.5 flex justify-between gap-4 text-ui-xs text-muted-foreground" dir="ltr">
        <span dir="auto" className="min-w-0 wrap-anywhere">
          {before.label ?? t("chat:toolCallDetails_before")}
        </span>
        <span dir="auto" className="min-w-0 text-right wrap-anywhere">
          {after.label ?? t("chat:toolCallDetails_after")}
        </span>
      </div>
    </div>
  );
}
