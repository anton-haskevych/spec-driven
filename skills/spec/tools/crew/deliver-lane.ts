import { relative } from "node:path";
import { gitAt } from "../core/git";
import { checkSpecs } from "../doctor/check";
import { readPlansAt } from "../plan/read-plans";
import { bringLaneBack } from "../plan/lane-delivery";
import type { PhaseDeps } from "../plan/phase-writer";
import { layoutIn } from "../pr/load-layout";
import { loadSettings } from "../playbook/settings";
import type { LanePush } from "../publish/merge-back";
import { publishDocs, type Publication } from "../publish/publish";
import type { Brought } from "./actions/carry-cloud";
import { isAt, landOnPhaseBranch, push, stillLanded, type Landed, type PhaseBranch } from "./land-cloud";

// The checks and the way out of a finished phase, for a worker that can't run them itself.

const waits = (reason: string) => ({ kind: "waits", reason } as const);
const DONE = { kind: "done" } as const;

export async function deliverPhase(folder: string, spec: string, tip: string, at: PhaseBranch, deps: PhaseDeps, owns?: () => boolean): Promise<Brought> {
  if (owns) {
    const original = at;
    at = { ...original, gate: (branch, head) => owns() ? original.gate(branch, head) : { reason: "the cloud assignment changed" } };
  }
  const git = gitAt(folder, deps.runner);
  // Whoever died here before left commits that only the folder has.
  const landed: Landed = stillLanded(git, tip, at) ? { kind: "done" } : landOnPhaseBranch(git, tip, at);
  if (landed.kind !== "done") return landed;
  if (landed.behind || !isAt(git, at.branch)) return waits(`its folder is not at origin's ${at.branch} (${landed.behind ?? "it has something else"})`);
  const plans = readPlansAt(folder, deps, deps.now()), found = checkSpecs(folder, spec, deps.runner, { plans });
  if (!found) return waits(`there is no ${spec} in its folder`);
  const errors = found.inSpecs.filter(({ severity }) => severity === "error").map(({ file, problem }) => `${relative(folder, file)}: ${problem}`);
  if (errors.length) return { kind: "back", about: "doctor", text: `The documents of ${spec} have errors:\n${errors.join("\n")}` };
  // The branch of a setup or check phase never merges anywhere.
  if ([...layoutIn(plans, folder, spec)?.ownPlaces.values() ?? []].some(({ branch }) => branch === at.branch)) return publishDocsThenPush(folder, spec, at, deps);
  const back = await bringLaneBack(folder, spec, deps, owns);
  if (owns && !owns()) return waits("the cloud assignment changed");
  if (back.ok) return afterLane(back.value, back.lane.specBranch);
  return back.shipsAlone ? publishDocsThenPush(folder, spec, at, deps) : waits(back.reason);
}

function afterLane(pushed: LanePush, shared: string): Brought {
  switch (pushed.kind) {
    case "refused": case "held": return waits(pushed.reason);
    case "moved": return { kind: "back", about: "moved", text: `${shared} has commits that yours lack. Merge origin/${shared} into your own branch with --no-ff.` };
    case "pushed": return pushed.unsaved ? waits(pushed.unsaved) : afterDocs(pushed.docs);
  }
}

function afterDocs(docs: Publication | undefined): Brought {
  if (!docs) return DONE;
  if (!docs.ok) return docs.diverged ? { kind: "back", about: "conflict", text: `The default branch changed the same lines in ${docs.diverged.join(", ")}. Merge it into your own branch with --no-ff and keep both sides' changes.` } : waits(docs.reason);
  return docs.value.kind === "published" && !docs.value.snapshotMerged.ok ? waits(docs.value.snapshotMerged.reason) : DONE;
}

// For a branch that is no lane: it has a PR of its own, or it never ships. Only its documents go to the default branch now.
function publishDocsThenPush(folder: string, spec: string, at: PhaseBranch, deps: PhaseDeps): Brought {
  if (loadSettings(folder).docs !== "main") return DONE;
  const why = at.closed("HEAD");
  if (why) return waits(why);
  const git = gitAt(folder, deps.runner), docs = afterDocs(publishDocs(git, { defaultBranch: at.main, spec }, () => {
    const reason = at.closed("HEAD");
    return reason ? { reason } : at.gate(at.branch, undefined);
  }));
  return docs.kind !== "done" || isAt(git, at.branch) ? docs : push(git, at);
}
