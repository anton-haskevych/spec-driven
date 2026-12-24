import type { Git } from "../core/git";
import { change } from "../hub/change";
import { openHub, type Hub } from "../hub/open";
import { giveUp, noteWaiting, unsentChanges, type SavedChange } from "../record/unsent";
import { projectHere } from "../workspaces/clone-hub";
import { event, valueOf } from "./hub-fixture";

function inHub<T>(git: Git, work: (hub: Hub, here: { project: string; commonDir: string }) => T): T {
  const here = projectHere(git), hub = valueOf(openHub());
  if (!here) throw Error("no origin");
  try { return work(hub, here); } finally { hub.close(); }
}

// A change of this computer that the remote doesn't have yet, whatever the board says about it. `held`: why it waits.
export function saveUnsent(git: Git, { command, args, held, ...by }: SavedChange & { held?: string }): number {
  return inHub(git, (hub, { project, commonDir }) => {
    valueOf(change(hub, () => ({ ok: true, value: undefined, events: [event("saved", { project })], unsent: [{ project, commonDir, kind: command, args, actor: JSON.stringify(by), marker: crypto.randomUUID() }] })));
    const id = valueOf(unsentChanges(hub, project)).at(-1)!.id;
    if (held !== undefined) valueOf(noteWaiting(hub, [{ id, reason: held }], "tip"));
    return id;
  });
}

// Every test of a file shares one hub.
export const clearUnsent = (git: Git) => inHub(git, (hub, { project }) => valueOf(giveUp(hub, valueOf(unsentChanges(hub, project)))));
