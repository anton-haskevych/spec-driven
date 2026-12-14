import { isDeepStrictEqual } from "node:util";
import { sameSession, sameSource, sourceKey } from "../runtime/identity";
import type { SessionRef, SessionSnapshot } from "../runtime/sessions";
import { ownerOf } from "../workspaces/owner";
import type { LaunchEvidence } from "./interactive";
import { checkoutPath } from "./request";

export function activeCaller(snapshot: SessionSnapshot, own: SessionRef, cwd: string): boolean {
  const matches = snapshot.sessions.filter(({ ref }) => sameSession(ref, own));
  const caller = matches[0];
  return matches.length === 1 && caller?.cwd === cwd && caller.status === "busy"
    && !caller.parent && !caller.continuation && !caller.attention
    && snapshot.coverage.some(c => sameSource(c.source, own.source) && c.state === "complete");
}

type Binding = { own: SessionRef; cwd: string; sources: string[]; installation: LaunchEvidence["installation"] };

export function activeSelection(binding: Binding, destinations: string[], snapshot: SessionSnapshot, root?: SessionRef) {
  const { own, cwd, sources, installation } = binding;
  return activeCaller(snapshot, own, cwd)
    && snapshot.sessions.every(s => checkoutPath(s.cwd) && (!ownerOf(s.cwd, destinations)
      || (root && sameSession(s.ref, root) && s.cwd === destinations[0]))
      && snapshot.coverage.some(c => sameSource(c.source, s.ref.source) && c.state === "complete"))
    && isDeepStrictEqual(snapshot.coverage.map(c => sourceKey(c.source)).sort(), sources)
    && !snapshot.coverage.some(c => c.state === "unavailable")
    && snapshot.coverage.some(c => sameSource(c.source, installation.source) && c.state === "complete");
}
