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
    <section
      aria-label={t("workspace:libraryPinned")}
      className="mt-1 flex shrink-0 flex-col gap-0.5"
    >
      <h3 className="flex h-[33px] items-center pb-px text-hub-sm font-normal text-hub-ink-2">
        {t("workspace:libraryPinned")}
      </h3>
      <div
        data-testid="library-pin-drop"
        className={cn(
          "rounded-[12px]",
          empty
            ? "flex h-16 items-center justify-center border border-dashed border-black/20 px-4 text-center text-hub-sm text-hub-ink-2 dark:border-white/20"
            : "-mx-2 flex flex-col gap-0.5",
          dropping && "bg-hub-field text-hub-ink ring-1 ring-hub-accent ring-inset",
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
