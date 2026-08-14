import assert from "node:assert/strict";
import test from "node:test";

import {
  datesOverlap,
  editedActionType,
  releasePlatforms,
  targetPlatforms,
  validIsoDate,
} from "../lib/domain.ts";

test("each OTA booking produces block tasks for the other two OTAs", () => {
  assert.deepEqual(targetPlatforms("Airbnb"), ["MMT", "Booking.com"]);
  assert.deepEqual(targetPlatforms("MMT"), ["Airbnb", "Booking.com"]);
  assert.deepEqual(targetPlatforms("Booking.com"), ["Airbnb", "MMT"]);
});

test("a manual booking produces block tasks for all three OTAs", () => {
  assert.deepEqual(targetPlatforms("Manual"), ["Airbnb", "MMT", "Booking.com"]);
});

test("release tasks include the OTA source and completed targets without duplicates", () => {
  assert.deepEqual(releasePlatforms("MMT", ["Airbnb", "MMT", "Airbnb"]), ["MMT", "Airbnb"]);
  assert.deepEqual(releasePlatforms("Booking.com", []), ["Booking.com"]);
});

test("manual reservations never generate an unblock task for Manual", () => {
  assert.deepEqual(releasePlatforms("Manual", ["Airbnb", "Manual", "Booking.com"]), ["Airbnb", "Booking.com"]);
});

test("edited stays update only platforms that were already blocked", () => {
  assert.equal(editedActionType("MMT", "Airbnb", []), "Block");
  assert.equal(editedActionType("Booking.com", "Airbnb", ["Booking.com"]), "Update");
  assert.equal(editedActionType("Airbnb", "Airbnb", []), "Update");
});

test("ISO date validation rejects impossible and malformed calendar dates", () => {
  assert.equal(validIsoDate("2026-08-21"), true);
  assert.equal(validIsoDate("2026-02-29"), false);
  assert.equal(validIsoDate("2026-13-01"), false);
  assert.equal(validIsoDate("21/08/2026"), false);
  assert.equal(validIsoDate(""), false);
});

test("date overlap follows checkout-is-free semantics", () => {
  assert.equal(datesOverlap("2026-08-20", "2026-08-25", "2026-08-24", "2026-08-27"), true);
  assert.equal(datesOverlap("2026-08-20", "2026-08-25", "2026-08-25", "2026-08-27"), false);
  assert.equal(datesOverlap("2026-08-20", "2026-08-25", "2026-08-18", "2026-08-20"), false);
});
