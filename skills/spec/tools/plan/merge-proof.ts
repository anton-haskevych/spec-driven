import type { Git } from "../core/git";
import { NETWORK } from "../core/remote-push";
import type { SpecState } from "../core/spec-state";
import type { SpecNode } from "../graph/nodes";
import { resolvePhaseRef } from "../ready/refs";
import type { RecordOp } from "../record/plan-writes";
import type { RecordPlan } from "../record/write";
import { mergeProofs, type MergeEvidence } from "./delivery-history";
import type { PrDoc } from "./docs/pr-doc";
import { phaseDocPath } from "./kinds";
import { readSpecPrDocs } from "./pr-sync";
import { readWritablePlan, type JoinedPlan } from "./state-source";

export interface MergedPr {
  spec: string;
  number: number;
  // Exact, unlike the day on the PR document.
  endedAt?: string;
}

// Planned at the tip, from the PR document as it is there: whoever recorded the merge, and with which version.
export function mergeProofPlan(merged: readonly MergedPr[], evidence: MergeEvidence): RecordPlan {
  return (view) => {
    const ops: RecordOp[] = [];
    for (const spec of new Set(merged.map((pr) => pr.spec))) {
      const plan = readWritablePlan(view, spec);
      if (!plan) continue;
      const docs = readSpecPrDocs(view, spec);
      const proofs = merged.filter((pr) => pr.spec === spec).flatMap((pr) => proofsOf(plan, docs, pr, evidence));
      for (const phase of plan.phases) {
        const proven = proofs.filter((proof) => proof.phase === phase.id).map((proof) => proof.merge);
        if (proven.length) ops.push({ op: "update", path: phaseDocPath(spec, phase.id), patch: { merges: [...(phase.merges ?? []), ...proven] } });
      }
    }
    return ops.length ? { ops, message: `record: merge of ${merged.map((pr) => `${pr.spec} #${pr.number}`).join(", ")} verified` } : { unchanged: true };
  };
}

function proofsOf(plan: JoinedPlan, docs: readonly PrDoc[], { number, endedAt }: MergedPr, evidence: MergeEvidence) {
  return docs.filter((doc) => doc.number === number).flatMap((doc) => mergeProofs(plan.phases, docs, doc, evidence, endedAt));
}

interface MergeWait {
  // The open phase that waits, then the producer it waits for.
  phase: string;
  spec: string;
  id: string;
}

export function mergeWaits(state: SpecState, nodes: ReadonlyMap<string, SpecNode>): MergeWait[] {
  return state.phases.filter((phase) => !phase.done).flatMap((phase) => phase.edges.needsMerged.flatMap((ref) => {
    const resolved = resolvePhaseRef(ref, state, nodes);
    return resolved.kind === "unknown" ? [] : resolved.phases.filter(({ merged }) => !merged).map(({ label }) => {
      const at = label.indexOf("#");
      return { phase: phase.id, spec: at < 0 ? state.spec.name : label.slice(0, at), id: label.slice(at + 1) };
    });
  }));
}

export interface MergeWorld {
  states: ReadonlyMap<string, SpecState>;
  nodes: ReadonlyMap<string, SpecNode>;
  joined(spec: string): JoinedPlan | undefined;
  prs(spec: string): readonly PrDoc[] | undefined;
}

// Merged PRs that an open phase still waits on and that can be proven now. An older plugin records the merge alone,
// so this looks again on every foreground read while something waits.
export function owedMerges({ states, nodes, joined, prs }: MergeWorld, evidence: MergeEvidence, endedAt: (number: number) => string | undefined): MergedPr[] {
  const waited = new Map<string, Set<string>>();
  for (const { spec, id } of [...states.values()].flatMap((state) => mergeWaits(state, nodes))) waited.set(spec, (waited.get(spec) ?? new Set()).add(id));
  return [...waited].flatMap(([spec, ids]) => {
    const plan = joined(spec);
    const docs = prs(spec) ?? [];
    return docs.filter((doc) => doc.state === "merged").flatMap((doc) => {
      if (!plan || doc.number === undefined) return [];
      const ended = endedAt(doc.number);
      const proofs = mergeProofs(plan.phases, docs, doc, evidence, ended);
      return proofs.some((proof) => ids.has(proof.phase)) ? [{ spec, number: doc.number, ...(ended ? { endedAt: ended } : {}) }] : [];
    });
  });
}

// `fetched`: the caller has just brought the default branch up to date.
export function gitMergeEvidence(git: Git, branch: string, fetched = false): MergeEvidence {
  const contains = (sha: string, tip: string) => {
    const { code } = git.run(["--no-replace-objects", "merge-base", "--is-ancestor", sha, tip]);
    return code === 0 ? "yes" : code === 1 ? "no" : "unknown";
  };
  const fetchedRefs = new Set(fetched ? [branch] : []);
  const fetchOnce = (ref: string) => {
    if (fetchedRefs.has(ref)) return false;
    fetchedRefs.add(ref);
    return git.run(["fetch", "-q", "--no-tags", "--no-write-fetch-head", "origin", ref], NETWORK).code === 0;
  };
  return {
    onDefault(sha) {
      const tip = `refs/remotes/origin/${branch}`;
      const known = contains(sha, tip);
      return known !== "yes" && fetchOnce(branch) ? contains(sha, tip) : known;
    },
    // A squash merge leaves the PR's own commits on no branch; GitHub keeps them under refs/pull.
    inHead(sha, { number, head }) {
      const known = contains(sha, head);
      return known === "unknown" && fetchOnce(`refs/pull/${number}/head`) ? contains(sha, head) : known;
    },
  };
}
