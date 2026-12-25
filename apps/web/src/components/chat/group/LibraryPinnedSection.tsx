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
  const empty = Children.count(children) === 0;
  const allowDrop = (event: DragEvent) => {
    if (!hasLibraryFileDrag(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "link";
    setDropping(true);
  };
  return (
    <section aria-label={t("workspace:libraryPinned")} className="flex shrink-0 flex-col gap-1.5">
      <h3 className="px-2 text-ui-sm font-normal text-muted-foreground">
        {t("workspace:libraryPinned")}
      </h3>
      <div
        data-testid="library-pin-drop"
        className={cn(
          "rounded-xl border transition-colors duration-150 motion-reduce:transition-none",
          empty
            ? "flex min-h-14 items-center justify-center border-dashed border-[color:var(--color-border)] px-3 text-ui-sm text-muted-foreground"
            : "border-transparent",
          dropping && "border-dashed border-ring bg-foreground/[0.05] text-foreground",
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
