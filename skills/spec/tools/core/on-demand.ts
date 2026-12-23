// The answer is worked out when it is first asked for, and then kept.
export function onDemand<T>(work: () => T): () => T {
  let kept: { value: T } | undefined;
  return () => (kept ??= { value: work() }).value;
}
