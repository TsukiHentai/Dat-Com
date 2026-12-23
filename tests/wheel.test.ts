import { test } from "node:test";
import assert from "node:assert/strict";
import {
  eligibleWheelCandidates,
  wheelBoundaryCrossing,
  wheelEasing,
  wheelIndexAtPointer,
  wheelNeedleKick,
  wheelPalette,
  wheelTargetRotation,
} from "../lib/wheel";

test("winner aligns with the pointer for 1, 2, 5, 12 and 20 people", () => {
  for (const count of [1, 2, 5, 12, 20]) {
    for (let winner = 0; winner < count; winner++) {
      const target = wheelTargetRotation(37.25, count, winner);
      assert.notEqual(target, null);
      assert.ok(target! - 37.25 >= 1800);
      assert.equal(wheelIndexAtPointer(target!, count), winner);
    }
  }
});

test("empty/invalid candidate counts cannot produce a winner target", () => {
  assert.equal(wheelTargetRotation(0, 0, 0), null);
  assert.equal(wheelIndexAtPointer(0, 0), null);
  assert.equal(wheelTargetRotation(0, 2, 2), null);
});

test("a subsequent spin uses the settled rotation and still lands on its winner", () => {
  const firstTarget = wheelTargetRotation(0, 5, 3);
  const nextTarget = wheelTargetRotation(firstTarget!, 12, 10);
  assert.ok(nextTarget! > firstTarget!);
  assert.ok(nextTarget! - firstTarget! >= 1800);
  assert.equal(wheelIndexAtPointer(nextTarget!, 12), 10);
});

test("easing slows to a stop and needle kick returns to zero", () => {
  assert.equal(wheelEasing(0), 0);
  assert.equal(wheelEasing(1), 1);
  assert.ok(wheelEasing(0.9) - wheelEasing(0.8) < wheelEasing(0.2) - wheelEasing(0.1));
  assert.equal(wheelNeedleKick(0, 20), 0);
  assert.equal(wheelNeedleKick(200, 20), 0);
  assert.ok(wheelNeedleKick(12, 20) < 0);
});

test("needle kick is triggered at a real slice boundary crossing", () => {
  assert.equal(wheelBoundaryCrossing(10, 20, 0, 16, 30, 0), null);
  const crossing = wheelBoundaryCrossing(20, 35, 10, 30, 30, 0);
  assert.ok(crossing);
  assert.equal(crossing.segment, 1);
  assert.ok(Math.abs(crossing.time - (10 + (10 / 15) * 20)) < 0.001);
});

test("exclusions, inactive members, non-eligible members, and non-orderers stay out", () => {
  const members = [
    { id: "a", active: true, eligible: true },
    { id: "b", active: true, eligible: true },
    { id: "c", active: false, eligible: true },
    { id: "d", active: true, eligible: false },
    { id: "e", active: true, eligible: true },
  ];
  const result = eligibleWheelCandidates(members, new Set(["a", "b", "c", "d"]), ["b"]);
  assert.deepEqual(result.map((member) => member.id), ["a"]);
});

test("approved pastel palette repeats only after all ten distinct slices", () => {
  assert.equal(wheelPalette.length, 10);
  assert.equal(new Set(wheelPalette).size, 10);
});
