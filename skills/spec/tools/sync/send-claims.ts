import { attemptsOf } from "../claims/claim-attempts";
import { claimOfRow, holderOfRow } from "../claims/claim-row";
import { confirmedClaim, type ReadClaim } from "../claims/claim-store";
import type { Claim } from "../claims/claim";
import { releaseOnRemote } from "../claims/release";
import { remoteClaimOf, type RemotePort } from "../claims/remote";
import type { RemoteClaim } from "../claims/remote-payload";
import { notePush, renewUnsent, unsentClaims, type UnsentClaim } from "../claims/unsent-claims";
import { canStillArrive, identityOf, standingOf } from "../claims/unsent-rules";
import type { Answer } from "../crew/rules/release-hold";
import type { Hub } from "../hub/open";
import { newestEvent } from "../hub/events";
import { keepClaim, loseClaim, MOVED, readClaim, withdrawClaim } from "./claim-outcome";

// Brings the claims that were taken here to origin. Whoever is there first keeps the phase.

export interface ClaimPorts {
  hub: Hub;
  project: string;
  remote: Pick<RemotePort, "prepare" | "push" | "fetch" | "remove">;
  // Whether a release lets this claim stay. Asked once origin has it: a release is written first and reads the claims then, so
  // one of the two sees the other.
  mayKeep(claim: Claim): Answer;
  now(): number;
}

// `isSilent`: origin doesn't answer, so the next one needn't ask.
type Step = "done" | "again" | { open: string; isSilent?: true };

// Others can be faster this many times in a row.
const TRIES = 4;

// Answers with why one is still open.
export function sendClaims(ports: ClaimPorts, goesOn: () => boolean): string | undefined {
  const waiting = unsentClaims(ports.hub, ports.project);
  if (!waiting.ok) return waiting.reason;
  let open: string | undefined;
  for (const unsent of waiting.value) {
    if (!goesOn()) break;
    const step = sendClaim(ports, unsent);
    if (step === "done" || step === "again") continue;
    open ??= step.open;
    if (step.isSilent) break;
  }
  return open;
}

function sendClaim(ports: ClaimPorts, unsent: UnsentClaim): Step {
  // The first push goes by what the hub knows. Everything after it asks origin.
  let step: Step = unsent.pushedAt === undefined ? pushFirst(ports, unsent) : "again";
  for (let tries = 0; step === "again" && tries < TRIES; tries++) step = askAndPush(ports, unsent);
  return step === "again" ? { open: MOVED } : step;
}

function pushFirst(ports: ClaimPorts, unsent: UnsentClaim): Step {
  const row = confirmedClaim(ports.hub, ports.project, unsent.claim), since = newestEvent(ports.hub);
  if (!row.ok || !since.ok) return { open: row.ok ? "the hub can't be read" : row.reason };
  const there = row.value?.sha ? { claim: claimOfRow(row.value), holder: holderOfRow(row.value), sha: row.value.sha } : undefined;
  const standing = standingOf(there, identityOf(unsent), unsent.replaces);
  if (standing === "free" && unsent.givenBack) return "again";
  return standing === "free" || standing === "replaceable" ? push(ports, unsent, there, since.value) : "again";
}

function askAndPush(ports: ClaimPorts, unsent: UnsentClaim): Step {
  const { hub, project, remote, now } = ports, since = newestEvent(hub), attempts = attemptsOf(hub, project, now());
  if (!since.ok || !attempts.ok) return { open: "the hub can't be read" };
  const waiting = unsentClaims(hub, project), row = waiting.ok ? waiting.value.find(({ id }) => id === unsent.id) : undefined;
  if (!row) return "done";
  const claims = remote.fetch();
  if (!claims.ok) return { open: claims.reason, isSilent: true };
  const there = remoteClaimOf(claims.value, row.claim.spec, row.claim.phase);
  switch (standingOf(there, identityOf(row), row.replaces)) {
    case "mine": return settle(ports, row, readClaim(there!), since.value);
    case "theirs":
      // A cloud start of this computer that nobody wants any more is about to go.
      if (attempts.value.some(({ claim }) => claim.sha === there!.sha)) return { open: "an earlier claim of this computer is just being settled" };
      return settled(loseClaim(hub, row, there!, since.value, now()));
    case "free": case "replaceable":
      if (canStillArrive(row.pushedAt, now())) return { open: "a claim can still arrive" };
      // It never got there, and its session gave it back meanwhile.
      return !there && row.givenBack ? settled(withdrawClaim(hub, row, "it was given back", now())) : push(ports, row, there, since.value);
  }
}

function push(ports: ClaimPorts, unsent: UnsentClaim, there: RemoteClaim | undefined, since: number): Step {
  const { hub, remote, now } = ports, { takenFrom: _, ...claim } = unsent.claim;
  // Whoever had it can have left in between.
  const ready = remote.prepare({ claim: there ? unsent.claim : claim, holder: unsent.holder });
  if (!ready.ok) return { open: ready.reason };
  const noted = notePush(hub, unsent, now());
  if (!noted.ok) return { open: noted.reason };
  if (!noted.value) return "done";
  const pushed = remote.push(ready.value, there ? { kind: "at", sha: there.sha } : { kind: "absent" });
  switch (pushed.kind) {
    case "pushed": return settle(ports, unsent, ready.value, since);
    case "offline": return "again";
    // Origin answered, so nothing is on its way.
    case "refused": case "failed":
      notePush(hub, unsent, undefined);
      return pushed.kind === "refused" ? "again" : { open: pushed.reason };
  }
}

// Origin has it. One that was given back goes the same way as any other from here.
function settle({ hub, remote, mayKeep, now }: ClaimPorts, unsent: UnsentClaim, there: ReadClaim, since: number): Step {
  const answer = unsent.givenBack ? "yes" : mayKeep(there.claim);
  if (answer === "yes") return settled(keepClaim(hub, unsent, there, since, now()));
  if (answer.unread) return { open: answer.reason };
  const { spec, phase } = there.claim, released = releaseOnRemote(remote, { spec, phase, sha: there.sha });
  if (released.kind === "gone") return settled(withdrawClaim(hub, unsent, answer.reason, now()));
  renewUnsent(hub, unsent, now());
  return { open: released.reason };
}

const settled = (outcome: ReturnType<typeof keepClaim>): Step => outcome.ok ? "done" : outcome.reason === MOVED ? "again" : { open: outcome.reason };
