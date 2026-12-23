import { releaseClaims } from "../claims/store";
import { mirrorRelease } from "../claims/remote-take";
import type { ClaimWorld } from "../claims/world";
import type { Seamed } from "../core/git-seams";
import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import { mayStart, type Held, type Start } from "../crew/rules/release-hold";
import { readRelease, startOf } from "../plan/release-request";
import type { BoardBinding } from "../sessions/board-writer";

interface Starting {
  spec: string;
  phase: string;
  claim: Start["claim"];
  // Origin confirmed the claim. Otherwise whoever asks for a release can't see it.
  published: boolean;
}

// Asked after the claim reached origin: a release is written first and reads the claims then, so one of the two sees the other.
export function startHold(projectDir: string, deps: Seamed & BoardBinding & { runner: Runner }, { spec, phase, claim, published }: Starting): Held | undefined {
  const { release, plan } = readRelease(projectDir, gitAt(projectDir, deps.runner), deps, spec);
  const unseen = !published && (plan?.spec.specBranch !== undefined || release !== undefined);
  const answer = mayStart(unseen ? "unread" : release, { ...startOf(plan, phase), claim });
  return answer === "yes" ? undefined : answer;
}

// Undefined once the claim is gone here and on origin.
export function takeBack({ dir, remote, holder }: ClaimWorld, { spec, phase }: Starting, sessionId: string): string | undefined {
  const mirrored = remote && mirrorRelease(remote, spec, phase, { sessionId, holder });
  if (mirrored && mirrored.kind !== "released") return mirrored.reason;
  releaseClaims(dir, sessionId, spec, phase);
  return undefined;
}
