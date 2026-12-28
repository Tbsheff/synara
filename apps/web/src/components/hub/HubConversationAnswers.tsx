import { useId, useState } from "react";

import { useTranslation } from "~/i18n";
import { CheckIcon, ChevronDownIcon } from "~/lib/icons";
import { splitRecommendedOptionLabel } from "~/pendingUserInput";
import type { WorkLogUserInputExchangeItem } from "~/workLog";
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
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const detailsId = useId();
  const answer = item.answer?.trim() || null;
  const chosen = answer === null || item.options.includes(answer) ? [answer] : answer.split(", ");
  const chosenIndexes = item.options.flatMap((option, index) =>
    chosen.includes(option) ? [index] : [],
  );
  const others = item.options.filter((_, index) => !chosenIndexes.includes(index));
  const letterOf = (option: string) => String.fromCharCode(65 + item.options.indexOf(option));
  return (
    <section aria-label={item.question} className="hub-answered-card">
      <div className="hub-answered-card__question">
        <p dir="auto">{item.question}</p>
        {others.length > 0 ? (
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
      <div className="hub-answered-card__answer">
        {chosenIndexes.map((index) => (
          <span key={index} aria-hidden className="hub-answered-card__tile">
            {String.fromCharCode(65 + index)}
          </span>
        ))}
        <p dir="auto">{answer ? splitRecommendedOptionLabel(answer).label : t("chat:noAnswer")}</p>
        {answer ? <CheckIcon aria-hidden className="size-4 shrink-0 text-hub-ink-2" /> : null}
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
