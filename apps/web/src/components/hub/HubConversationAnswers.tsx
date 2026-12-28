import { useId, useState } from "react";

import { useTranslation } from "~/i18n";
import { CheckIcon, ChevronDownIcon, XIcon } from "~/lib/icons";
import { splitRecommendedOptionLabel } from "~/pendingUserInput";
import type { WorkLogUserInputExchangeItem } from "~/workLog";
import { formatHubDate } from "../chat/project/hubThreads.logic";
import { DisclosureRegion } from "../ui/DisclosureRegion";
import { HubTooltip } from "./HubTooltip";

export function HubAnsweredQuestions({
  items,
}: {
  readonly items: ReadonlyArray<WorkLogUserInputExchangeItem>;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-3">
      {items.map((item) => (
        <HubAnsweredQuestion key={item.id} item={item} />
      ))}
    </div>
  );
}

function HubAnsweredQuestion({ item }: { readonly item: WorkLogUserInputExchangeItem }) {
  const { t, formatLocale } = useTranslation();
  const [open, setOpen] = useState(false);
  const detailsId = useId();
  const answer = item.answer?.trim() || null;
  const chosen = answer === null || item.options.includes(answer) ? [answer] : answer.split(", ");
  const chosenIndexes = item.options.flatMap((option, index) =>
    chosen.includes(option) ? [index] : [],
  );
  const others = item.options.filter((_, index) => !chosenIndexes.includes(index));
  const chosenDescriptions = [
    ...new Set(chosenIndexes.flatMap((index) => item.optionDescriptions[index] ?? [])),
  ];
  const expandable = others.length > 0 || chosenDescriptions.length > 0;
  const letterOf = (option: string) => String.fromCharCode(65 + item.options.indexOf(option));
  return (
    <section aria-label={item.question} className="hub-answered-card">
      <div className="hub-answered-card__question">
        <p dir="auto">{item.question}</p>
        {expandable ? (
          <HubTooltip label={t("workspace:hubAnswerDetails")}>
            <button
              type="button"
              aria-label={t("workspace:hubAnswerDetails")}
              aria-expanded={open}
              aria-controls={detailsId}
              data-scroll-anchor-ignore
              className="hub-focus"
              onClick={() => setOpen(!open)}
            >
              <ChevronDownIcon aria-hidden className="size-4" />
            </button>
          </HubTooltip>
        ) : null}
      </div>
      <div className="hub-answered-card__choice">
        <div className="hub-answered-card__answer">
          {answer ? null : (
            <span aria-hidden className="hub-answered-card__tile">
              <XIcon className="size-4" />
            </span>
          )}
          {chosenIndexes.map((index) => (
            <span key={index} aria-hidden className="hub-answered-card__tile">
              {String.fromCharCode(65 + index)}
            </span>
          ))}
          {answer ? (
            <p dir="auto">{splitRecommendedOptionLabel(answer).label}</p>
          ) : (
            <p>
              {t("chat:closed")}
              <span className="text-hub-ink-2">
                {" · "}
                <time dateTime={item.resolvedAt}>
                  {formatHubDate(item.resolvedAt, Date.now(), formatLocale)}
                </time>
              </span>
            </p>
          )}
          {answer ? <CheckIcon aria-hidden className="size-4 shrink-0 text-hub-ink-2" /> : null}
        </div>
        {chosenDescriptions.length > 0 ? (
          <DisclosureRegion open={open}>
            <div id={others.length > 0 ? undefined : detailsId}>
              {chosenDescriptions.map((description) => (
                <p key={description} dir="auto" className="hub-answered-card__description">
                  {description}
                </p>
              ))}
            </div>
          </DisclosureRegion>
        ) : null}
      </div>
      {others.length > 0 ? (
        <DisclosureRegion open={open}>
          <ul id={detailsId} aria-label={t("workspace:hubOtherOptions")}>
            {others.map((option) => (
              <li key={option} dir="auto">
                <span aria-hidden>{letterOf(option)}</span>
                {splitRecommendedOptionLabel(option).label}
              </li>
            ))}
          </ul>
        </DisclosureRegion>
      ) : null}
    </section>
  );
}
