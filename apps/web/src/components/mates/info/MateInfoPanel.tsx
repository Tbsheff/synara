import type { AutomationDefinition, Mate, ThreadId } from "@synara/contracts";
import { useNavigate } from "@tanstack/react-router";
import { useMemo, useState, type KeyboardEvent, type ReactNode } from "react";

import { useDisclosurePresence } from "~/hooks/useDisclosurePresence";
import { useNowMs } from "~/hooks/useNowMs";
import { useTranslation } from "~/i18n";
import { formatCadenceLong } from "~/lib/automationForm";
import { flashMessageRow } from "~/lib/flashMessageRow";
import { disclosureWidthClassName } from "~/lib/disclosureMotion";
import { CameraIcon, EyeIcon, FileIcon, ListChecksIcon } from "~/lib/icons";
import { openExternalLink } from "~/lib/linkChips";
import { formatRelativeTimeAgo } from "~/lib/relativeTime";
import { RunStatusIndicator, runStatusLabel, useAutomations } from "~/routes/-automations.shared";
import { useStore } from "~/store";
import { createThreadSelector } from "~/storeSelectors";
import { mateByThreadId, tasksForMate } from "~/mates/matesState.logic";
import { useMatesStore } from "~/mates/matesStore";

import { FilterPillGroup } from "../../FilterPillGroup";
import { ProjectPanel } from "../../chat/project/ProjectPanel";
import { SiteFavicon } from "../../SiteFavicon";
import { SearchInput } from "../../ui/search-input";
import { MateFace } from "../MateFace";
import { mateWatches } from "../editor/mateEditor.logic";
import { useMateEditor } from "../editor/mateEditorStore";
import { IconButton } from "../kit/controls";
import { useOpenTask } from "../matesNav";
import { useOpenThreadLink } from "../thread/chatLinks";
import { delegationStateKey, taskStateKey } from "../thread/stateWords";
import {
  mateActivity,
  filterLibrary,
  groupByTime,
  LIBRARY_FILTERS,
  libraryItems,
  type ActivityItem,
  type LibraryFilter,
  type LibraryItem,
  type SortOrder,
  type TimeGroup,
} from "./mateInfo.logic";
import "./mateInfo.css";

/** Rows a card shows before Show more, and how many more each press adds. */
const CARD_PAGE = 5;
const MORE_PAGE = 10;
/** Relative times ("2h ago") refresh this often. */
const TIME_TICK_MS = 60_000;

const FILTER_LABEL: Record<LibraryFilter, string> = {
  all: "mates:infoFilterAll",
  media: "mates:infoFilterMedia",
  link: "mates:infoFilterLinks",
  file: "mates:infoFilterFiles",
};
const GROUP_LABEL: Record<TimeGroup<unknown>["key"], string> = {
  week: "mates:infoThisWeek",
  older: "mates:infoOlder",
};

export function MateInfoPanel({
  mate,
  open,
  onClose,
}: {
  readonly mate: Mate;
  readonly open: boolean;
  readonly onClose: () => void;
}) {
  const { t } = useTranslation();
  // The content stays through the closing slide, so it does not vanish first.
  const present = useDisclosurePresence(open);
  return (
    <aside
      className={disclosureWidthClassName(open, "w-(--mate-info-width)", "mate-info")}
      aria-label={t("mates:aboutMate", { name: mate.name })}
      aria-hidden={!open}
      inert={!open}
    >
      {present ? <MateInfoBody mate={mate} onClose={onClose} /> : null}
    </aside>
  );
}

function MateInfoBody({ mate, onClose }: { readonly mate: Mate; readonly onClose: () => void }) {
  const navigate = useNavigate();
  const openEdit = useMateEditor((store) => store.openEdit);
  const openTask = useOpenTask();
  const workspacePath = useStore(
    (state) => state.projects.find((project) => project.id === mate.id)?.cwd ?? "",
  );
  const openWorker = (threadId: ThreadId) => {
    onClose();
    openTask(threadId);
  };
  const keyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Escape" || event.defaultPrevented) return;
    event.preventDefault();
    onClose();
  };
  return (
    <div className="mate-info__inner" onKeyDown={keyDown}>
      <ProjectPanel
        open
        variant="docked"
        projectId={mate.id}
        projectName={mate.name}
        workspacePath={workspacePath}
        defaultModelSelection={mate.modelSelection}
        onOpenCoordinator={() => {
          onClose();
          openTask(null);
        }}
        onOpenThread={openWorker}
        onOpenThreadSplit={openWorker}
        onOpenAutomation={(automationId) =>
          void navigate({ to: "/automations/$automationId", params: { automationId } })
        }
        onClose={onClose}
        handoffs={{
          onEdit: () => openEdit(mate.id),
          activity: <ActivityView mate={mate} />,
          library: <LibraryView mate={mate} />,
        }}
      />
    </div>
  );
}

/** A rounded card of rows, the first few shown and the rest behind Show more. */
function RowCard<Item extends { readonly id: string }>({
  title,
  items,
  renderRow,
}: {
  readonly title: string;
  readonly items: readonly Item[];
  readonly renderRow: (item: Item) => ReactNode;
}) {
  const { t } = useTranslation();
  const [shown, setShown] = useState(CARD_PAGE);
  return (
    <section className="mate-info__group">
      <h3 className="mate-info__group-title">{title}</h3>
      <div className="mate-info__card">
        <ul className="mate-info__rows">
          {items.slice(0, shown).map((item) => (
            <li key={item.id}>{renderRow(item)}</li>
          ))}
        </ul>
        {items.length > shown ? (
          <button
            type="button"
            className="mate-info__more"
            onClick={() => setShown((count) => count + MORE_PAGE)}
          >
            {t("mates:infoShowMore")}
          </button>
        ) : null}
      </div>
    </section>
  );
}

/** One row: a leading thumbnail or icon, a one-line title, a quiet trailing line. */
function InfoRow({
  lead,
  title,
  meta,
  hint,
  onOpen,
}: {
  readonly lead: ReactNode;
  readonly title: string;
  readonly meta?: string | null;
  /** The row's tooltip (the full title, a URL or a path). */
  readonly hint?: string;
  readonly onOpen: (() => void) | null;
}) {
  return (
    <button
      type="button"
      className="mate-info__row"
      title={hint ?? title}
      disabled={!onOpen}
      onClick={onOpen ?? undefined}
    >
      <span className="mate-info__lead">{lead}</span>
      <span className="mate-info__title">{title}</span>
      {meta ? <span className="mate-info__meta">{meta}</span> : null}
    </button>
  );
}

function EmptyLine({ children }: { readonly children: ReactNode }) {
  return <p className="mate-info__empty">{children}</p>;
}

// ── Library ──────────────────────────────────────────────────────────

const EMPTY_MESSAGES: readonly never[] = [];

function LibraryView({ mate }: { readonly mate: Mate }) {
  const { t } = useTranslation();
  const messages = useStore(
    useMemo(() => {
      const select = createThreadSelector(mate.threadId);
      return (state: Parameters<typeof select>[0]) => select(state)?.messages ?? EMPTY_MESSAGES;
    }, [mate.threadId]),
  );
  const items = useMemo(() => libraryItems(messages), [messages]);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<LibraryFilter>("all");
  const [order, setOrder] = useState<SortOrder>("newest");
  const now = useNowMs(true, TIME_TICK_MS);
  const groups = useMemo(
    () => groupByTime(filterLibrary(items, filter, query), now, order),
    [filter, items, now, order, query],
  );
  const sortLabel = t(order === "newest" ? "mates:infoSortNewest" : "mates:infoSortOldest");
  return (
    <div className="mate-info__view">
      <SearchInput
        type="search"
        nativeInput
        shape="capsule"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder={t("mates:infoSearch")}
        aria-label={t("mates:infoSearch")}
      />
      <div className="mate-info__filters">
        <FilterPillGroup
          ariaLabel={t("mates:infoKinds")}
          options={LIBRARY_FILTERS.map((value) => ({ value, label: t(FILTER_LABEL[value]) }))}
          value={filter}
          onChange={setFilter}
        />
        <IconButton
          icon="sort"
          kind="ghost"
          label={sortLabel}
          className="mate-info__sort"
          onClick={() => setOrder((value) => (value === "newest" ? "oldest" : "newest"))}
        />
      </div>
      {items.length === 0 ? (
        <EmptyLine>{t("mates:infoLibraryEmpty")}</EmptyLine>
      ) : groups.length === 0 ? (
        <EmptyLine>{t("mates:infoNoMatches")}</EmptyLine>
      ) : (
        groups.map((group) => (
          <RowCard
            key={`${group.key}:${filter}:${query}`}
            title={t(GROUP_LABEL[group.key])}
            items={group.items}
            renderRow={(item) => <LibraryRow item={item} />}
          />
        ))
      )}
    </div>
  );
}

function LibraryRow({ item }: { readonly item: LibraryItem }) {
  let lead: ReactNode;
  if (item.kind === "link") {
    lead = <SiteFavicon url={item.target} size={16} />;
  } else if (item.previewUrl) {
    lead = <img className="mate-info__thumb" src={item.previewUrl} alt="" loading="lazy" />;
  } else if (item.kind === "media") {
    lead = <CameraIcon className="size-4" aria-hidden />;
  } else {
    lead = <FileIcon className="size-4" aria-hidden />;
  }
  return (
    <InfoRow
      lead={lead}
      title={item.title}
      hint={item.target}
      onOpen={() =>
        item.kind === "link" ? openExternalLink(item.target) : flashMessageRow(item.messageId)
      }
    />
  );
}

// ── Activity ─────────────────────────────────────────────────────────

function ActivityView({ mate }: { readonly mate: Mate }) {
  const { t } = useTranslation();
  const data = useMatesStore((store) => store.data);
  const { data: automations } = useAutomations();
  const watches = useMemo(
    () => mateWatches(automations.definitions, mate.threadId),
    [automations.definitions, mate.threadId],
  );
  const items = useMemo(
    () =>
      mateActivity({
        threadId: mate.threadId,
        tasks: tasksForMate(data, mate.id),
        delegations: data.delegations,
        watches,
        runs: automations.runs,
      }),
    [automations.runs, mate.id, mate.threadId, data, watches],
  );
  const now = useNowMs(true, TIME_TICK_MS);
  const groups = useMemo(() => groupByTime(items, now, "newest"), [items, now]);
  const navigate = useNavigate();
  const openWatch = (automationId: string) =>
    void navigate({ to: "/automations/$automationId", params: { automationId } });

  if (watches.length === 0 && items.length === 0) {
    return <EmptyLine>{t("mates:infoActivityEmpty")}</EmptyLine>;
  }
  return (
    <div className="mate-info__view">
      {watches.length > 0 ? (
        <RowCard
          title={t("matesEditor:watches")}
          items={watches}
          renderRow={(watch) => <WatchRow watch={watch} onOpen={() => openWatch(watch.id)} />}
        />
      ) : null}
      {groups.map((group) => (
        <RowCard
          key={group.key}
          title={t(GROUP_LABEL[group.key])}
          items={group.items}
          renderRow={(item) => (
            <ActivityRow item={item} now={now} threadId={mate.threadId} onOpenWatch={openWatch} />
          )}
        />
      ))}
    </div>
  );
}

function WatchRow({
  watch,
  onOpen,
}: {
  readonly watch: AutomationDefinition;
  readonly onOpen: () => void;
}) {
  const { t } = useTranslation();
  return (
    <InfoRow
      lead={<EyeIcon className="size-4" aria-hidden />}
      title={watch.name}
      meta={watch.enabled ? formatCadenceLong(watch.schedule) : t("matesEditor:watchPaused")}
      onOpen={onOpen}
    />
  );
}

function ActivityRow({
  item,
  now,
  threadId,
  onOpenWatch,
}: {
  readonly item: ActivityItem;
  readonly now: number;
  readonly threadId: ThreadId;
  readonly onOpenWatch: (automationId: string) => void;
}) {
  const { t } = useTranslation();
  const openTask = useOpenTask();
  const openThreadLink = useOpenThreadLink();
  const peer = useMatesStore((store) =>
    item.kind === "handoff" ? mateByThreadId(store.data, item.peerThreadId) : null,
  );
  const when = formatRelativeTimeAgo(item.at, now);
  switch (item.kind) {
    case "task": {
      const worker = item.task.workerThreadId;
      return (
        <InfoRow
          lead={<ListChecksIcon className="size-4" aria-hidden />}
          title={item.title}
          meta={`${t(taskStateKey(item.task.state))} · ${when}`}
          onOpen={worker ? () => openTask(worker) : null}
        />
      );
    }
    case "handoff":
      return (
        <InfoRow
          lead={<MateFace mate={peer} size="card" still />}
          title={item.title}
          hint={t(item.direction === "out" ? "mates:infoHandoffTo" : "mates:infoHandoffFrom", {
            name: peer?.name ?? t("mates:removedMate"),
            brief: item.title,
          })}
          meta={`${t(delegationStateKey(item.delegation.state))} · ${when}`}
          onOpen={item.peerThreadId !== threadId ? () => openThreadLink(item.peerThreadId) : null}
        />
      );
    case "run":
      return (
        <InfoRow
          lead={<RunStatusIndicator status={item.run.status} />}
          title={item.title}
          meta={`${runStatusLabel(item.run.status)} · ${when}`}
          onOpen={() => onOpenWatch(item.run.automationId)}
        />
      );
  }
}
