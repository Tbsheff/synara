import type { ProjectId } from "@synara/contracts";
import { Children, useState, type DragEvent, type ReactNode } from "react";

import { useTranslation } from "~/i18n";
import { cn } from "~/lib/utils";

import { hasLibraryFileDrag, readLibraryFileDrag } from "./LibraryEntryViews";

export function LibraryPinnedSection({
  projectId,
  onPin,
  children,
}: {
  projectId: ProjectId;
  onPin: (relativePath: string) => void;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const [dropping, setDropping] = useState(false);
  const count = Children.count(children);
  const empty = count === 0;
  const allowDrop = (event: DragEvent) => {
    if (!hasLibraryFileDrag(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "link";
    setDropping(true);
  };
  return (
    <section aria-label={t("workspace:libraryPinned")} className="flex shrink-0 flex-col gap-1">
      <div className="flex items-center justify-between gap-2 px-2">
        <h3 className="text-ui-xs font-medium text-[var(--color-text-foreground-tertiary)]">
          {t("workspace:libraryPinned")}
        </h3>
        {!empty ? (
          <span className="text-ui-xs tabular-nums text-[var(--color-text-foreground-tertiary)]">
            {count}
          </span>
        ) : null}
      </div>
      <div
        data-testid="library-pin-drop"
        className={cn(
          "rounded-xl transition-colors duration-150 motion-reduce:transition-none",
          empty
            ? "flex min-h-10 items-center justify-center border border-dashed border-[color:var(--color-border)] px-3 py-2 text-ui-xs text-[var(--color-text-foreground-tertiary)]"
            : "flex flex-col gap-0.5",
          dropping && "bg-foreground/[0.05] text-foreground ring-1 ring-inset ring-ring",
        )}
        onDragEnter={allowDrop}
        onDragOver={allowDrop}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropping(false);
        }}
        onDrop={(event) => {
          setDropping(false);
          const relativePath = readLibraryFileDrag(event, projectId);
          if (!relativePath) return;
          event.preventDefault();
          onPin(relativePath);
        }}
      >
        {empty ? <p>{t("workspace:libraryPinDrop")}</p> : children}
      </div>
    </section>
  );
}
