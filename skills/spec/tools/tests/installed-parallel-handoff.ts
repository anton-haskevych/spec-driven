import type { Runner } from "../core/run";
import { prBranch } from "../plan/docs/pr-doc";
import type { TestRepo } from "./git-repo";
import { seedParallel } from "./parallel-handoff";

const spec = "alpha";
const branch = prBranch(spec, "default");
const other = prBranch(spec, "B");

export function parallelPilot(repo: TestRepo, runner: Runner) {
  seedParallel(repo, runner, true, true);
  const peer = repo.clone("peer");
  peer.git("switch", "-q", "--track", "origin/" + other);
  return { peer, target: { branch } };
}

