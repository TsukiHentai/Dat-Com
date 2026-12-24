import { test } from "node:test";
import assert from "node:assert/strict";
import {
  shiftIsoDate,
  startOfVietnamWeek,
  vietnamDate,
  weekDates,
} from "../lib/calendar";

test("Vietnam date rolls over at UTC+7 and survives New Year", () => {
  assert.equal(vietnamDate(new Date("2026-12-27T16:59:59.999Z")), "2026-12-27");
  assert.equal(vietnamDate(new Date("2026-12-27T17:00:00.000Z")), "2026-12-28");
  assert.equal(vietnamDate(new Date("2026-12-31T17:00:00.000Z")), "2027-01-01");
  assert.equal(startOfVietnamWeek(vietnamDate(new Date("2026-12-27T17:00:00Z"))), "2026-12-28");
});

test("seven-day week navigation crosses month and year boundaries safely", () => {
  assert.deepEqual(weekDates("2026-12-28"), [
    "2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31",
    "2027-01-01", "2027-01-02", "2027-01-03",
  ]);
  assert.equal(shiftIsoDate("2026-12-28", -7), "2026-12-21");
  assert.equal(shiftIsoDate("2026-12-28", 7), "2027-01-04");
  assert.throws(() => weekDates("2026-12-29"), /Thứ Hai/);
  assert.throws(() => shiftIsoDate("2026-02-30", 1), /Ngày không hợp lệ/);
});
