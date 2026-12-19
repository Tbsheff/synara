import { useSearch } from "@tanstack/react-router";

import {
  diffRouteSearchEquals,
  type DiffRouteSearch,
  parseDiffRouteSearch,
} from "../diffRouteSearch";

function createStableDiffRouteSearchSelector() {
  let previous: DiffRouteSearch | null = null;
  return (search: Record<string, unknown>): DiffRouteSearch => {
    const next = parseDiffRouteSearch(search);
    if (previous && diffRouteSearchEquals(previous, next)) {
      return previous;
    }
    previous = next;
    return next;
  };
}

const selectStableDiffRouteSearch = createStableDiffRouteSearchSelector();

type ChatViewRouteSearch = Pick<DiffRouteSearch, "splitViewId" | "panel">;

function createStableChatViewRouteSearchSelector() {
  let previous: ChatViewRouteSearch | null = null;
  return (search: Record<string, unknown>): ChatViewRouteSearch => {
    const parsed = parseDiffRouteSearch(search);
    if (
      previous &&
      previous.splitViewId === parsed.splitViewId &&
      previous.panel === parsed.panel
    ) {
      return previous;
    }
    previous = {
      ...(parsed.splitViewId ? { splitViewId: parsed.splitViewId } : {}),
      ...(parsed.panel ? { panel: parsed.panel } : {}),
    };
    return previous;
  };
}

const selectStableChatViewRouteSearch = createStableChatViewRouteSearchSelector();

// parseDiffRouteSearch returns a new object; keep one stable selector since TanStack structural sharing fails on the Effect-branded TurnId.
export function useDiffRouteSearch() {
  return useSearch({
    strict: false,
    select: selectStableDiffRouteSearch,
  });
}

export function useChatViewRouteSearch() {
  return useSearch({
    strict: false,
    select: selectStableChatViewRouteSearch,
  });
}
