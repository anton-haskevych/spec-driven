import type { Claim } from "../claims/claim";
import { attemptsOf, forgetAttempt, leaveAttempt } from "../claims/claim-attempts";
import { storeTaken } from "../claims/claim-store";
import { releaseOnRemote } from "../claims/release";
import { remoteClaimOf, type RemotePort } from "../claims/remote";
import type { Answer } from "../crew/rules/release-hold";
import type { Hub } from "../hub/open";
import { newestEvent } from "../hub/events";

export interface SettlePorts {
  hub: Hub;
  project: string;
  remote: Pick<RemotePort, "fetch" | "remove">;
  // Whether a release lets this claim stay.
  mayKeep(claim: Claim): Answer;
  now(): number;
}

// Longer than any push of ours can be under way.
const LATE_MS = 2 * 60_000;

// Finishes or undoes claims whose push got no answer, once their command is gone. Answers with why one is still open.
export function settleAttempts({ hub, project, remote, mayKeep, now }: SettlePorts): string | undefined {
  const attempts = attemptsOf(hub, project, now()), newest = newestEvent(hub);
  if (!attempts.ok) return attempts.reason;
  const left = attempts.value.filter(({ isLeft }) => isLeft);
  if (!left.length) return undefined;
  if (!newest.ok) return newest.reason;
  const began = now(), claims = remote.fetch();
  if (!claims.ok) return claims.reason;
  const open = left.flatMap(({ claim, wanted, madeAt }): string[] => {
    const { spec, phase } = claim.claim;
    if (remoteClaimOf(claims.value, spec, phase)?.sha !== claim.sha) {
      if (began - madeAt <= LATE_MS) return ["a claim can still arrive"];
      forgetAttempt(hub, project, claim.sha);
      return [];
    }
    const answer = wanted ? mayKeep(claim.claim) : undefined;
    if (answer === "yes") {
      storeTaken(hub, project, claim, newest.value);
      return [];
    }
    if (answer?.unread) return [answer.reason];
    // From here on nobody wants it, also when this process ends right now.
    if (wanted) leaveAttempt(hub, project, claim.sha, false);
    const released = releaseOnRemote(remote, { spec, phase, sha: claim.sha });
    if (released.kind === "stays") return [released.reason];
    forgetAttempt(hub, project, claim.sha);
    return [];
  });
  return open[0];
}
