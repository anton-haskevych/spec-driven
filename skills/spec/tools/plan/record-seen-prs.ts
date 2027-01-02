import { readSpecMeta } from "../core/spec-meta";
import type { SpecState } from "../core/spec-state";
import { markRequiredChecks, type SpecNode } from "../graph/nodes";
import type { PrRow } from "../pr/checks/rollup";
import type { RecordPort } from "../record/ref";
import type { RecordView } from "../record/view";
import type { RecordPlan } from "../record/write";
import { guardedWrite } from "../runtime/write-guard";
import { mergeProofPlan } from "./merge-proof";
import { prSyncPlan, readSpecPrDocs } from "./pr-sync";
import type { Doubt } from "./stored-answers";
import type { SpecEvidence } from "./spec-evidence";
import { nothingLeft, writeSpecs, type Unwritten } from "./write-specs";
import { planSourceOf, type PlanSource } from "./read-plans";
import { unrecordedPrs, type JudgedBy } from "./seen-prs";
import { joinedSpecState } from "./state-source";

const SPEC_DOC = /^specs\/([^/]+)\/spec\.json$/;

const OWED = "a merge has to be proven before its document changes", UNREAD = "Git gave no answer";

// Writes what GitHub shows about the board's PRs onto their documents and phases. It compares everything each time, so what
// a process left undone is done by the next one. Git is asked while it compares. The writes run again when the board moves,
// and take what is known by then.
export async function recordSeenPrs(port: RecordPort, confirmed: RecordView, rows: readonly PrRow[], defaultBranch: string, evidence: Pick<SpecEvidence, "asking" | "kept">): Promise<Unwritten> {
  const plans = planSourceOf({ kind: "read", view: confirmed, live: true });
  const { sightings, merged } = unrecordedPrs({ ...joinedSpecs(plans, confirmed), plans, rows, defaultBranch }, evidence.asking);
  const merging = [...new Set(merged.map(({ spec }) => spec))], seen = [...new Set(sightings.map(({ spec }) => spec))];
  const mergedOf = (spec: string) => merged.filter((pr) => pr.spec === spec), sightingsOf = (spec: string) => sightings.filter((pr) => pr.spec === spec);
  const allProofs = (view: RecordView, spec: string, by: JudgedBy) => mergeProofPlan(mergedPrs(view, spec), by.evidence)(view);

  // What the writes will ask, asked now. A finished spec nobody waits for can have a proof that nobody wants.
  const provable = merging.filter((spec) => "ops" in mergeProofPlan(mergedOf(spec), evidence.asking(spec).evidence)(confirmed));
  const unwanted = new Set<string>();
  for (const spec of seen) {
    prSyncPlan(sightingsOf(spec), evidence.asking(spec).isAncestor, confirmed, defaultBranch)(confirmed);
    if ("ops" in allProofs(confirmed, spec, evidence.asking(spec)) && !merging.includes(spec)) unwanted.add(spec);
  }

  // A sighting can put a newer PR's number on a merged document, and its merge couldn't be proven afterwards.
  const syncOnceProven = (spec: string): RecordPlan => (view) => {
    const open = new Set<Doubt>(), by = evidence.kept(spec, (why) => open.add(why));
    const isOwed = "ops" in allProofs(view, spec, by) && !unwanted.has(spec), planned = prSyncPlan(sightingsOf(spec), by.isAncestor, confirmed, defaultBranch)(view);
    if (!("ops" in planned)) return planned;
    return open.has("failed") || open.has("not asked") ? { refused: UNREAD, waits: true } : isOwed ? { refused: OWED, waits: true } : planned;
  };
  const prove = (specs: readonly string[]) => writeSpecs(port, specs, (spec) => mergeProofPlan(mergedOf(spec), evidence.kept(spec).evidence));
  const done = await guardedWrite(async (): Promise<Unwritten> => {
    const first = await prove(provable);
    if (first.why) return first;
    const synced = await writeSpecs(port, seen.filter((spec) => !isLeft(first, spec)), syncOnceProven);
    const both = together(first, synced);
    return both.why ? both : together(both, await prove(merging.filter((spec) => seen.includes(spec) && !isLeft(both, spec))));
  });
  return done.ok ? done.value : { why: done.reason, ...nothingLeft() };
}

const isLeft = ({ refused, later }: Unwritten, spec: string) => refused.has(spec) || later.has(spec);
const together = (a: Unwritten, b: Unwritten): Unwritten => ({ ...b, refused: new Map([...a.refused, ...b.refused]), later: new Map([...a.later, ...b.later]) });

const mergedPrs = (view: RecordView, spec: string) =>
  readSpecPrDocs(view, spec).flatMap(({ number, state }) => number !== undefined && state === "merged" ? [{ spec, number }] : []);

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
