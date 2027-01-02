import { deliveryOf, type Kept, type MergeEvidence } from "../plan/delivery-history";
import type { PhaseDoc } from "../plan/docs/phase-doc";
import { deliveryBranch } from "../plan/docs/pr-doc";
import { phaseDocPath, prDocPath, validateRecordDoc } from "../plan/kinds";
import { mergeProofPlan, owedMerges } from "../plan/merge-proof";
import { continuePlan } from "../plan/ops/continue-branch";
import { phaseStage } from "../plan/phase-stage";
import { prSyncPlan, readSpecPrDocs, type PrObserved } from "../plan/pr-sync";
import { planSourceOf } from "../plan/read-plans";
import { specPrs } from "../plan/spec-prs";
import { readWritablePlan } from "../plan/state-source";
import { planWrites, type RecordOp } from "../record/plan-writes";
import { viewWith, type RecordView } from "../record/view";
import type { RecordPlan } from "../record/write";
import { specNode } from "./factories";
import { viewOf } from "./fake-record";
import { joinedDocs, noAncestor, phaseDoc, prDoc, task } from "./record-factories";

const SPEC = "checkout";
export const sha = (mark: string) => mark.repeat(40).slice(0, 40);
const commitOf = (id: string) => sha(Buffer.from(id).toString("hex"));

// A spec with a shared branch whose releases are squash-merged: each head holds only what was built since the last cut.
export class Board {
  view: RecordView;
  private heads = new Map<string, string[]>();
  private onMain = new Set<string>();
  private built: string[] = [];
  readonly evidence: Kept<MergeEvidence> = {
    neverAsks: true,
    onDefault: (commit) => (this.onMain.has(commit) ? "yes" : "no"),
    inHead: (commit, { head }) => (commit === head || this.heads.get(head)?.includes(commit) ? "yes" : this.heads.has(head) ? "no" : "unknown"),
    addsNoCode: () => "no",
  };

  constructor(phases: PhaseDoc[]) {
    const groups = [...new Set(phases.flatMap((phase) => phase.pr ?? []))];
    this.view = viewOf({
      ...joinedDocs(SPEC, phases, { layout: 5, specBranch: { cutFrom: sha("0"), shipAlone: [] } }),
      ...Object.fromEntries(groups.map((group) => [prDocPath(SPEC, group), prDoc({ group })])),
      [prDocPath(SPEC, "default")]: prDoc({ group: "default", branch: "feat/checkout" }),
    });
  }

  apply(plan: RecordPlan): "unchanged" | "written" {
    const planned = plan(this.view);
    if ("unchanged" in planned) return "unchanged";
    if ("refused" in planned) throw new Error(planned.refused);
    const written = planWrites(this.view, planned.ops, validateRecordDoc);
    if (written.kind !== "planned") throw new Error(JSON.stringify(written));
    this.view = viewWith(this.view, written.changes);
    return "written";
  }

  plan = () => readWritablePlan(this.view, SPEC)!;
  docs = () => readSpecPrDocs(this.view, SPEC);
  prs = () => specPrs(this.docs());
  phase = (id: string) => this.plan().phases.find((phase) => phase.id === id)!;
  stage = (id: string) => phaseStage(this.phase(id), this.prs(), false);
  prsOf = (id: string) => this.phase(id).merges?.map(({ number, tasks }) => ({ number, tasks })) ?? [];

  edit(id: string, tasks: PhaseDoc["tasks"]) {
    const ops: RecordOp[] = [{ op: "update", path: phaseDocPath(SPEC, id), patch: { tasks } }];
    this.apply(() => ({ ops }));
  }

  close(taskId: string, doneAt: string, evidence = `${commitOf(taskId)} on origin/feat/checkout-pr-x`) {
    const id = taskId.split(".")[0]!;
    this.built.push(commitOf(taskId));
    this.edit(id, this.phase(id).tasks.map((each) => (each.id === taskId ? { ...each, done: true, evidence, doneAt } : each)));
  }

  add = (taskId: string) => this.edit(taskId.split(".")[0]!, [...this.phase(taskId.split(".")[0]!).tasks, task({ id: taskId })]);

  open(number: number, membership = true): PrObserved {
    const head = sha(`${number}a`);
    this.heads.set(head, [...this.built]);
    const cut = this.plan().spec.specBranch!;
    const seen: PrObserved = { number, branch: deliveryBranch(SPEC, cut), base: "main", state: "open", headRefOid: head };
    const delivery = membership ? deliveryOf(this.plan().phases, { number, head, base: "main" }, this.evidence) : undefined;
    this.apply(prSyncPlan([{ spec: SPEC, seen, ...(delivery && { delivery }) }], noAncestor));
    return seen;
  }

  merge(seen: PrObserved, endedAt: string): PrObserved {
    const mergedSha = sha(`${seen.number}b`);
    this.onMain.add(mergedSha);
    this.built = [];
    return { ...seen, state: "merged", mergedSha, endedAt };
  }

  record = (seen: PrObserved) => this.apply(prSyncPlan([{ spec: SPEC, seen }], noAncestor));

  // What an ordinary board read finds and writes.
  readProofs() {
    const plans = planSourceOf({ kind: "read", view: this.view, live: true });
    const folder = { name: SPEC, dir: `/nowhere/${SPEC}` };
    const owed = owedMerges({ states: new Map([[SPEC, plans.state(folder)]]), nodes: new Map([[SPEC, specNode({ spec: folder, phases: plans.marks(SPEC) ?? [] })]]), joined: plans.joined, specPrs: plans.specPrs }, () => this.evidence);
    if (owed.length) this.apply(mergeProofPlan(owed, this.evidence));
    return owed.map(({ number, phases }) => ({ number, phases }));
  }

  continueFrom(cutFrom: string, endedAt?: string) {
    this.apply(continuePlan({ spec: SPEC, cutFrom, isolated: true, shipAlone: [] }, this.plan(), this.docs(), endedAt, this.evidence));
  }
}

export const lane = (id: string, pr: string, tasks = [`${id}.1`]) => phaseDoc({ id, pr, tasks: tasks.map((each) => task({ id: each })) });
