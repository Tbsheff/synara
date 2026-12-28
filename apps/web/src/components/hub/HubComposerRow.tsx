import type { ReactNode, Ref } from "react";

import "./hubComposer.css";

export function HubComposerRow({
  ref,
  options,
  children,
}: {
  readonly ref?: Ref<HTMLDivElement>;
  readonly options: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <div ref={ref} data-chat-composer-status-row="" className="hub-composer-row @container">
      <div data-hub-composer-options="" className="flex min-w-0 items-center gap-1">
        {options}
      </div>
      <div className="ml-auto flex min-w-0 shrink items-center gap-1">{children}</div>
    </div>
  );
}
