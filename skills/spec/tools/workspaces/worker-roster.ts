import { realpathSync } from "node:fs";
import { sep } from "node:path";
import { sameSession, sameSource } from "../runtime/identity";
import type { SessionRef, SessionSnapshot } from "../runtime/sessions";

export type ReviewedHelper = SessionRef & { unloaded?: boolean };
export type HelperReader = () => Promise<readonly ReviewedHelper[] | undefined>;

// Every verified helper must agree with the complete loaded roster. An
// unloaded review remains in the proof and must be absent from this scan.
export function workerRoster(dir: string, own: SessionRef, snapshot: SessionSnapshot, helpers: readonly ReviewedHelper[]) {
  const unloaded = new Set(helpers.filter(h => h.unloaded).map(h => h.id));
  if (helpers.some(h => !sameSource(h.source, own.source) || sameSession(h, own))
    || new Set(helpers.map(h => h.id)).size !== helpers.length) return false;
  let self = 0;
  const matched = new Set<string>();
  for (const session of snapshot.sessions) {
    if (sameSession(session.ref, own)) {
      self++;
      if (session.status !== "busy" || session.attention || session.parent || session.continuation || session.cwd !== dir) return false;
    } else if (helpers.some(ref => sameSession(ref, session.ref))) {
      if (!sameSource(session.ref.source, own.source) || session.cwd !== dir || session.status !== "idle"
        || session.attention || session.continuation || !session.parent || !sameSession(session.parent, own)) return false;
      if (unloaded.has(session.ref.id) || matched.has(session.ref.id)) return false;
      matched.add(session.ref.id);
    } else {
      const cwd = realpathSync(session.cwd);
      if (cwd === dir || cwd.startsWith(dir + sep)) return false;
    }
  }
  if (helpers.length && (self !== 1 || matched.size + unloaded.size !== helpers.length)) return false;
  return true;
}
