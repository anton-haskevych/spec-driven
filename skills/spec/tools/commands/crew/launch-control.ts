import { activeGrant, pendingPause, witnessed } from "../../crew/run-authority";
import { awaitAdmission, contention, enclosingWriter, yieldWriter } from "../../workspaces/admission";
import type { Result } from "../../core/result";
import { parseFrontmatter } from "../../core/frontmatter";
import { isDeepStrictEqual } from "node:util";
import type { CrewDeps, RunFileStore } from "../../crew/deps";
import { controllerHolder, inRunScope, withControl } from "../../crew/controller";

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

// A crew pass holds the controller through its board read, and a launch's own reservation wakes one.
const PASS_ENDS_WITHIN = 60_000;

export function launchControl(store: RunFileStore, deps: CrewDeps, root: string, spec: string, original: string) {
  const header = parseFrontmatter(original);
  return async <T>(action: (current: string) => Promise<T>): Promise<Result<T>> => {
    return awaitAdmission<T>("launch " + spec, () => serializeLaunch(store, async () => {
      const current = store.read();
      const latest = current && parseFrontmatter(current);
      if (deps.pass && (!current || !witnessed(store.path, current) || !deps.pass.authorized(current)
        || !activeGrant(current, deps.pass.grant.binding))) return refuse("its automatic start is no longer allowed");
      if (!current || !latest || header.kind !== "ok" || latest.kind !== "ok" || !isDeepStrictEqual(header.data, latest.data))
        return refuse("the run or its controller changed");
      if (pendingPause(store, current)) return refuse("the run is being paused");
      if (enclosingWriter.getStore()?.verify().ok === false) return refuse("this command lost its writer lease");
      const busy = contention(controllerHolder(store) + " still works on this run. Launch again when it is done");
      return withControl<Result<T>>(store, current, busy, () =>
        inRunScope<Result<T>>(root, deps, current, spec, refuse("the spec belongs to another run or its setup is in progress"),
          async () => ({ ok: true, value: await action(current) })));
    }), yieldWriter, PASS_ENDS_WITHIN);
  };
}

const refuse = (reason: string) => ({ ok: false, reason } as const);
