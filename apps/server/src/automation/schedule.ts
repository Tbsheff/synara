import { createHash } from "node:crypto";

import type { AutomationId, AutomationSchedule } from "@synara/contracts";

const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * 60 * MINUTE_MS;
const MAX_CRON_SEARCH_DAYS = 2922;
const CRON_SPACING_CYCLE_DAYS = 366;
const TIMEZONE_FORMATTER_CACHE_LIMIT = 64;

const timezoneFormatterCache = new Map<string, Intl.DateTimeFormat>();

export interface AutomationScheduleJitterContext {
  readonly installSalt: string;
  readonly automationId: AutomationId;
}

function scheduleUsesJitter(schedule: AutomationSchedule): boolean {
  return (
    schedule.type === "daily" ||
    schedule.type === "weekdays" ||
    schedule.type === "weekly" ||
    schedule.type === "cron"
  );
}

export function deterministicAutomationJitterSeconds(input: {
  readonly installSalt: string;
  readonly automationId: AutomationId;
}): number {
  const digest = createHash("sha256")
    .update(`${input.installSalt}:${input.automationId}`, "utf8")
    .digest();
  let remainder = 0;
  for (const byte of digest) {
    remainder = (remainder * 256 + byte) % 120;
  }
  return remainder;
}

function scheduleJitterMilliseconds(
  schedule: AutomationSchedule,
  context: AutomationScheduleJitterContext | undefined,
): number {
  if (!context || !scheduleUsesJitter(schedule)) {
    return 0;
  }
  return deterministicAutomationJitterSeconds(context) * 1_000;
}

function applyScheduleJitter(occurrence: string | null, jitterMilliseconds: number): string | null {
  return occurrence === null
    ? null
    : new Date(Date.parse(occurrence) + jitterMilliseconds).toISOString();
}

function parseTimeOfDay(value: string) {
  const [hoursRaw = "0", minutesRaw = "0"] = value.split(":");
  return {
    hours: Number.parseInt(hoursRaw, 10),
    minutes: Number.parseInt(minutesRaw, 10),
  };
}

function formatTimeOfDay(hours: number, minutes: number): string {
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

function requireValidDate(value: string, label: string): Date {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new Error(`Invalid automation schedule ${label}: ${value}`);
  }
  return date;
}

function timezoneFormatter(timezone: string): Intl.DateTimeFormat {
  const cached = timezoneFormatterCache.get(timezone);
  if (cached) {
    return cached;
  }
  let formatter: Intl.DateTimeFormat;
  try {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    });
    formatter.format(new Date());
  } catch {
    throw new Error(`Invalid automation schedule timezone: ${timezone}`);
  }
  if (timezoneFormatterCache.size >= TIMEZONE_FORMATTER_CACHE_LIMIT) {
    const oldestKey = timezoneFormatterCache.keys().next().value;
    if (oldestKey) {
      timezoneFormatterCache.delete(oldestKey);
    }
  }
  timezoneFormatterCache.set(timezone, formatter);
  return formatter;
}

function assertValidTimezone(timezone: string): void {
  timezoneFormatter(timezone);
}

function localPartsFor(date: Date, timezone: string) {
  const parts = timezoneFormatter(timezone).formatToParts(date);
  const byType = new Map(parts.map((part) => [part.type, part.value]));
  return {
    year: Number.parseInt(byType.get("year") ?? "0", 10),
    month: Number.parseInt(byType.get("month") ?? "0", 10),
    day: Number.parseInt(byType.get("day") ?? "0", 10),
    hour: Number.parseInt(byType.get("hour") ?? "0", 10),
    minute: Number.parseInt(byType.get("minute") ?? "0", 10),
    second: Number.parseInt(byType.get("second") ?? "0", 10),
  };
}

function timezoneOffsetMs(date: Date, timezone: string): number {
  const parts = localPartsFor(date, timezone);
  const asUtc = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
  );
  return asUtc - date.getTime();
}

function zonedWallClockToUtc(input: {
  readonly timezone: string;
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly timeOfDay: string;
}): Date | null {
  const { hours, minutes } = parseTimeOfDay(input.timeOfDay);
  const naiveUtcMs = Date.UTC(input.year, input.month - 1, input.day, hours, minutes, 0, 0);
  const firstPass = new Date(naiveUtcMs - timezoneOffsetMs(new Date(naiveUtcMs), input.timezone));
  const secondPass = new Date(naiveUtcMs - timezoneOffsetMs(firstPass, input.timezone));
  const roundTrip = localPartsFor(secondPass, input.timezone);
  return roundTrip.year === input.year &&
    roundTrip.month === input.month &&
    roundTrip.day === input.day &&
    roundTrip.hour === hours &&
    roundTrip.minute === minutes
    ? secondPass
    : null;
}

function addLocalDays(
  parts: { readonly year: number; readonly month: number; readonly day: number },
  days: number,
) {
  const utc = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + days, 12, 0, 0, 0));
  return {
    year: utc.getUTCFullYear(),
    month: utc.getUTCMonth() + 1,
    day: utc.getUTCDate(),
  };
}

function dayOfWeekForLocalDate(input: {
  readonly year: number;
  readonly month: number;
  readonly day: number;
}) {
  return new Date(Date.UTC(input.year, input.month - 1, input.day, 12, 0, 0, 0)).getUTCDay();
}

function computeNextZonedWallClockRunAt(
  schedule: Extract<AutomationSchedule, { type: "daily" | "weekdays" | "weekly" }>,
  from: Date,
): string | null {
  const timezone = schedule.timezone;
  if (!timezone) {
    const { hours, minutes } = parseTimeOfDay(schedule.timeOfDay);
    const candidate = new Date(from);
    candidate.setUTCSeconds(0, 0);
    candidate.setUTCHours(hours, minutes, 0, 0);

    if (schedule.type === "daily") {
      if (candidate.getTime() <= from.getTime()) {
        candidate.setTime(candidate.getTime() + DAY_MS);
      }
      return candidate.toISOString();
    }

    if (schedule.type === "weekdays") {
      while (
        candidate.getTime() <= from.getTime() ||
        candidate.getUTCDay() === 0 ||
        candidate.getUTCDay() === 6
      ) {
        candidate.setTime(candidate.getTime() + DAY_MS);
      }
      return candidate.toISOString();
    }

    const daysUntilTarget = (schedule.dayOfWeek - candidate.getUTCDay() + 7) % 7;
    candidate.setTime(candidate.getTime() + daysUntilTarget * DAY_MS);
    if (candidate.getTime() <= from.getTime()) {
      candidate.setTime(candidate.getTime() + 7 * DAY_MS);
    }
    return candidate.toISOString();
  }

  const localStart = localPartsFor(from, timezone);
  for (let offset = 0; offset <= 370; offset += 1) {
    const localDate = addLocalDays(localStart, offset);
    const localDow = dayOfWeekForLocalDate(localDate);
    if (schedule.type === "weekdays" && (localDow === 0 || localDow === 6)) {
      continue;
    }
    if (schedule.type === "weekly" && localDow !== schedule.dayOfWeek) {
      continue;
    }
    const candidate = zonedWallClockToUtc({
      timezone,
      ...localDate,
      timeOfDay: schedule.timeOfDay,
    });
    if (candidate && candidate.getTime() > from.getTime()) {
      return candidate.toISOString();
    }
  }
  return null;
}

interface CronField {
  readonly values: ReadonlySet<number>;
  readonly isWildcard: boolean;
}

function sortedCronValues(field: CronField): readonly number[] {
  return Array.from(field.values).toSorted((left, right) => left - right);
}

function parseCronInteger(
  raw: string | undefined,
  name: string,
  errorReason: "bad step" | "out of range",
): number {
  if (!raw || !/^\d+$/.test(raw)) {
    throw new Error(`Invalid cron ${name}: ${errorReason}`);
  }
  return Number(raw);
}

const CRON_DAY_OF_WEEK_NAMES = new Map([
  ["sun", 0],
  ["mon", 1],
  ["tue", 2],
  ["wed", 3],
  ["thu", 4],
  ["fri", 5],
  ["sat", 6],
]);

function parseCronDayOfWeekValue(
  raw: string | undefined,
  name: string,
  errorReason: "bad step" | "out of range",
): number {
  const namedValue = raw ? CRON_DAY_OF_WEEK_NAMES.get(raw.toLowerCase()) : undefined;
  if (namedValue !== undefined) {
    return namedValue;
  }
  return parseCronInteger(raw, name, errorReason);
}

function normalizeCronDayOfWeekValue(value: number): number {
  return value === 7 ? 0 : value;
}

function parseCronField(
  raw: string,
  min: number,
  max: number,
  name: string,
  parseValue = parseCronInteger,
  normalizeValue = (value: number) => value,
): CronField {
  const values = new Set<number>();
  let isWildcard = false;
  for (const token of raw.split(",")) {
    const part = token.trim();
    if (!part) {
      throw new Error(`Invalid cron ${name}: empty token`);
    }
    const stepParts = part.split("/");
    if (stepParts.length > 2) {
      throw new Error(`Invalid cron ${name}: bad step`);
    }
    const [rangePart = "", stepPart] = stepParts;
    const step = stepPart === undefined ? 1 : parseCronInteger(stepPart, name, "bad step");
    if (!Number.isInteger(step) || step <= 0) {
      throw new Error(`Invalid cron ${name}: bad step`);
    }
    // Only a literal `*` is unrestricted for DOM/DOW cron semantics; `*/2` is still a filter.
    if (rangePart === "*" && stepPart === undefined) {
      isWildcard = true;
    }
    const rangeParts = rangePart === "*" ? [String(min), String(max)] : rangePart.split("-");
    if (rangeParts.length > 2) {
      throw new Error(`Invalid cron ${name}: out of range`);
    }
    const [startRaw, endRaw] = rangeParts;
    const start = parseValue(startRaw, name, "out of range");
    const end = parseValue(endRaw ?? startRaw, name, "out of range");
    if (
      !Number.isInteger(start) ||
      !Number.isInteger(end) ||
      start < min ||
      end > max ||
      start > end
    ) {
      throw new Error(`Invalid cron ${name}: out of range`);
    }
    for (let value = start; value <= end; value += step) {
      values.add(normalizeValue(value));
    }
  }
  return { values, isWildcard };
}

function parseCronExpression(expression: string) {
  const fields = expression.trim().split(/\s+/);
  if (fields.length !== 5) {
    throw new Error("Cron schedules must use a constrained 5-field expression.");
  }
  return {
    minute: parseCronField(fields[0] ?? "", 0, 59, "minute"),
    hour: parseCronField(fields[1] ?? "", 0, 23, "hour"),
    dayOfMonth: parseCronField(fields[2] ?? "", 1, 31, "day-of-month"),
    month: parseCronField(fields[3] ?? "", 1, 12, "month"),
    dayOfWeek: parseCronField(
      fields[4] ?? "",
      0,
      7,
      "day-of-week",
      parseCronDayOfWeekValue,
      normalizeCronDayOfWeekValue,
    ),
  };
}

function cronDayMatches(
  cron: ReturnType<typeof parseCronExpression>,
  parts: { readonly year: number; readonly month: number; readonly day: number },
): boolean {
  const dayOfMonthMatches = cron.dayOfMonth.values.has(parts.day);
  const dayOfWeekMatches = cron.dayOfWeek.values.has(dayOfWeekForLocalDate(parts));
  if (cron.dayOfMonth.isWildcard || cron.dayOfWeek.isWildcard) {
    return dayOfMonthMatches && dayOfWeekMatches;
  }
  return dayOfMonthMatches || dayOfWeekMatches;
}

function computeNextCronRunAt(
  schedule: Extract<AutomationSchedule, { type: "cron" }>,
  from: Date,
): string | null {
  assertValidTimezone(schedule.timezone);
  const cron = parseCronExpression(schedule.expression);
  const localStart = localPartsFor(from, schedule.timezone);
  const hours = sortedCronValues(cron.hour);
  const minutes = sortedCronValues(cron.minute);

  // Search by local calendar slots, not UTC minutes: sparse cron expressions can be months away and would block validation for seconds.
  for (let dayOffset = 0; dayOffset <= MAX_CRON_SEARCH_DAYS; dayOffset += 1) {
    const localDate = addLocalDays(localStart, dayOffset);
    if (!cron.month.values.has(localDate.month) || !cronDayMatches(cron, localDate)) {
      continue;
    }

    for (const hour of hours) {
      if (dayOffset === 0 && hour < localStart.hour) {
        continue;
      }
      for (const minute of minutes) {
        if (dayOffset === 0 && hour === localStart.hour && minute <= localStart.minute) {
          continue;
        }
        const candidate = zonedWallClockToUtc({
          timezone: schedule.timezone,
          ...localDate,
          timeOfDay: formatTimeOfDay(hour, minute),
        });
        if (candidate && candidate.getTime() > from.getTime()) {
          return candidate.toISOString();
        }
      }
    }
  }
  return null;
}

export function computeNextAutomationRunAt(
  schedule: AutomationSchedule,
  fromIso: string,
  jitterContext?: AutomationScheduleJitterContext,
): string | null {
  if (schedule.type === "manual" || schedule.type === "project-event") {
    return null;
  }

  const from = requireValidDate(fromIso, "timestamp");

  if (schedule.type === "once") {
    const runAt = requireValidDate(schedule.runAt, "runAt");
    return runAt.getTime() > from.getTime() ? runAt.toISOString() : null;
  }

  if (schedule.type === "interval") {
    return new Date(from.getTime() + schedule.everySeconds * 1000).toISOString();
  }

  // Search from the original schedule phase, not the jittered occurrence, or a long offset skips slots of a dense cron.
  const jitterMilliseconds = scheduleJitterMilliseconds(schedule, jitterContext);
  const baseFrom = new Date(from.getTime() - jitterMilliseconds);
  if (schedule.type === "cron") {
    return applyScheduleJitter(computeNextCronRunAt(schedule, baseFrom), jitterMilliseconds);
  }

  return applyScheduleJitter(
    computeNextZonedWallClockRunAt(schedule, baseFrom),
    jitterMilliseconds,
  );
}

export function computeNextAutomationRunAtAfter(
  schedule: AutomationSchedule,
  fromIso: string,
  notBeforeIso: string,
  jitterContext?: AutomationScheduleJitterContext,
): string | null {
  if (schedule.type === "manual" || schedule.type === "project-event") {
    return null;
  }

  if (schedule.type === "once") {
    return null;
  }

  if (schedule.type === "interval") {
    const from = requireValidDate(fromIso, "timestamp");
    const notBefore = Date.parse(notBeforeIso);
    const floor = Number.isFinite(notBefore) ? notBefore : from.getTime();
    const stepMs = schedule.everySeconds * 1000;
    let next = from.getTime() + stepMs;
    if (next <= floor) {
      const missed = Math.ceil((floor - next + 1) / stepMs);
      next += missed * stepMs;
    }
    return new Date(next).toISOString();
  }

  return computeNextAutomationRunAt(schedule, notBeforeIso, jitterContext);
}

function findCronBoundarySlot(input: {
  readonly timezone: string;
  readonly localDate: { readonly year: number; readonly month: number; readonly day: number };
  readonly hours: readonly number[];
  readonly minutes: readonly number[];
  readonly fromMs: number;
  readonly reverse: boolean;
}): Date | null {
  const hourStep = input.reverse ? -1 : 1;
  const hourStart = input.reverse ? input.hours.length - 1 : 0;
  const minuteStep = input.reverse ? -1 : 1;
  const minuteStart = input.reverse ? input.minutes.length - 1 : 0;

  for (let hourIdx = hourStart; hourIdx >= 0 && hourIdx < input.hours.length; hourIdx += hourStep) {
    const hour = input.hours[hourIdx]!;
    for (
      let minuteIdx = minuteStart;
      minuteIdx >= 0 && minuteIdx < input.minutes.length;
      minuteIdx += minuteStep
    ) {
      const minute = input.minutes[minuteIdx]!;
      const candidate = zonedWallClockToUtc({
        timezone: input.timezone,
        ...input.localDate,
        timeOfDay: formatTimeOfDay(hour, minute),
      });
      if (candidate && candidate.getTime() > input.fromMs) {
        return candidate;
      }
    }
  }
  return null;
}

function shouldStopCronSpacingSearch(input: {
  readonly dayOffset: number;
  readonly firstMatchingDayOffset: number | null;
  readonly minSpacingMs: number;
}): boolean {
  if (input.firstMatchingDayOffset === null) {
    return input.dayOffset > MAX_CRON_SEARCH_DAYS;
  }
  const maxDayOffset = Number.isFinite(input.minSpacingMs)
    ? input.firstMatchingDayOffset + CRON_SPACING_CYCLE_DAYS
    : input.firstMatchingDayOffset + MAX_CRON_SEARCH_DAYS;
  return input.dayOffset > maxDayOffset;
}

function computeCronIntraDayMinimumSpacingMs(input: {
  readonly timezone: string;
  readonly localDate: { readonly year: number; readonly month: number; readonly day: number };
  readonly hours: readonly number[];
  readonly minutes: readonly number[];
  readonly fromMs: number;
  readonly currentMinSpacingMs: number;
}): number {
  let minSpacingMs = input.currentMinSpacingMs;
  let intraPrevMs: number | null = null;
  for (const hour of input.hours) {
    for (const minute of input.minutes) {
      const candidate = zonedWallClockToUtc({
        timezone: input.timezone,
        ...input.localDate,
        timeOfDay: formatTimeOfDay(hour, minute),
      });
      const candidateMs = candidate?.getTime();
      if (candidateMs === undefined || candidateMs <= input.fromMs) {
        continue;
      }
      if (intraPrevMs !== null) {
        const gap = candidateMs - intraPrevMs;
        if (gap > 0 && gap < minSpacingMs) {
          minSpacingMs = gap;
          if (minSpacingMs <= MINUTE_MS) {
            return minSpacingMs;
          }
        }
      }
      intraPrevMs = candidateMs;
    }
  }
  return minSpacingMs;
}

function computeCronMinimumSpacingSeconds(
  schedule: Extract<AutomationSchedule, { type: "cron" }>,
  from: Date,
): number | null {
  assertValidTimezone(schedule.timezone);
  const cron = parseCronExpression(schedule.expression);
  const localStart = localPartsFor(from, schedule.timezone);
  const hours = sortedCronValues(cron.hour);
  const minutes = sortedCronValues(cron.minute);
  const fromMs = from.getTime();
  const hasMultipleSlotsPerDay = hours.length * minutes.length > 1;

  let firstMatchingDayOffset: number | null = null;
  let checkedFullMatchingDay = false;
  let prevOccurrenceMs: number | null = null;
  let minSpacingMs = Number.POSITIVE_INFINITY;

  for (
    let dayOffset = 0;
    !shouldStopCronSpacingSearch({ dayOffset, firstMatchingDayOffset, minSpacingMs });
    dayOffset += 1
  ) {
    const localDate = addLocalDays(localStart, dayOffset);
    if (!cron.month.values.has(localDate.month) || !cronDayMatches(cron, localDate)) {
      continue;
    }

    const firstSlot = findCronBoundarySlot({
      timezone: schedule.timezone,
      localDate,
      hours,
      minutes,
      fromMs,
      reverse: false,
    });
    if (!firstSlot) {
      continue;
    }
    const lastSlot = hasMultipleSlotsPerDay
      ? (findCronBoundarySlot({
          timezone: schedule.timezone,
          localDate,
          hours,
          minutes,
          fromMs,
          reverse: true,
        }) ?? firstSlot)
      : firstSlot;

    firstMatchingDayOffset ??= dayOffset;

    if (prevOccurrenceMs !== null) {
      const crossDayGap = firstSlot.getTime() - prevOccurrenceMs;
      if (crossDayGap > 0 && crossDayGap < minSpacingMs) {
        minSpacingMs = crossDayGap;
      }
    }

    if (minSpacingMs <= MINUTE_MS) {
      return minSpacingMs / 1000;
    }

    if (hasMultipleSlotsPerDay) {
      const isDstTransitionDay =
        timezoneOffsetMs(firstSlot, schedule.timezone) !==
        timezoneOffsetMs(lastSlot, schedule.timezone);
      if (dayOffset === 0 || !checkedFullMatchingDay || isDstTransitionDay) {
        minSpacingMs = computeCronIntraDayMinimumSpacingMs({
          timezone: schedule.timezone,
          localDate,
          hours,
          minutes,
          fromMs,
          currentMinSpacingMs: minSpacingMs,
        });
        if (minSpacingMs <= MINUTE_MS) {
          return minSpacingMs / 1000;
        }
        if (dayOffset > 0 && !isDstTransitionDay) {
          checkedFullMatchingDay = true;
        }
      }
    }

    prevOccurrenceMs = lastSlot.getTime();
  }

  return Number.isFinite(minSpacingMs) && minSpacingMs > 0 ? minSpacingMs / 1000 : null;
}

export function computeAutomationScheduleSpacingSeconds(
  schedule: AutomationSchedule,
  fromIso: string,
): number | null {
  if (schedule.type === "manual" || schedule.type === "once" || schedule.type === "project-event") {
    return null;
  }
  const from = requireValidDate(fromIso, "timestamp");
  if (schedule.type === "interval") {
    return schedule.everySeconds;
  }
  if (schedule.type === "cron") {
    return computeCronMinimumSpacingSeconds(schedule, from);
  }

  let prev = computeNextAutomationRunAt(schedule, fromIso);
  if (prev === null) {
    return null;
  }
  let minSpacingMs = Number.POSITIVE_INFINITY;
  const maxPairs = schedule.type === "weekdays" ? 5 : 2;
  for (let pair = 0; pair < maxPairs; pair += 1) {
    const next = computeNextAutomationRunAtAfter(schedule, prev, prev);
    if (next === null) {
      break;
    }
    const spacingMs = Date.parse(next) - Date.parse(prev);
    if (Number.isFinite(spacingMs) && spacingMs > 0 && spacingMs < minSpacingMs) {
      minSpacingMs = spacingMs;
    }
    prev = next;
  }
  return Number.isFinite(minSpacingMs) && minSpacingMs > 0 ? minSpacingMs / 1000 : null;
}
