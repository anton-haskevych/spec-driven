import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import { readSpecMeta } from "../core/spec-meta";
import type { SpecState } from "../core/spec-state";
import { markRequiredChecks, type SpecNode } from "../graph/nodes";
import type { PrRow } from "../pr/checks/rollup";
import { recordViewOf } from "../record/read";
import { gitRecordPort } from "../record/ref";
import type { RecordView } from "../record/view";
import { writeRecord } from "../record/write";
import { guardedWrite } from "../runtime/write-guard";
import { validateRecordDoc } from "./kinds";
import { gitMergeEvidence, mergeProofPlan } from "./merge-proof";
import { prSyncPlan } from "./pr-sync";
import { gitAncestry } from "./git-ancestry";
import { failureOf, PLAN_OPS } from "./pr-sync-send";
import { planSourceOf, type PlanSource } from "./read-plans";
import { unrecordedPrs } from "./seen-prs";
import { joinedSpecState } from "./state-source";

const SPEC_DOC = /^specs\/([^/]+)\/spec\.json$/;

// Writes what GitHub shows about the board's PRs onto their documents and phases. It compares everything each time, so what
// a process left undone is done by the next one.
export async function recordSeenPrs(projectDir: string, runner: Runner, confirmed: RecordView, rows: readonly PrRow[], defaultBranch: string): Promise<void> {
  const git = gitAt(projectDir, runner);
  const port = gitRecordPort(git);
  if (!port) return;
  const plans = planSourceOf({ kind: "read", view: confirmed, live: true });
  const isAncestor = gitAncestry(git), evidence = gitMergeEvidence(git, defaultBranch, true);
  const { sightings, merged } = unrecordedPrs({ ...joinedSpecs(plans, confirmed), plans, rows, defaultBranch }, isAncestor, evidence);
  if (!sightings.length && !merged.length) return;
  const options = { validate: validateRecordDoc, maxOps: PLAN_OPS };
  await guardedWrite(async () => {
    // A sighting can put a newer PR's number on a merged document, and its merge couldn't be proven afterwards.
    if (merged.length && failureOf(await writeRecord(port, mergeProofPlan(merged, evidence), options))) return;
    if (!sightings.length) return;
    if (failureOf(await writeRecord(port, prSyncPlan(sightings, isAncestor, recordViewOf(plans.record), defaultBranch), options))) return;
    if (merged.length) await writeRecord(port, mergeProofPlan(merged, evidence), options);
  });
}

// Every spec on the board, from the record alone. A spec in files that waits for one of them isn't known here, and its
// merge is proven when any phase of the producer is still open.
function joinedSpecs(plans: PlanSource, view: RecordView): { states: Map<string, SpecState>; nodes: Map<string, SpecNode> } {
  const states = new Map<string, SpecState>(), nodes = new Map<string, SpecNode>();
  for (const path of view.paths()) {
    const name = SPEC_DOC.exec(path)?.[1];
    const plan = name === undefined ? undefined : plans.joined(name);
    if (name === undefined || !plan) continue;
    const spec = { name, dir: `docs/specs/${name}` };
    states.set(name, joinedSpecState(spec, () => undefined, plan));
    nodes.set(name, { spec, ...(plan.spec.status && { status: plan.spec.status }), phases: plans.marks(name) ?? [], codeMapPaths: [], relations: [], meta: readSpecMeta({}) });
  }
  markRequiredChecks(nodes);
  return { states, nodes };
}
