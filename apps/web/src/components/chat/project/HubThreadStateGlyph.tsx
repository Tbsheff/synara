import { HubStatusIcon } from "~/components/hub/HubStatusIcon";

import type { GroupThreadSectionId } from "./groupOverview.logic";

export function HubThreadStateGlyph({
  state,
  errored,
  className,
}: {
  readonly state: GroupThreadSectionId;
  readonly errored?: boolean | undefined;
  readonly className?: string | undefined;
}) {
  return (
    <HubStatusIcon
      state={errored && state === "waiting" ? "failed" : state}
      className={className}
    />
  );
}
