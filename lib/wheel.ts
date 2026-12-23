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

export function wheelEasing(progress: number) {
  const p = Math.max(0, Math.min(1, progress));
  const accelerationEnd = 0.08;
  const decelerationStart = 0.58;
  const accelerationArea = accelerationEnd * 0.5;
  const cruiseArea = decelerationStart - accelerationEnd;
  const decelerationLength = 1 - decelerationStart;
  const totalArea = accelerationArea + cruiseArea + decelerationLength * 0.5;
  if (p <= accelerationEnd) {
    const u = p / accelerationEnd;
    return (accelerationEnd * (u ** 3 - 0.5 * u ** 4)) / totalArea;
  }
  if (p <= decelerationStart)
    return (accelerationArea + p - accelerationEnd) / totalArea;
  const u = (p - decelerationStart) / decelerationLength;
  return (
    accelerationArea +
    cruiseArea +
    decelerationLength * (u - u ** 3 + 0.5 * u ** 4)
  ) / totalArea;
}

export type WheelNeedleMotion = { angle: number; velocity: number };

export function advanceWheelNeedle(
  motion: WheelNeedleMotion,
  elapsedMs: number,
  kickAmplitude = 0,
): WheelNeedleMotion {
  let angle = motion.angle;
  let velocity = motion.velocity - Math.max(0, kickAmplitude) * 0.04;
  let remaining = Math.max(0, elapsedMs);
  const spring = 0.0064;
  const damping = 0.085;
  while (remaining > 0) {
    const step = Math.min(4, remaining);
    velocity += (-spring * angle - damping * velocity) * step;
    angle += velocity * step;
    remaining -= step;
  }
  if (Math.abs(angle) < 0.015 && Math.abs(velocity) < 0.001)
    return { angle: 0, velocity: 0 };
  return { angle, velocity };
}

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

export function wheelBoundaryCrossings(
  previousAngle: number,
  angle: number,
  previousTime: number,
  time: number,
  step: number,
  previousSegment: number,
) {
  const segment = Math.floor(angle / step);
  if (segment <= previousSegment) return [];
  const interval = Math.max(1, time - previousTime);
  const angleDelta = Math.max(0.001, angle - previousAngle);
  return Array.from({ length: segment - previousSegment }, (_, offset) => {
    const crossedSegment = previousSegment + offset + 1;
    const boundary = crossedSegment * step;
    const portion = Math.max(
      0,
      Math.min(1, (boundary - previousAngle) / angleDelta),
    );
    return {
      segment: crossedSegment,
      time: previousTime + interval * portion,
      speed: angleDelta / interval,
    };
  });
}
