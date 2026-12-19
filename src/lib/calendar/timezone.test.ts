import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CalendarDateSchema,
  CalendarTimeSchema,
  DEFAULT_CREATOR_TIMEZONE,
  DEFAULT_PLANNED_TIME_IST,
  TimezoneAllowlistSchema,
  formatZonedDateTime,
  getCalendarMonthWindow,
  getCalendarWeekWindow,
  getDefaultPlannedDateTime,
  parsePlannedSlotToUtc,
  toZonedDateKey,
  toZonedTimeString,
  zonedDateTimeToUtc,
} from "./timezone";

test("IST midnight boundary conversions map accurately between IST date keys and UTC", () => {
  // 2026-12-15 00:15 IST == 2026-12-14 18:45 UTC
  const earlyMorningUtc = zonedDateTimeToUtc("2026-12-15", "00:15", "Asia/Kolkata");
  assert.equal(earlyMorningUtc.toISOString(), "2026-12-14T18:45:00.000Z");
  assert.equal(toZonedDateKey(earlyMorningUtc, "Asia/Kolkata"), "2026-12-15");
  assert.equal(toZonedTimeString(earlyMorningUtc, "Asia/Kolkata"), "00:15");
  assert.equal(formatZonedDateTime(earlyMorningUtc, "Asia/Kolkata"), "15 Dec 2026, 00:15 IST");

  // 2026-12-15 05:29 IST == 2026-12-14 23:59 UTC
  const preUtcMidnight = parsePlannedSlotToUtc({
    date: "2026-12-15",
    time: "05:29",
    timezone: "Asia/Kolkata",
  });
  assert.equal(preUtcMidnight.toISOString(), "2026-12-14T23:59:00.000Z");
  assert.equal(toZonedDateKey(preUtcMidnight, "Asia/Kolkata"), "2026-12-15");
  assert.equal(toZonedTimeString(preUtcMidnight, "Asia/Kolkata"), "05:29");

  // 2026-12-15 23:45 IST == 2026-12-15 18:15 UTC
  const lateNightUtc = zonedDateTimeToUtc("2026-12-15", "23:45", "Asia/Kolkata");
  assert.equal(lateNightUtc.toISOString(), "2026-12-15T18:15:00.000Z");
  assert.equal(toZonedDateKey(lateNightUtc, "Asia/Kolkata"), "2026-12-15");
  assert.equal(toZonedTimeString(lateNightUtc, "Asia/Kolkata"), "23:45");
  assert.equal(formatZonedDateTime(lateNightUtc, "Asia/Kolkata"), "15 Dec 2026, 23:45 IST");
});

test("rejects invalid calendar dates, invalid 24h times, and non-allowlisted timezones", () => {
  assert.equal(CalendarDateSchema.safeParse("2026-02-30").success, false);
  assert.equal(CalendarDateSchema.safeParse("2026-04-31").success, false);
  assert.equal(CalendarDateSchema.safeParse("2025-02-29").success, false);
  assert.equal(CalendarDateSchema.safeParse("2024-02-29").success, true);
  assert.equal(CalendarDateSchema.safeParse("2026-12-18").success, true);

  assert.equal(CalendarTimeSchema.safeParse("24:00").success, false);
  assert.equal(CalendarTimeSchema.safeParse("12:60").success, false);
  assert.equal(CalendarTimeSchema.safeParse("9:00").success, false);
  assert.equal(CalendarTimeSchema.safeParse("00:00").success, true);
  assert.equal(CalendarTimeSchema.safeParse("19:00").success, true);
  assert.equal(CalendarTimeSchema.safeParse("23:59").success, true);

  assert.equal(TimezoneAllowlistSchema.safeParse("America/New_York").success, false);
  assert.equal(TimezoneAllowlistSchema.safeParse("Asia/Kolkata").success, true);
  assert.throws(() => zonedDateTimeToUtc("2026-02-30", "19:00", "Asia/Kolkata"));
  assert.throws(() => zonedDateTimeToUtc("2026-12-18", "19:00", "UTC"));
});

test("month and week calendar windows compute Monday-first grids and ±14h UTC query bounds", () => {
  // Dec 2026: Dec 1 is Tuesday -> Monday grid starts 2026-11-30; Dec 31 is Thursday -> Sunday grid ends 2027-01-03
  const monthWindow = getCalendarMonthWindow("2026-12-15", DEFAULT_CREATOR_TIMEZONE);
  assert.equal(monthWindow.gridStartKey, "2026-11-30");
  assert.equal(monthWindow.gridEndKey, "2027-01-03");
  assert.equal(monthWindow.dateKeys.length, 35);
  assert.equal(monthWindow.dateKeys[0], "2026-11-30");
  assert.equal(monthWindow.dateKeys[monthWindow.dateKeys.length - 1], "2027-01-03");
  assert.ok(monthWindow.utcQueryStart.getTime() < monthWindow.rangeStartUtc.getTime());
  assert.ok(monthWindow.utcQueryEnd.getTime() > monthWindow.rangeEndUtc.getTime());

  // Week containing 2026-12-16 (Wednesday) -> Mon 2026-12-14 to Sun 2026-12-20
  const weekWindow = getCalendarWeekWindow("2026-12-16", DEFAULT_CREATOR_TIMEZONE);
  assert.equal(weekWindow.weekStartKey, "2026-12-14");
  assert.equal(weekWindow.weekEndKey, "2026-12-20");
  assert.deepEqual(weekWindow.dateKeys, [
    "2026-12-14",
    "2026-12-15",
    "2026-12-16",
    "2026-12-17",
    "2026-12-18",
    "2026-12-19",
    "2026-12-20",
  ]);
});

test("default planned date helper uses 19:00 IST convenience default in the future", () => {
  const now = new Date("2026-12-15T10:00:00.000Z");
  const slot = getDefaultPlannedDateTime(now);
  assert.equal(DEFAULT_PLANNED_TIME_IST, "19:00");
  assert.equal(slot.time, "19:00");
  assert.equal(slot.timezone, "Asia/Kolkata");
  assert.equal(slot.date, "2026-12-16");
  assert.ok(slot.utcDate.getTime() > now.getTime());
});
