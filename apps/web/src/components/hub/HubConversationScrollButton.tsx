import type { CSSProperties } from "react";

import { useTranslation } from "~/i18n";
import { ArrowDownIcon } from "~/lib/icons";
import { cn } from "~/lib/utils";

export function HubConversationScrollButton({
  visible,
  onClick,
  frameStyle,
}: {
  readonly visible: boolean;
  readonly onClick: () => void;
  readonly frameStyle?: CSSProperties | undefined;
}) {
  const { t } = useTranslation();
  return (
    <div
      className="pointer-events-none absolute inset-x-0 bottom-6 z-30 flex justify-center pb-3"
      style={frameStyle}
    >
      <button
        type="button"
        onClick={onClick}
        data-scroll-anchor-ignore
        aria-label={t("common:terminal_scrollToBottom")}
        aria-hidden={!visible}
        tabIndex={visible ? 0 : -1}
        className={cn(
          "hub-scroll-to-bottom hub-focus flex size-9 cursor-pointer items-center justify-center rounded-full text-hub-ink",
          visible ? "pointer-events-auto opacity-100" : "pointer-events-none opacity-0",
        )}
      >
        <ArrowDownIcon className="size-5" />
      </button>
    </div>
  );
}
