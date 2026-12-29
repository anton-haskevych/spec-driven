import { randomUUID } from "node:crypto";
import type { Git } from "../core/git";
import { NETWORK, NOTHING_ELSE } from "../core/remote-push";
import { revisionHolder as holder, revisionWorkspace as workspace } from "./claim";
import { gitRemotePort } from "./remote";
import { claimRef } from "./remote-payload";

export interface Target { spec: string; phase: string; previous?: string }

export function revisionClaims(git: Git, targets: readonly Target[]) {
  const remote = gitRemotePort(git);
  if (!remote) throw Error("Missing origin for revision");
  return targets.map(({ spec, phase, previous }) => {
    const prepared = remote.prepare({ holder, claim: { spec, phase, workspace, claimedAt: new Date().toISOString(), sessionId: "revision-" + randomUUID() } });
    if (!prepared.ok) throw Error(prepared.reason);
    return { ref: claimRef(spec, phase), sha: prepared.value.sha, expected: previous ?? "" };
  });
}

export function clearPublished(git: Git, claims: ReturnType<typeof revisionClaims>) {
  if (!claims.length) return;
  // A replacement makes this cleanup harmless. Other markers remain reclaimable.
  git.run(["push", "--porcelain", "--no-verify", ...NOTHING_ELSE,
    ...claims.map(({ ref, sha }) => "--force-with-lease=" + ref + ":" + sha), "origin",
    ...claims.map(({ ref }) => ":" + ref)], NETWORK);
}
