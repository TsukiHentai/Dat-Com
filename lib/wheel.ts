export const wheelPalette = [
  "#f6b77f",
  "#bad6b5",
  "#f3d894",
  "#b4c8be",
  "#e6c5d8",
  "#b7d7d6",
  "#f1c5a5",
  "#ccd2e5",
  "#d5d9a8",
  "#e5d1b8",
] as const;

export const wheelColor = (index: number) =>
  wheelPalette[index % wheelPalette.length];

const mod = (value: number, divisor: number) =>
  ((value % divisor) + divisor) % divisor;

export function wheelTargetRotation(
  current: number,
  count: number,
  winnerIndex: number,
  turns = 5,
): number | null {
  if (
    !Number.isFinite(current) ||
    !Number.isInteger(count) ||
    count < 1 ||
    !Number.isInteger(winnerIndex) ||
    winnerIndex < 0 ||
    winnerIndex >= count ||
    !Number.isFinite(turns) ||
    turns < 0
  )
    return null;
  const step = 360 / count;
  const alignment = mod(-(winnerIndex + 0.5) * step - mod(current, 360), 360);
  return current + 360 * turns + alignment;
}

export function wheelIndexAtPointer(rotation: number, count: number): number | null {
  if (!Number.isFinite(rotation) || !Number.isInteger(count) || count < 1)
    return null;
  const step = 360 / count;
  return Math.min(count - 1, Math.floor(mod(-rotation, 360) / step));
}

export const wheelEasing = (progress: number) =>
  1 - (1 - Math.max(0, Math.min(1, progress))) ** 4;

export const wheelNeedleKick = (age: number, amplitude: number) =>
  age <= 0 || age >= 200
    ? 0
    : age < 24
      ? (-amplitude * age) / 24
      : -amplitude * Math.exp(-(age - 24) / 65) * Math.cos((age - 24) / 20);

export function eligibleWheelCandidates<
  T extends { id: string; active: boolean; eligible: boolean },
>(members: T[], orderedMemberIds: ReadonlySet<string>, excludedIds: readonly string[]) {
  const excluded = new Set(excludedIds);
  return members.filter(
    (member) =>
      member.active &&
      member.eligible &&
      orderedMemberIds.has(member.id) &&
      !excluded.has(member.id),
  );
}

export function wheelBoundaryCrossing(
  previousAngle: number,
  angle: number,
  previousTime: number,
  time: number,
  step: number,
  previousSegment: number,
) {
  const segment = Math.floor(angle / step);
  if (segment <= previousSegment) return null;
  const boundary = segment * step;
  const interval = Math.max(1, time - previousTime);
  const portion = Math.max(
    0,
    Math.min(1, (boundary - previousAngle) / Math.max(0.001, angle - previousAngle)),
  );
  return {
    segment,
    time: previousTime + interval * portion,
    speed: (angle - previousAngle) / interval,
  };
}
