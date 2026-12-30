import { statSync } from "node:fs";
import { attemptsOf } from "../claims/claim-attempts";
import { claimRef } from "../claims/remote-payload";
import { gitAt } from "../core/git";
import { networkGit } from "../core/remote-git";
import { NETWORK } from "../core/remote-push";
import type { Result } from "../core/result";
import type { Hub } from "../hub/open";
import type { CrewObservation } from "./deps";
import type { Worker } from "./rules/crews";

const refuse = (reason: string) => ({ ok: false, reason } as const);

// A previous sweep can leave a branch on origin when its tip changed.
export function reconcileLaunch(hub: Hub, root: string, deps: CrewObservation, worker: Worker): Result<void> {
  const { project, spec, target, cloud, branch } = worker;
  if (!cloud) return refuse("missing cloud destination");
  const home = cloud.profile?.home;
  if (!home || !statSync(home, { throwIfNoEntry: false })?.isDirectory()) return refuse("the saved cloud profile is unavailable");
  const unsupported = "cannot bind the original cloud account";
  switch (worker.host) {
    case "codex":
      if (!deps.hosts["codex-cloud"]?.forHome || deps.hosts["codex-cloud"].unavailable) return refuse(unsupported);
      break;
    case "claude":
      if (!deps.hosts["claude-cloud"] || deps.hosts["claude-cloud"].unavailable || (home !== deps.claudeHome && !deps.cloudAt)) return refuse(unsupported);
      break;
  }
  const attempts = attemptsOf(hub, project, deps.now().getTime());
  if (!attempts.ok) return attempts;
  if (attempts.value.some(({ claim: { claim } }) => claim.spec === spec && claim.phase === target))
    return refuse("the previous claim is still being settled");
  const claim = claimRef(spec, target), original = "refs/heads/" + cloud.branch;
  const lane = branch && cloud.base ? ["refs/heads/" + branch] : [];
  const refs = networkGit(gitAt(root, deps.runner)).out(["ls-remote", "--refs", "origin", original, claim, ...lane], NETWORK);
  if (!refs.ok) return refs;
  if (refs.value !== (lane.length ? cloud.base + "\t" + lane[0] : ""))
    return refuse(`cannot confirm that ${original} and ${claim} are clear and the phase branch is unchanged`);
  return { ok: true, value: undefined };
}
