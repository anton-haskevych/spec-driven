import { publishedRevision } from "./published-revision";
import { newestEvent } from "../hub/events";
import type { Hub } from "../hub/open";
import { forgetAttempt, leaveAttempt, saveAttempt, attemptsOf } from "./claim-attempts";
import type { ReadClaim } from "./claim-store";
import { encodeRemotePayload, type RemoteClaim, type RemotePayload } from "./remote-payload";
import { remoteClaimOf, type RemotePort } from "./remote";
import { sameHost } from "../sessions/session-doc";

export interface Taker {
  hub: Hub;
  project: string;
  remote: Pick<RemotePort, "prepare" | "push" | "fetch">;
  pid: number;
  now(): number;
}

export type RemoteTake =
  // Origin has it. `isOwn`: it was this session's before.
  | { kind: "taken"; claim: ReadClaim; since: number; isOwn?: true }
  | { kind: "held"; by: RemoteClaim }
  // Nothing was taken.
  | { kind: "nothing"; reason: string }
  // Nobody knows yet. The sender finds out and keeps it when it is there.
  | { kind: "unknown"; reason: string; sha: string };

// Others can be faster this many times in a row.
const TRIES = 3;

// For a start in the cloud, which needs the claim on origin before it begins: one push that only works when the phase is
// free. Everybody else takes a phase here first (unsent-claims.ts).
export function takeOnRemote({ hub, project, remote, pid, now }: Taker, payload: RemotePayload): RemoteTake {
  const { spec, phase, sessionId } = payload.claim;
  const nothing = (reason: string) => ({ kind: "nothing", reason } as const);
  const newest = newestEvent(hub);
  if (!newest.ok) return nothing(newest.reason);
  const since = newest.value;
  // Another computer can have a session of the same name.
  const isOurs = ({ claim, holder }: RemoteClaim) => claim.sessionId === sessionId && sameHost(holder.host, payload.holder.host);
  for (let attempt = 0, there: RemoteClaim | undefined; attempt < TRIES; attempt++) {
    const ready = remote.prepare(payload);
    if (!ready.ok) return nothing(ready.reason);
    const { sha } = ready.value;
    const saved = saveAttempt(hub, project, ready.value, pid, now());
    if (!saved.ok) return nothing(saved.reason);
    const taken = { kind: "taken", claim: ready.value, since } as const;
    const pushed = remote.push(ready.value, there ? { kind: "at", sha: there.sha } : { kind: "absent" });
    if (pushed.kind === "pushed") return taken;
    if (pushed.kind === "failed") {
      forgetAttempt(hub, project, sha);
      return nothing(pushed.reason);
    }
    const claims = remote.fetch();
    if (!claims.ok) {
      if (pushed.kind === "refused") forgetAttempt(hub, project, sha);
      else leaveAttempt(hub, project, sha, true);
      return pushed.kind === "refused" ? nothing(claims.reason) : { kind: "unknown", reason: pushed.reason, sha };
    }
    const seen = remoteClaimOf(claims.value, spec, phase);
    if (seen?.sha === sha) return taken;
    if (pushed.kind === "offline") {
      // It can still arrive, and is undone then.
      leaveAttempt(hub, project, sha, false);
      return nothing(pushed.reason);
    }
    forgetAttempt(hub, project, sha);
    if (seen?.sha === there?.sha) return nothing("origin doesn't accept the claim");
    if (seen && publishedRevision(seen.claim.sessionId, seen.claim.workspace, seen.holder)) {
      there = seen;
      continue;
    }
    if (seen && isOurs(seen) && !isAttempt(hub, project, now(), seen.sha)) return { kind: "taken", claim: { ...seen, body: encodeRemotePayload(seen.claim, seen.holder) }, since, isOwn: true };
    if (seen && !isOurs(seen)) return { kind: "held", by: seen };
    there = seen;
  }
  return nothing("somebody else was faster each time");
}

// A claim left by an unfinished attempt still needs confirmation.
function isAttempt(hub: Hub, project: string, now: number, sha: string) {
  const attempts = attemptsOf(hub, project, now);
  return attempts.ok && attempts.value.some(({ claim }) => claim.sha === sha);
}
