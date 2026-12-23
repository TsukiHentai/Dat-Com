import { test } from "node:test";
import assert from "node:assert/strict";
import {
  advanceWheelNeedle,
  eligibleWheelCandidates,
  wheelBoundaryCrossings,
  wheelEasing,
  wheelIndexAtPointer,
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

test("easing is monotonic with zero start/end speed and continuous phase transitions", () => {
  assert.equal(wheelEasing(0), 0);
  assert.equal(wheelEasing(1), 1);
  let previous = 0;
  for (let index = 1; index <= 1000; index++) {
    const value = wheelEasing(index / 1000);
    assert.ok(value >= previous);
    previous = value;
  }
  const h = 0.00001;
  const derivativeBefore = (point: number) => (wheelEasing(point) - wheelEasing(point - h)) / h;
  const derivativeAfter = (point: number) => (wheelEasing(point + h) - wheelEasing(point)) / h;
  for (const transition of [0.08, 0.58])
    assert.ok(Math.abs(derivativeBefore(transition) - derivativeAfter(transition)) < 0.002);
  assert.ok(derivativeAfter(0) < 0.001);
  assert.ok((1 - wheelEasing(1 - h)) / h < 0.001);
});

test("needle receives a continuous damped impulse at every crossed slice boundary", () => {
  assert.deepEqual(wheelBoundaryCrossings(10, 20, 0, 16, 30, 0), []);
  const crossings = wheelBoundaryCrossings(20, 55, 10, 30, 18, 1);
  assert.deepEqual(crossings.map((crossing) => crossing.segment), [2, 3]);
  assert.ok(Math.abs(crossings[0].time - (10 + (16 / 35) * 20)) < 0.001);
  assert.ok(crossings[1].time > crossings[0].time);

  const resting = { angle: 0, velocity: 0 };
  const firstKick = advanceWheelNeedle(resting, 16, 20);
  assert.ok(firstKick.angle < 0);
  const secondImpulse = advanceWheelNeedle(firstKick, 0, 20);
  assert.equal(secondImpulse.angle, firstKick.angle);
  assert.ok(secondImpulse.velocity < firstKick.velocity);
  const settled = advanceWheelNeedle(secondImpulse, 1200);
  assert.equal(settled.angle, 0);
  assert.equal(settled.velocity, 0);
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
