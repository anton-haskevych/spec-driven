
export type Facts = Map<string, string>;

export function changeReason(before: Facts, now: Facts) {
  for (const [key, value] of now) if (before.get(key) !== value) return key + " changed";
  for (const key of before.keys()) if (!now.has(key)) return key + " cleared";
}
