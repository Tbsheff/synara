import type { ThreadId } from "@synara/contracts";

import { useTranslation } from "~/i18n";
import { CheckIcon, EllipsisIcon } from "~/lib/icons";
import {
  isHubWorkerThreadErrored,
  type HubWorkerHeaderStatusSpec,
  type HubWorkerSwitchGroup,
} from "../chat/project/hubWorkerPane.logic";
import {
  Menu,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuSeparator,
  MenuSub,
  MenuSubTrigger,
  MenuTrigger,
} from "../ui/menu";
import "./HubThread.css";
import { HubIconButton } from "./HubIconButton";
import { HubMenuPopup, HubMenuSubPopup } from "./HubMenuPopup";
import { HubStatusIcon } from "./HubStatusIcon";

export interface HubThreadMenuProps {
  readonly threadId: ThreadId;
  readonly previousThreadId: ThreadId | null;
  readonly nextThreadId: ThreadId | null;
  readonly switchGroups: readonly HubWorkerSwitchGroup[];
  readonly status: HubWorkerHeaderStatusSpec;
  readonly projectName: string | null;
  readonly branch: string | null;
  readonly pinned: boolean;
  readonly onPrewarmThread: (threadId: ThreadId) => void;
  readonly onSelectThread: (threadId: ThreadId) => void;
  readonly onOpenFull: () => void;
  readonly onOpenSplit?: (() => void) | undefined;
  readonly onOpenInNewWindow?: (() => void) | undefined;
  readonly onCopyLink: () => void;
  readonly onCopyThreadId: () => void;
  readonly onRename?: (() => void) | undefined;
  readonly onTogglePin?: (() => void) | undefined;
  readonly onResolve?: (() => void) | undefined;
  readonly onReopen?: (() => void) | undefined;
  readonly onDelete?: (() => void) | undefined;
  readonly keepFocusOnClose: () => boolean;
}

function SwitchThreadSubmenu({
  threadId,
  switchGroups,
  onPrewarmThread,
  onSelectThread,
}: Pick<HubThreadMenuProps, "threadId" | "switchGroups" | "onPrewarmThread" | "onSelectThread">) {
  const { t } = useTranslation();
  return (
    <MenuSub>
      <MenuSubTrigger>
        <span className="flex-1">{t("workspace:hubThreadSwitch")}</span>
      </MenuSubTrigger>
      <HubMenuSubPopup className="w-72">
        {switchGroups.map((group, index) => (
          <div key={group.section.id}>
            {index > 0 ? <MenuSeparator /> : null}
            <MenuGroup>
              <MenuGroupLabel>{t(group.section.labelKey)}</MenuGroupLabel>
              {group.rows.map((row) => {
                const selected = row.thread.id === threadId;
                const prewarm = selected ? undefined : () => onPrewarmThread(row.thread.id);
                const title =
                  row.thread.title.trim() || t("workspace:searchPalette_untitledThread");
                return (
                  <MenuItem
                    key={row.thread.id}
                    title={title}
                    onPointerEnter={prewarm}
                    onPointerDown={prewarm}
                    onClick={() => onSelectThread(row.thread.id)}
                  >
                    <HubStatusIcon
                      state={
                        group.section.id !== "resolved" && isHubWorkerThreadErrored(row.thread)
                          ? "failed"
                          : group.section.id
                      }
                    />
                    <span className="min-w-0 flex-1 truncate">{title}</span>
                    {row.projectName ? (
                      <span className="max-w-20 shrink-0 truncate text-hub-xs text-hub-ink-2">
                        {row.projectName}
                      </span>
                    ) : null}
                    {selected ? <CheckIcon aria-hidden className="size-4 shrink-0" /> : null}
                  </MenuItem>
                );
              })}
            </MenuGroup>
          </div>
        ))}
      </HubMenuSubPopup>
    </MenuSub>
  );
}

function ThreadDetails({
  status,
  projectName,
  branch,
}: Pick<HubThreadMenuProps, "status" | "projectName" | "branch">) {
  const { t } = useTranslation();
  const place = [projectName, branch].filter(Boolean).join(" · ");
  return (
    <div
      data-testid="hub-worker-status-pill"
      data-hub-worker-status={status.kind}
      className="flex flex-col gap-0.5 px-2.5 py-1 text-hub-sm text-hub-ink-2"
    >
      <span className="flex items-center gap-1.5">
        {status.kind === "loading" ? null : <HubStatusIcon state={status.kind} />}
        <span className="min-w-0">{t(status.labelKey)}</span>
      </span>
      {status.detail ? (
        <span className="break-words text-hub-xs text-hub-danger">{status.detail}</span>
      ) : null}
      {place ? (
        <span title={place} className="truncate text-hub-xs">
          {place}
        </span>
      ) : null}
    </div>
  );
}

export function HubThreadMenu(props: HubThreadMenuProps) {
  const { t } = useTranslation();
  const { previousThreadId, nextThreadId, switchGroups, onSelectThread, keepFocusOnClose } = props;
  const switchable = switchGroups.reduce((sum, group) => sum + group.rows.length, 0) > 1;
  return (
    <Menu>
      <MenuTrigger
        render={
          <HubIconButton
            label={t("common:moreOptions")}
            tooltipSide="bottom"
            data-testid="hub-thread-menu"
          >
            <EllipsisIcon aria-hidden className="size-[18px]!" />
          </HubIconButton>
        }
      />
      <HubMenuPopup
        align="end"
        className="hub-thread-menu max-w-60"
        finalFocus={() => !keepFocusOnClose()}
      >
        <MenuItem
          disabled={previousThreadId === null}
          onClick={() => previousThreadId && onSelectThread(previousThreadId)}
        >
          {t("workspace:hubThreadPrevious")}
        </MenuItem>
        <MenuItem
          disabled={nextThreadId === null}
          onClick={() => nextThreadId && onSelectThread(nextThreadId)}
        >
          {t("workspace:hubThreadNext")}
        </MenuItem>
        {switchable ? <SwitchThreadSubmenu {...props} /> : null}
        <MenuSeparator />
        {props.onOpenInNewWindow ? (
          <MenuItem onClick={props.onOpenInNewWindow}>
            {t("workspace:hubThreadOpenInNewWindow")}
          </MenuItem>
        ) : null}
        <MenuItem onClick={props.onOpenFull}>{t("workspace:hubThreadOpenFull")}</MenuItem>
        {props.onOpenSplit ? (
          <MenuItem onClick={props.onOpenSplit}>{t("workspace:openInSplitView")}</MenuItem>
        ) : null}
        <MenuSub>
          <MenuSubTrigger>
            <span className="flex-1">{t("workspace:hubThreadShare")}</span>
          </MenuSubTrigger>
          <HubMenuSubPopup>
            <MenuItem onClick={props.onCopyLink}>{t("computer:panel_copyLink")}</MenuItem>
            <MenuItem onClick={props.onCopyThreadId}>{t("workspace:copyThreadID")}</MenuItem>
          </HubMenuSubPopup>
        </MenuSub>
        <MenuSeparator />
        {props.onRename ? (
          <MenuItem onClick={props.onRename}>{t("workspace:rename")}</MenuItem>
        ) : null}
        {props.onTogglePin ? (
          <MenuItem data-testid="hub-worker-pin" onClick={props.onTogglePin}>
            {t(props.pinned ? "workspace:hubThreadUnpin" : "workspace:hubThreadPin")}
          </MenuItem>
        ) : null}
        {props.onResolve ? (
          <MenuItem data-testid="hub-worker-resolve" onClick={props.onResolve}>
            {t("workspace:hubThreadResolve")}
          </MenuItem>
        ) : null}
        {props.onReopen ? (
          <MenuItem data-testid="hub-worker-reopen" onClick={props.onReopen}>
            {t("git:reopen")}
          </MenuItem>
        ) : null}
        {props.onDelete ? (
          <>
            <MenuSeparator />
            <MenuItem variant="destructive" onClick={props.onDelete}>
              {t("workspace:hubThreadDelete")}
            </MenuItem>
          </>
        ) : null}
        <MenuSeparator />
        <ThreadDetails
          status={props.status}
          projectName={props.projectName}
          branch={props.branch}
        />
      </HubMenuPopup>
    </Menu>
  );
}
