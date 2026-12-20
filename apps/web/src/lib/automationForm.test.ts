import { afterEach, describe, expect, it, vi } from "vitest";

import {
  applyScheduleToForm,
  automationCronExpressionError,
  automationFormSubmitBlockReason,
  automationOnceRunAtError,
  automationTimezoneError,
  createInputFromForm,
  formFromDefinition,
  isFormSubmittable,
  parseDatetimeLocal,
  scheduleFromForm,
} from "./automationForm";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("automationCronExpressionError", () => {
  it("accepts structurally valid 5-field expressions", () => {
    expect(automationCronExpressionError("* * * * *")).toBeNull();
    expect(automationCronExpressionError("*/15 9-17 * * 1-5")).toBeNull();
    expect(automationCronExpressionError("0 0 1,15 * *")).toBeNull();
    expect(automationCronExpressionError("  30 4 * * 0  ")).toBeNull();
  });

  it("rejects the wrong field count", () => {
    expect(automationCronExpressionError("")).not.toBeNull();
    expect(automationCronExpressionError("* * * *")).not.toBeNull();
    expect(automationCronExpressionError("* * * * * *")).not.toBeNull();
  });

  it("rejects fields with characters outside the cron vocabulary", () => {
    expect(automationCronExpressionError("every 5 min * *")).not.toBeNull();
    expect(automationCronExpressionError("0 0 * * MON")).not.toBeNull();
  });
});

describe("automationTimezoneError", () => {
  it("accepts real IANA zones", () => {
    expect(automationTimezoneError("Europe/Rome")).toBeNull();
    expect(automationTimezoneError("UTC")).toBeNull();
    expect(automationTimezoneError("  America/New_York  ")).toBeNull();
  });

  it("rejects an empty value — committing it would unrender the row for good", () => {
    expect(automationTimezoneError("")).toBe("Add a timezone");
    expect(automationTimezoneError("   ")).toBe("Add a timezone");
  });

  it("rejects unknown zones", () => {
    expect(automationTimezoneError("Europe/Atlantis")).toBe("Unknown timezone");
    expect(automationTimezoneError("not a zone")).toBe("Unknown timezone");
  });
});

describe("one-time schedule DST fold and gap handling", () => {
  it("preserves the second fall-back hour instant through form round-trip (S1-82)", () => {
    vi.stubEnv("TZ", "America/Denver");
    const runAt = "2027-11-07T08:30:00.000Z";
    const base = {
      ...formFromDefinition(null, "project-1"),
      name: "Check builds",
      prompt: "check builds",
    };
    const form = applyScheduleToForm(base, { type: "once", runAt });

    expect(form.onceRunAt).toBe("2027-11-07T01:30");
    expect(scheduleFromForm(form)).toEqual({ type: "once", runAt });
    expect(createInputFromForm(form).schedule).toEqual({ type: "once", runAt });

    const edited = { ...form, onceRunAt: "2027-11-07T03:00" };
    expect(scheduleFromForm(edited)).toEqual({
      type: "once",
      runAt: "2027-11-07T10:00:00.000Z",
    });
  });

  it("blocks nonexistent spring-forward local times and impossible calendar dates (S1-83)", () => {
    vi.stubEnv("TZ", "America/Denver");
    expect(parseDatetimeLocal("2028-03-12T02:30")).toBeNull();
    expect(automationOnceRunAtError("2028-03-12T02:30")).toBe("Set a valid time");
    expect(parseDatetimeLocal("2028-02-30T10:00")).toBeNull();
    expect(automationOnceRunAtError("")).toBe("Pick a run time");

    const gapForm = {
      ...formFromDefinition(null, "project-1"),
      name: "Report",
      prompt: "check builds",
      scheduleKind: "once" as const,
      onceRunAt: "2028-03-12T02:30",
    };
    expect(automationFormSubmitBlockReason(gapForm, [], new Set())).toBe("Set a valid time");
    expect(isFormSubmittable(gapForm)).toBe(false);

    const validForm = { ...gapForm, onceRunAt: "2028-03-12T03:30" };
    expect(automationFormSubmitBlockReason(validForm, [], new Set())).toBeNull();
    expect(isFormSubmittable(validForm)).toBe(true);
  });
});
