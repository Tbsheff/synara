import type { PullRequestLabel } from "@synara/contracts";

import { Badge } from "~/components/ui/badge";
import { cn } from "~/lib/utils";
import { safeGitHubLabelColor } from "./pullRequestList.logic";

export function GitHubLabelDot({
  color,
  className,
}: {
  color: string | null | undefined;
  className?: string;
}) {
  return (
    <span
      aria-hidden
      className={cn("size-1.5 shrink-0 rounded-full bg-muted-foreground/50", className)}
      style={color ? { backgroundColor: color } : undefined}
    />
  );
}

export function GitHubLabelChips({
  labels,
  limit,
  wrap,
  className,
}: {
  labels: ReadonlyArray<PullRequestLabel>;
  limit?: number;
  wrap?: boolean;
  className?: string;
}) {
  if (labels.length === 0) return null;
  const shown = limit === undefined ? labels : labels.slice(0, limit);
  const hidden = labels.slice(shown.length);
  return (
    <span className={cn("flex min-w-0 items-center gap-1", wrap && "flex-wrap gap-1.5", className)}>
      {shown.map((label) => {
        const color = safeGitHubLabelColor(label.color);
        return (
          <Badge
            key={label.name}
            variant="outline"
            size="sm"
            className={
              wrap
                ? "h-auto max-w-full gap-1.5 rounded-md px-2 py-0.5 text-ui-sm whitespace-normal sm:h-auto sm:text-ui-sm"
                : "max-w-[9rem] gap-1 font-normal text-muted-foreground"
            }
            title={label.name}
          >
            <GitHubLabelDot
              color={color}
              className={wrap ? "size-2 ring-1 ring-foreground/15" : ""}
            />
            <span className={wrap ? "min-w-0 wrap-anywhere" : "truncate"}>{label.name}</span>
          </Badge>
        );
      })}
      {hidden.length > 0 ? (
        <Badge
          variant="outline"
          size="sm"
          className="font-normal text-muted-foreground"
          title={hidden.map((label) => label.name).join(", ")}
        >
          +{hidden.length}
        </Badge>
      ) : null}
    </span>
  );
}
