import { activeGrant, pendingPause, witnessed } from "../../crew/run-authority";
import { awaitAdmission, contention, enclosingWriter } from "../../workspaces/admission";
import type { Result } from "../../core/result";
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
  return async <T>(action: (current: string) => Promise<T>) => {
    const result = await awaitAdmission<T | undefined>("launch " + spec, () => serializeLaunch(store, async () => {
      const current = store.read();
      const latest = current && parseFrontmatter(current);
      if (deps.pass && (!current || !witnessed(store.path, current) || !deps.pass.authorized(current)
        || !activeGrant(current, deps.pass.grant.binding))) return { ok: false, reason: "delegation changed" };
      if (!current || pendingPause(store, current) || !latest || header.kind !== "ok" || latest.kind !== "ok" || !isDeepStrictEqual(header.data, latest.data)
        || enclosingWriter.getStore()?.verify().ok === false) return { ok: false, reason: "launch authority changed" };
      return withControl<Result<T | undefined>>(store, current, contention("controller busy"), async () => ({
        ok: true,
        value: await inRunScope<T | undefined>(root, deps, current, spec, undefined, () => action(current)),
      }));
    }));
    return result.ok ? result.value : undefined;
  };
}
