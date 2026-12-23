import { fold } from "./domain";

export type MemberRecord = { id: string; name: string; active: boolean };
export type MemberChoice<T extends MemberRecord> = {
  member: T;
  duplicateOrderIds: string[];
};

export function memberIdentityKey(name: string) {
  return name
    .normalize("NFC")
    .trim()
    .replace(/\s+/g, " ")
    .toLocaleLowerCase("vi");
}

export function memberNameConflict<T extends { id: string; name: string }>(
  name: string,
  members: T[],
  exceptId?: string,
) {
  const identity = memberIdentityKey(name);
  return members.find(
    (member) =>
      member.id !== exceptId && memberIdentityKey(member.name) === identity,
  );
}

export function uniqueMemberChoices<T extends MemberRecord>(
  members: T[],
  orderedMemberIds: ReadonlySet<string>,
  preferredId = "",
): MemberChoice<T>[] {
  const groups = new Map<string, T[]>();
  for (const member of members) {
    const identity = memberIdentityKey(member.name);
    groups.set(identity, [...(groups.get(identity) || []), member]);
  }
  const choices: MemberChoice<T>[] = [];
  for (const group of groups.values()) {
    const ordered = group
      .filter((member) => orderedMemberIds.has(member.id))
      .sort((a, b) => a.id.localeCompare(b.id));
    const visible = group
      .filter((member) => member.active || orderedMemberIds.has(member.id))
      .sort((a, b) => a.id.localeCompare(b.id));
    if (!visible.length) continue;
    const member =
      visible.find((candidate) => candidate.id === preferredId) ||
      ordered[0] ||
      visible[0];
    choices.push({ member, duplicateOrderIds: ordered.map((candidate) => candidate.id) });
  }
  return choices;
}

export function duplicateOrderedMemberNames<T extends MemberRecord>(
  members: T[],
  orderedMemberIds: ReadonlySet<string>,
) {
  const groups = new Map<string, T[]>();
  for (const member of members) {
    const identity = memberIdentityKey(member.name);
    groups.set(identity, [...(groups.get(identity) || []), member]);
  }
  return [...groups.values()]
    .filter((group) => group.filter((member) => orderedMemberIds.has(member.id)).length > 1)
    .map((group) => group[0].name);
}

export function matchesMemberSearch(name: string, query: string) {
  return fold(name).includes(fold(query.trim()));
}
