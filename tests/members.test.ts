import { test } from "node:test";
import assert from "node:assert/strict";
import {
  duplicateOrderedMemberNames,
  matchesMemberSearch,
  memberIdentityKey,
  memberNameConflict,
  uniqueMemberChoices,
} from "../lib/members";

test("identity key folds case and Unicode composition, but preserves accents", () => {
  const composed = "Huấn";
  const decomposed = composed.normalize("NFD");
  assert.equal(memberIdentityKey(composed), memberIdentityKey("HUẤN"));
  assert.equal(memberIdentityKey(composed), memberIdentityKey("huấn"));
  assert.equal(memberIdentityKey(composed), memberIdentityKey(decomposed));
  assert.equal(memberIdentityKey("  Huấn\t  "), memberIdentityKey("huấn"));
  assert.notEqual(memberIdentityKey("Huấn"), memberIdentityKey("Huan"));
});

test("search is accent-insensitive while duplicate identity remains accent-sensitive", () => {
  assert.equal(matchesMemberSearch("Huấn", "huan"), true);
  assert.equal(matchesMemberSearch("Đức", "duc"), true);
  assert.equal(matchesMemberSearch("Huan", "huan"), true);
  assert.notEqual(memberIdentityKey("Huấn"), memberIdentityKey("Huan"));
});

test("picker deduplicates by identity, preferring selected ID then an existing order", () => {
  const members = [
    { id: "a", name: "Huấn", active: true },
    { id: "b", name: "HUẤN", active: true },
    { id: "c", name: "Huan", active: true },
    { id: "d", name: "Người nghỉ", active: false },
  ];
  const selected = uniqueMemberChoices(members, new Set(["b", "d"]), "a");
  assert.deepEqual(selected.map((choice) => choice.member.id), ["a", "c", "d"]);
  assert.deepEqual(selected[0].duplicateOrderIds, ["b"]);
  const unselected = uniqueMemberChoices(members, new Set(["b", "d"]));
  assert.equal(unselected.find((choice) => choice.member.id === "b")?.member.id, "b");
  assert.equal(unselected.some((choice) => choice.member.id === "a"), false);
  assert.equal(unselected.some((choice) => choice.member.id === "d"), true);
});

test("legacy duplicate orders are reported without mutating member records", () => {
  const members = [
    { id: "legacy-a", name: "Huấn", active: true },
    { id: "legacy-b", name: "HUẤN", active: false },
  ];
  const before = structuredClone(members);
  const choices = uniqueMemberChoices(members, new Set(["legacy-a", "legacy-b"]));
  assert.deepEqual(choices[0].duplicateOrderIds, ["legacy-a", "legacy-b"]);
  assert.deepEqual(members, before);
});

test("soft-deleted members leave the picker, can be restored, and keep legacy order history", () => {
  const members = [
    { id: "a", name: "Huấn", active: true },
    { id: "b", name: "HUẤN", active: false },
  ];
  const orders = new Set(["a", "b"]);
  const beforeOrders = [...orders];
  const activePicker = () =>
    uniqueMemberChoices(members.filter((member) => member.active), orders);

  assert.deepEqual(activePicker().map((choice) => choice.member.id), ["a"]);
  assert.deepEqual(duplicateOrderedMemberNames(members, orders), ["Huấn"]);

  members[0].active = false;
  assert.equal(activePicker().length, 0);
  members[0].active = true;
  members[1].active = true;
  assert.deepEqual(activePicker().map((choice) => choice.member.id), ["a"]);
  assert.deepEqual([...orders], beforeOrders);
});

test("admin duplicate guard checks inactive records, case, whitespace, and composed Unicode", () => {
  const records = [
    { id: "a", name: "Huấn", active: false },
    { id: "b", name: "An", active: true },
  ];
  assert.equal(memberNameConflict("  HUẤN ", records)?.id, "a");
  assert.equal(memberNameConflict("An", records, "b"), undefined);
  assert.equal(memberNameConflict("Huan", records), undefined);
  assert.equal(memberNameConflict("Hua\u0302\u0301n", records)?.id, "a");
});
