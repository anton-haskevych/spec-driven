import type { Git } from "../core/git";
import { claimOriginKey } from "../claims/managed-store";
import { fullCommit } from "../core/commit";

export interface Publication {
  branch: string;
  head: string;
  remote: boolean;
  destination?: string;
}

export function destinationOf(git: Git) {
  const origin = claimOriginKey(git);
  if (!origin.ok) throw Error(origin.reason);
  return origin.value;
}

export function checkout(git: Git): Publication {
  const branch = git.out(["branch", "--show-current"]);
  const head = git.out(["rev-parse", "HEAD"]);
  const destination = destinationOf(git);
  if (!branch.ok || !branch.value || !head.ok || !fullCommit(head.value)) throw Error("Cannot determine checkout");
  return { branch: branch.value, head: head.value, remote: !!destination, destination };
}
