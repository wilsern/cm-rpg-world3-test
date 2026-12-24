// A family uses Kuala Lumpur time consistently, regardless of device timezone.
const MS_DAY = 86400000;
const UTC8 = 8 * 3600000;
export const boundedNumber = (value, min, max, fallback = min) => Number.isFinite(value)
  ? Math.max(min, Math.min(max, value)) : fallback;

export function familyDate(epoch, resetMinute = 0) {
  return new Date(epoch + UTC8 - resetMinute * 60000);
}

export function dayKey(epoch, resetMinute) {
  return familyDate(epoch, resetMinute).toISOString().slice(0, 10);
}

export function nextBedtime(schedule, now, exceptUntil = 0) {
  if (!schedule?.on) return null;
  const date = familyDate(now);
  const midnight = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()) - UTC8;
  for (const day of [-1, 0, 1, 2]) {
    const tomorrow = familyDate(midnight + (day + 1) * MS_DAY).getUTCDay();
    const weekend = schedule.days === 'fri-sat' ? tomorrow === 5 || tomorrow === 6
      : tomorrow === 6 || tomorrow === 0;
    const endAt = midnight + (day + 1) * MS_DAY + schedule.wake * 60000;
    const base = midnight + day * MS_DAY + (weekend ? schedule.weekend : schedule.school) * 60000;
    const start = Math.max(base, exceptUntil);
    if (endAt > now && start < endAt) return { start, endAt, active: start <= now };
  }
  return null;
}

export function policyStatus(snapshot, now, usedSeconds) {
  const family = snapshot?.family ?? {};
  const device = snapshot?.device ?? {};
  const bed = nextBedtime(family.bed, now, Math.max(family.bedUntil ?? 0, device.bedUntil ?? 0));
  const reset = family.play?.reset ?? 0;
  const key = dayKey(now, reset);
  const day = familyDate(now, reset).getUTCDay();
  const weekend = family.bed?.days === 'fri-sat' ? [5, 6].includes(day) : [0, 6].includes(day);
  const base = family.play?.[weekend ? 'weekend' : 'weekday'] ?? 0;
  const allowance = base ? (base + (family.playDay === key ? family.playExtra ?? 0 : 0)
    + (device.playDay === key ? device.playExtra ?? 0 : 0)) * 60 : null;
  const remaining = allowance === null ? null : Math.max(0, allowance - usedSeconds);
  const reason = family.locked || device.locked ? 'locked'
    : Math.max(family.sleepUntil ?? 0, device.sleepUntil ?? 0) > now || bed?.active ? 'bedtime'
    : remaining === 0 ? 'playtime' : null;
  return { reason, remaining, key, nextBed: bed?.start ?? null, bedWarning: family.bed?.warn === true };
}
