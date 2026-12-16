import { cn } from "~/lib/utils";
import styles from "./ArcRadioCards.module.css";

export interface ArcChoiceOption {
  readonly label: string;
  readonly description?: string | undefined;
  readonly message?: string | undefined;
}

export function ArcRadioCards({
  prompt,
  options,
  selectedIndex,
  disabled,
  onSelect,
  className,
}: {
  readonly prompt?: string | undefined;
  readonly options: ReadonlyArray<ArcChoiceOption>;
  readonly selectedIndex: number | null;
  readonly disabled: boolean;
  readonly onSelect: (index: number) => void;
  readonly className?: string;
}) {
  return (
    <div className={cn(styles.group, className)}>
      {prompt ? <div className={styles.prompt}>{prompt}</div> : null}
      <div className={styles.cards}>
        {options.map((option, index) => {
          const isSelected = selectedIndex === index;
          const isDisabled = disabled || (selectedIndex !== null && !isSelected);
          return (
            <button
              key={`${option.label}:${index}`}
              type="button"
              disabled={isDisabled}
              aria-pressed={selectedIndex === null ? undefined : isSelected}
              onClick={() => onSelect(index)}
              className={cn(styles.card, isSelected && styles.cardSelected)}
            >
              <span className={styles.shortcut} aria-hidden="true">
                {index + 1}
              </span>
              <span className={styles.copy}>
                <span className={styles.label}>{option.label}</span>
                {option.description && option.description !== option.label ? (
                  <span className={styles.description}>{option.description}</span>
                ) : null}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
