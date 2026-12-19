import { parseFrontmatter } from "../../core/frontmatter";
import { isDeepStrictEqual } from "node:util";
import type { CrewDeps, RunFileStore } from "../../crew/deps";
import { inRunScope, withControl } from "./controller";

const queues = new Map<string, Promise<void>>();

// Keep the synchronous effect and its authority check together. A host reply
// can take minutes and belongs outside both the queue and the controller lock.
export async function serializeLaunch<T>(store: RunFileStore, action: () => Promise<T>): Promise<T> {
  const last = queues.get(store.path);
  const next = Promise.withResolvers<void>();
  queues.set(store.path, next.promise);
  try {
    if (last) await last;
    return await action();
  } finally {
    next.resolve();
    if (queues.get(store.path) === next.promise) queues.delete(store.path);
  }
}

export function launchControl(store: RunFileStore, deps: CrewDeps, root: string, spec: string, original: string) {
  const header = parseFrontmatter(original);
  return <T>(action: (current: string) => Promise<T>) => serializeLaunch(store, async () => {
    const current = store.read();
    if (!current || header.kind !== "ok") return;
    const latest = parseFrontmatter(current);
    if (latest.kind !== "ok" || !isDeepStrictEqual(header.data, latest.data)) return;
    return withControl<T | undefined>(store, current, undefined, () =>
      inRunScope<T | undefined>(root, deps, current, spec, undefined, () => action(current)));
  });
}
