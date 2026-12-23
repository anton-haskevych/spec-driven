import type { Git } from "../core/git";
import { newestEvent } from "../hub/events";
import type { Hub } from "../hub/open";
import { tellHub } from "../workspaces/clone-hub";
import { storeReleased, storeTaken } from "./claim-store";
import type { RemoteClaim } from "./remote";

// Asked before the push: news about the same claim that arrives after this is newer than what the push did.
export function beforeClaimPush(git: Git) {
  let since = Infinity;
  tellHub(git, (hub) => {
    const newest = newestEvent(hub);
    if (newest.ok) since = newest.value;
  });
  // Without a number nobody can tell what is newer, so the next round tells the hub.
  const tell = (store: (hub: Hub, project: string) => unknown) => { if (since < Infinity) tellHub(git, store); };
  return {
    taken: (claim: RemoteClaim) => tell((hub, project) => storeTaken(hub, project, claim, since)),
    released: (target: { spec: string; phase: string }, sha: string) => tell((hub, project) => storeReleased(hub, project, target, sha, since)),
  };
}
