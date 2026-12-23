import { validClaimSha } from "../claims/remote-documents";
import type { PickupTarget } from "../commands/managed-pickup-plan";
import type { Git } from "../core/git";
import { uncommittedPaths } from "../workspaces/changes";
import type { HandoffRequest } from "./managed-handoff";
import { pendingSpecDocs } from "./snapshot";

export type SyncRequest = HandoffRequest & { docs: "main"; main: string };

type Location = Pick<PickupTarget, "spec" | "phase" | "branch">;
export interface LocalSyncWork {
  committed: string[];
  working: string[];
  deleted: string[];
  ref: string;
  resolution?: string;
  comparisonUnavailable?: true;
}

function resolutionRef({ spec, phase, branch }: Location) {
  const key = Bun.CryptoHasher.hash("sha256", JSON.stringify([spec, phase, branch]), "hex");
  return "refs/spec-driven/resolutions/" + key;
}

export function localSyncWork(git: Git, target: Location & { main: string }): LocalSyncWork | undefined {
  const ref = resolutionRef(target);
  const saved = git.run(["for-each-ref", "--format=%(objectname) %(objecttype) %(symref)", ref]);
  const branch = git.out(["symbolic-ref", "--no-recurse", "-q", "HEAD"]);
  if (!branch.ok || branch.value !== "refs/heads/" + target.branch || saved.code || saved.stderr) return;
  const resolution = saved.stdout.split(" ")[0];
  if (saved.stdout && (!resolution || !validClaimSha(resolution) || saved.stdout !== resolution + " commit \n")) return;
  const changes = validClaimSha(target.main) && pendingSpecDocs(git, target.main);
  const working = uncommittedPaths(git);
  if (!working.ok) return;
  const evidence = { ref, working: working.value, ...(resolution && { resolution }) };
  if (!changes || !changes.ok) return { ...evidence, comparisonUnavailable: true, committed: [], deleted: [] };
  return { ...evidence, committed: changes.value.publish, deleted: changes.value.deleted };
}
