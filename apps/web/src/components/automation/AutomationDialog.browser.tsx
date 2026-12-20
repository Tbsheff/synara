import "../../index.css";

import { ProjectId, type ModelSelection } from "@synara/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";

import {
  applyScheduleToForm,
  AutomationDialog,
  formFromDefinition,
  type AutomationFormState,
} from "../../routes/-automations.shared";
import type { Project } from "../../types";

vi.mock("../../nativeApi", () => ({
  readNativeApi: () => null,
  ensureNativeApi: () => {
    throw new Error("Unexpected native API call in AutomationDialog browser test");
  },
  readNativeApiServerCapability: () => false,
}));

const PROJECT_ID = ProjectId.makeUnsafe("project-browser-1");
const MODEL_SELECTION: ModelSelection = { provider: "codex", model: "gpt-5-codex" };
const PROJECTS: Project[] = [
  {
    id: PROJECT_ID,
    name: "Demo",
    cwd: "/demo",
    defaultModelSelection: MODEL_SELECTION,
  } as Project,
];

function AutomationDialogHarness({
  initialForm,
  onSubmit,
}: {
  readonly initialForm: AutomationFormState;
  readonly onSubmit: () => void;
}) {
  const [form, setForm] = useState(initialForm);
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { retry: false },
        },
      }),
  );
  return (
    <QueryClientProvider client={queryClient}>
      <AutomationDialog
        open
        form={form}
        projects={PROJECTS}
        threads={[]}
        onOpenChange={() => undefined}
        onFormChange={setForm}
        onSubmit={onSubmit}
        busy={false}
      />
    </QueryClientProvider>
  );
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("AutomationDialog one-time schedule validation", () => {
  it("blocks submit with a status message for nonexistent one-time wall times (S1-83)", async () => {
    const onSubmit = vi.fn();
    const springGapNonexistent = new Date(2028, 2, 12, 2, 30, 0, 0).getHours() !== 2;
    const invalidOnceRunAt = springGapNonexistent ? "2028-03-12T02:30" : "2028-02-30T10:00";
    const initialForm: AutomationFormState = {
      ...formFromDefinition(null, PROJECT_ID, MODEL_SELECTION),
      name: "Report",
      prompt: "check builds",
      scheduleKind: "once",
      onceRunAt: invalidOnceRunAt,
    };

    await render(<AutomationDialogHarness initialForm={initialForm} onSubmit={onSubmit} />);

    await expect.element(page.getByRole("status")).toHaveTextContent("Set a valid time");
    const createButton = page.getByRole("button", { name: "Create", exact: true });
    await expect.element(createButton).toBeDisabled();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("enables submit for a valid one-time schedule created from an exact ISO instant (S1-82)", async () => {
    const onSubmit = vi.fn();
    const initialForm = applyScheduleToForm(
      {
        ...formFromDefinition(null, PROJECT_ID, MODEL_SELECTION),
        name: "Check builds",
        prompt: "check builds",
      },
      { type: "once", runAt: "2027-11-07T08:30:00.000Z" },
    );

    await render(<AutomationDialogHarness initialForm={initialForm} onSubmit={onSubmit} />);

    const createButton = page.getByRole("button", { name: "Create", exact: true });
    await expect.element(createButton).toBeEnabled();
    await createButton.click();
    expect(onSubmit).toHaveBeenCalledOnce();
  });
});
