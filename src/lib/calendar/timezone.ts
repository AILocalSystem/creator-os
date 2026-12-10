// Pure, deterministic IST (Asia/Kolkata) <-> UTC calendar date/time utilities.
// Client-safe: never import `@/lib/db`, `@/lib/env`, or Node-only APIs here.
import { z } from "zod";
import {
  ALLOWED_PLANNER_TIMEZONES,
  DEFAULT_CREATOR_TIMEZONE,
  DEFAULT_PLANNED_TIME_IST,
  TIMEZONE_ALLOWLIST,
  type AllowedPlannerTimezone,
  type CreatorTimezone,
} from "@/lib/studio/constants";

export {
  ALLOWED_PLANNER_TIMEZONES,
  DEFAULT_CREATOR_TIMEZONE,
  DEFAULT_PLANNED_TIME_IST,
  TIMEZONE_ALLOWLIST,
  type AllowedPlannerTimezone,
  type CreatorTimezone,
};

const TIMEZONE_OFFSET_MINUTES: Record<CreatorTimezone, number> = {
  "Asia/Kolkata": 330, // UTC+05:30 fixed offset, zero DST
};

const TIMEZONE_SHORT_LABELS: Record<CreatorTimezone, string> = {
  "Asia/Kolkata": "IST",
};

const MONTH_SHORT_NAMES = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

const QUERY_BUFFER_MS = 14 * 60 * 60 * 1000; // ±14h UTC DB query buffer

export const CalendarDateSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must use YYYY-MM-DD format")
  .refine((value) => isValidDateKey(value), {
    message: "Invalid calendar date",
  });

export const CalendarTimeSchema = z
  .string()
  .trim()
  .regex(/^\d{2}:\d{2}$/, "Time must use 24-hour HH:mm format")
  .refine((value) => isValidTimeKey(value), {
    message: "Invalid 24-hour time",
  });

export const TimezoneAllowlistSchema = z.enum(TIMEZONE_ALLOWLIST);
export const PlannerTimezoneSchema = TimezoneAllowlistSchema;

export function assertAllowlistedTimezone(
  timezone: string | null | undefined
): CreatorTimezone {
  const candidate = timezone ?? DEFAULT_CREATOR_TIMEZONE;
  if (!(TIMEZONE_ALLOWLIST as readonly string[]).includes(candidate)) {
    throw new Error(
      `Unsupported timezone "${candidate}". Allowed timezones: ${TIMEZONE_ALLOWLIST.join(", ")}.`
    );
  }
  return candidate as CreatorTimezone;
}

export function parseDateKey(dateKey: string): {
  year: number;
  month: number;
  day: number;
} {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey.trim());
  if (!match) {
    throw new Error(`Invalid calendar date "${dateKey}". Expected YYYY-MM-DD.`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  if (month < 1 || month > 12 || day < 1 || day > 31) {
    throw new Error(`Invalid calendar date "${dateKey}".`);
  }

  const probe = new Date(Date.UTC(year, month - 1, day));
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== day
  ) {
    throw new Error(`Invalid calendar date "${dateKey}".`);
  }

  return { year, month, day };
}

export function isValidDateKey(dateKey: string): boolean {
  try {
    parseDateKey(dateKey);
    return true;
  } catch {
    return false;
  }
}

export function parseTimeKey(timeKey: string): {
  hour: number;
  minute: number;
} {
  const match = /^(\d{2}):(\d{2})$/.exec(timeKey.trim());
  if (!match) {
    throw new Error(`Invalid time "${timeKey}". Expected 24-hour HH:mm.`);
  }
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) {
    throw new Error(`Invalid 24-hour time "${timeKey}".`);
  }
  return { hour, minute };
}

export function isValidTimeKey(timeKey: string): boolean {
  try {
    parseTimeKey(timeKey);
    return true;
  } catch {
    return false;
  }
}

export function formatDateKey(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function addDaysToDateKey(dateKey: string, deltaDays: number): string {
  const { year, month, day } = parseDateKey(dateKey);
  const shifted = new Date(Date.UTC(year, month - 1, day + deltaDays));
  return formatDateKey(
    shifted.getUTCFullYear(),
    shifted.getUTCMonth() + 1,
    shifted.getUTCDate()
  );
}

/**
 * Converts a local calendar slot `{ date, time, timezone }` into a canonical
 * UTC `Date`, completely independent of `process.env.TZ` and host OS locale.
 */
export function parsePlannedSlotToUtc(input: {
  date: string;
  time: string;
  timezone?: string | null;
}): Date {
  const tz = assertAllowlistedTimezone(input.timezone);
  const { year, month, day } = parseDateKey(input.date);
  const { hour, minute } = parseTimeKey(input.time);
  const offsetMinutes = TIMEZONE_OFFSET_MINUTES[tz];
  const utcMs =
    Date.UTC(year, month - 1, day, hour, minute, 0, 0) - offsetMinutes * 60_000;
  return new Date(utcMs);
}

export function zonedDateTimeToUtc(
  dateStr: string,
  timeStr: string,
  timeZone: string | null | undefined = DEFAULT_CREATOR_TIMEZONE
): Date {
  return parsePlannedSlotToUtc({
    date: dateStr,
    time: timeStr,
    timezone: timeZone,
  });
}

export function assertFuturePlannedDate(
  utcDate: Date,
  now: Date = new Date()
): void {
  if (!Number.isFinite(utcDate.getTime()) || utcDate.getTime() <= now.getTime()) {
    throw new Error("Choose a future date and time in IST");
  }
}

function toValidDate(date: Date | string): Date {
  const parsed = date instanceof Date ? date : new Date(date);
  if (!Number.isFinite(parsed.getTime())) {
    throw new Error("Invalid Date value");
  }
  return parsed;
}

function getZonedParts(
  date: Date | string,
  timezone: string | null | undefined = DEFAULT_CREATOR_TIMEZONE
): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  timezone: CreatorTimezone;
} {
  const tz = assertAllowlistedTimezone(timezone);
  const parsed = toValidDate(date);
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });

  const parts = formatter.formatToParts(parsed);
  const getPart = (type: Intl.DateTimeFormatPartTypes): number => {
    const raw = parts.find((p) => p.type === type)?.value;
    return Number(raw);
  };

  return {
    year: getPart("year"),
    month: getPart("month"),
    day: getPart("day"),
    hour: getPart("hour"),
    minute: getPart("minute"),
    timezone: tz,
  };
}

export function toZonedDateKey(
  date: Date | string,
  timezone: string | null | undefined = DEFAULT_CREATOR_TIMEZONE
): string {
  const parts = getZonedParts(date, timezone);
  return formatDateKey(parts.year, parts.month, parts.day);
}

export function toZonedTimeKey(
  date: Date | string,
  timezone: string | null | undefined = DEFAULT_CREATOR_TIMEZONE
): string {
  const parts = getZonedParts(date, timezone);
  return `${String(parts.hour).padStart(2, "0")}:${String(parts.minute).padStart(2, "0")}`;
}

export function toZonedTimeString(
  utcDate: Date | string,
  timeZone: string | null | undefined = DEFAULT_CREATOR_TIMEZONE
): string {
  return toZonedTimeKey(utcDate, timeZone);
}

export function getTodayDateKey(
  timeZone: string | null | undefined = DEFAULT_CREATOR_TIMEZONE,
  now: Date = new Date()
): string {
  return toZonedDateKey(now, timeZone);
}

export function formatZonedDateTime(
  date: Date | string,
  timezone: string | null | undefined = DEFAULT_CREATOR_TIMEZONE
): string {
  const parts = getZonedParts(date, timezone);
  const monthLabel = MONTH_SHORT_NAMES[parts.month - 1] ?? "Jan";
  const tzLabel = TIMEZONE_SHORT_LABELS[parts.timezone];
  const dayPadded = String(parts.day).padStart(2, "0");
  const timeStr = `${String(parts.hour).padStart(2, "0")}:${String(parts.minute).padStart(2, "0")}`;
  return `${dayPadded} ${monthLabel} ${parts.year}, ${timeStr} ${tzLabel}`;
}

function buildDateRangeDetails(
  startDateKey: string,
  endDateKey: string,
  timezone: CreatorTimezone
) {
  const dateKeys: string[] = [];
  let cursor = startDateKey;
  while (cursor <= endDateKey) {
    dateKeys.push(cursor);
    cursor = addDaysToDateKey(cursor, 1);
  }

  const rangeStartUtc = parsePlannedSlotToUtc({
    date: startDateKey,
    time: "00:00",
    timezone,
  });
  const nextDayStartUtc = parsePlannedSlotToUtc({
    date: addDaysToDateKey(endDateKey, 1),
    time: "00:00",
    timezone,
  });
  const rangeEndUtc = new Date(nextDayStartUtc.getTime() - 1);

  return {
    startDateKey,
    endDateKey,
    dateKeys,
    rangeStartUtc,
    rangeEndUtc,
    queryStartUtc: new Date(rangeStartUtc.getTime() - QUERY_BUFFER_MS),
    queryEndUtc: new Date(rangeEndUtc.getTime() + QUERY_BUFFER_MS),
  };
}

/**
 * Returns full Monday–Sunday IST calendar weeks covering `year` / `month` (1-based),
 * along with exact UTC bounds and ±14h DB query buffer bounds.
 */
export function getMonthGridRange(
  year: number,
  month: number,
  timezone: string | null | undefined = DEFAULT_CREATOR_TIMEZONE
) {
  const tz = assertAllowlistedTimezone(timezone);
  if (!Number.isInteger(year) || year < 1970 || year > 2200) {
    throw new Error(`Invalid year: ${year}`);
  }
  if (!Number.isInteger(month) || month < 1 || month > 12) {
    throw new Error(`Invalid month: ${month}. Expected 1–12.`);
  }

  const firstOfMonth = formatDateKey(year, month, 1);
  const nextMonthFirst =
    month === 12
      ? formatDateKey(year + 1, 1, 1)
      : formatDateKey(year, month + 1, 1);
  const lastOfMonth = addDaysToDateKey(nextMonthFirst, -1);

  const firstDayDow = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  const mondayOffsetStart = (firstDayDow + 6) % 7;
  const startDateKey = addDaysToDateKey(firstOfMonth, -mondayOffsetStart);

  const lastParsed = parseDateKey(lastOfMonth);
  const lastDayDow = new Date(
    Date.UTC(lastParsed.year, lastParsed.month - 1, lastParsed.day)
  ).getUTCDay();
  const sundayOffsetEnd = 6 - ((lastDayDow + 6) % 7);
  const endDateKey = addDaysToDateKey(lastOfMonth, sundayOffsetEnd);

  return {
    year,
    month,
    monthKey: `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}`,
    timezone: tz,
    ...buildDateRangeDetails(startDateKey, endDateKey, tz),
  };
}

/**
 * Returns the Monday–Sunday IST week containing `anchorDateKey` (`YYYY-MM-DD`).
 */
export function getWeekGridRange(
  anchorDateKey: string,
  timezone: string | null | undefined = DEFAULT_CREATOR_TIMEZONE
) {
  const tz = assertAllowlistedTimezone(timezone);
  const { year, month, day } = parseDateKey(anchorDateKey);
  const dow = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  const mondayOffset = (dow + 6) % 7;
  const startDateKey = addDaysToDateKey(anchorDateKey, -mondayOffset);
  const endDateKey = addDaysToDateKey(startDateKey, 6);

  return {
    anchorDateKey,
    timezone: tz,
    ...buildDateRangeDetails(startDateKey, endDateKey, tz),
  };
}

export function getAgendaRange(
  anchorDateKey: string,
  days = 60,
  timezone: string | null | undefined = DEFAULT_CREATOR_TIMEZONE
) {
  const tz = assertAllowlistedTimezone(timezone);
  parseDateKey(anchorDateKey);
  const safeDays = Math.max(1, Math.min(365, Math.floor(days)));
  const endDateKey = addDaysToDateKey(anchorDateKey, safeDays - 1);

  return {
    anchorDateKey,
    timezone: tz,
    ...buildDateRangeDetails(anchorDateKey, endDateKey, tz),
  };
}

/**
 * Convenience default planned slot (next IST day at 19:00 IST) — strictly a
 * neutral UI preset, never presented as an AI best-time recommendation.
 */
export function getDefaultPlannedDateTime(
  now: Date = new Date(),
  timezone: string | null | undefined = DEFAULT_CREATOR_TIMEZONE
): {
  date: string;
  time: string;
  timezone: CreatorTimezone;
  utcDate: Date;
} {
  const tz = assertAllowlistedTimezone(timezone);
  const todayIst = toZonedDateKey(now, tz);
  const tomorrowIst = addDaysToDateKey(todayIst, 1);
  const utcDate = parsePlannedSlotToUtc({
    date: tomorrowIst,
    time: DEFAULT_PLANNED_TIME_IST,
    timezone: tz,
  });

  return {
    date: tomorrowIst,
    time: DEFAULT_PLANNED_TIME_IST,
    timezone: tz,
    utcDate,
  };
}

export function getCalendarMonthWindow(
  anchorDateKey: string,
  timeZone: string | null | undefined = DEFAULT_CREATOR_TIMEZONE
) {
  const { year, month } = parseDateKey(anchorDateKey);
  const range = getMonthGridRange(year, month, timeZone);
  return {
    ...range,
    gridStartKey: range.startDateKey,
    gridEndKey: range.endDateKey,
    utcQueryStart: range.queryStartUtc,
    utcQueryEnd: range.queryEndUtc,
  };
}

export function getCalendarWeekWindow(
  anchorDateKey: string,
  timeZone: string | null | undefined = DEFAULT_CREATOR_TIMEZONE
) {
  const range = getWeekGridRange(anchorDateKey, timeZone);
  return {
    ...range,
    weekStartKey: range.startDateKey,
    weekEndKey: range.endDateKey,
    utcQueryStart: range.queryStartUtc,
    utcQueryEnd: range.queryEndUtc,
  };
}
