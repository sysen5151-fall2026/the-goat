import assert from "node:assert/strict";
import test from "node:test";
import { nycHolidayFor } from "./nyc-holidays.ts";

void test("fixed and floating NYC holidays", () => {
  assert.equal(nycHolidayFor("2026-11-26")?.name, "Thanksgiving Day");
  assert.equal(nycHolidayFor("2027-11-25")?.name, "Thanksgiving Day");
  assert.equal(nycHolidayFor("2026-12-25")?.severity, "closures");
  assert.equal(nycHolidayFor("2027-01-01")?.name, "New Year's Day");
  assert.equal(nycHolidayFor("2027-05-31")?.name, "Memorial Day");
  assert.equal(nycHolidayFor("2027-09-06")?.name, "Labor Day");
  assert.equal(nycHolidayFor("2026-11-27"), null);
  assert.equal(nycHolidayFor("not-a-date"), null);
});
