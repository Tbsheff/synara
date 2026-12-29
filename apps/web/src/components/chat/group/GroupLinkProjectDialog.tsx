import type { ProjectId } from "@synara/contracts";
import { useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

import { Popover, PopoverPopup, PopoverTrigger } from "~/components/ui/popover";
import { useTranslation } from "~/i18n";
import { CheckIcon, SearchIcon } from "~/lib/icons";
import { isOrdinarySpaceProject } from "~/lib/spaces";
import type { Project } from "~/types";
import { useWorkspacePathsStore } from "~/workspacePathsStore";

import "~/components/hub/settingsrest.css";

const OPTION_CLASS =
  "hub-focus flex min-h-7 w-full shrink-0 cursor-pointer items-center gap-2 rounded-[8px] px-[10px] py-1 text-left text-hub font-hub-label text-hub-ink outline-none hover:bg-hub-selected focus-visible:bg-hub-selected";

export function GroupLinkProjectPopover(props: {
  readonly open: boolean;
  readonly projects: ReadonlyArray<Project>;
  readonly linkedProjectIds: ReadonlyArray<ProjectId>;
  readonly trigger: ReactNode;
  readonly triggerClassName: string;
  readonly triggerLabel: string;
  readonly onOpenChange: (open: boolean) => void;
  readonly onPick: (projectId: ProjectId) => void;
  readonly onUnpick: (projectId: ProjectId) => void;
}) {
  const { t } = useTranslation();

  const [query, setQuery] = useState("");
  const listRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const homeDir = useWorkspacePathsStore((state) => state.homeDir);
  const chatWorkspaceRoot = useWorkspacePathsStore((state) => state.chatWorkspaceRoot);
  const studioWorkspaceRoot = useWorkspacePathsStore((state) => state.studioWorkspaceRoot);
  const groupsWorkspaceRoot = useWorkspacePathsStore((state) => state.groupsWorkspaceRoot);

  const [seenOpen, setSeenOpen] = useState(props.open);
  if (props.open !== seenOpen) {
    setSeenOpen(props.open);
    if (props.open) setQuery("");
  }

  const { linked, candidates } = useMemo(() => {
    const linkedIds = new Set<ProjectId>(props.linkedProjectIds);
    const normalizedQuery = query.trim().toLocaleLowerCase();
    const matching = props.projects
      .filter(
        (project) =>
          (linkedIds.has(project.id) ||
            isOrdinarySpaceProject(project, {
              homeDir,
              chatWorkspaceRoot,
              studioWorkspaceRoot,
              groupsWorkspaceRoot,
            })) &&
          (normalizedQuery.length === 0 ||
            project.name.toLocaleLowerCase().includes(normalizedQuery) ||
            project.cwd.toLocaleLowerCase().includes(normalizedQuery)),
      )
      .toSorted((left, right) => left.name.localeCompare(right.name));
    return {
      linked: matching.filter((project) => linkedIds.has(project.id)),
      candidates: matching.filter((project) => !linkedIds.has(project.id)),
    };
  }, [
    chatWorkspaceRoot,
    groupsWorkspaceRoot,
    homeDir,
    props.linkedProjectIds,
    props.projects,
    query,
    studioWorkspaceRoot,
  ]);

  const moveFocus = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const options = [...(listRef.current?.querySelectorAll("button") ?? [])];
    const items: Array<HTMLElement> = searchRef.current ? [searchRef.current, ...options] : options;
    const index = items.indexOf(event.target as HTMLElement);
    if (index === -1) return;
    event.preventDefault();
    const step = event.key === "ArrowDown" ? 1 : -1;
    items[(index + step + items.length) % items.length]?.focus();
  };

  const option = (project: Project, checked: boolean) => (
    <button
      key={project.id}
      type="button"
      className={OPTION_CLASS}
      title={project.cwd}
      aria-pressed={checked}
      onClick={() => (checked ? props.onUnpick(project.id) : props.onPick(project.id))}
    >
      <span className="min-w-0 flex-1 truncate">{project.name}</span>
      {checked ? <CheckIcon className="size-4 shrink-0 text-hub-accent" aria-hidden /> : null}
    </button>
  );

  return (
    <Popover open={props.open} onOpenChange={props.onOpenChange}>
      <PopoverTrigger className={props.triggerClassName} aria-label={props.triggerLabel}>
        {props.trigger}
      </PopoverTrigger>
      <PopoverPopup
        align="end"
        sideOffset={8}
        className="hub-menu hub-repo-popover"
        aria-label={t("workspace:hubSearchRepositories")}
        initialFocus={searchRef}
      >
        <div onKeyDown={moveFocus}>
          <div className="px-1.5 pt-1.5 pb-1">
            <label className="flex h-7 items-center gap-2 rounded-[8px] bg-hub-field pr-1.5 pl-2.5 focus-within:shadow-[0_0_0_1px_var(--hub-accent),var(--hub-focus-halo)]">
              <SearchIcon className="size-3 shrink-0 text-hub-ink" aria-hidden />
              <input
                ref={searchRef}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={t("workspace:hubSearchRepositories")}
                aria-label={t("workspace:hubSearchRepositories")}
                className="min-w-0 flex-1 border-0 bg-transparent p-0 text-hub text-hub-ink outline-none placeholder:text-hub-ink-3"
              />
            </label>
          </div>
          <div ref={listRef} className="flex max-h-[346px] flex-col overflow-y-auto p-1.5">
            {linked.map((project) => option(project, true))}
            {linked.length > 0 && candidates.length > 0 ? (
              <div role="separator" className="mx-2.5 my-1 h-px shrink-0 bg-hub-line" />
            ) : null}
            {candidates.map((project) => option(project, false))}
            {linked.length === 0 && candidates.length === 0 ? (
              <p className="px-[10px] py-1 text-hub text-hub-ink-2">
                {query.trim().length > 0
                  ? t("workspace:noMatchingProjects2")
                  : t("workspace:noProjectsAvailableToLink")}
              </p>
            ) : null}
          </div>
        </div>
      </PopoverPopup>
    </Popover>
  );
}
