import type { BoardInputs } from "../../board/inputs";
import { crewCandidates } from "../../board/lanes";
import { splitKey } from "../../core/row-key";
import type { Result } from "../../core/result";
import { specLayout } from "../../pr/groups";
import { questionRows } from "../../questions/list";
import { isGoodToShow, recordViewOf } from "../../record/read";
import type { LiveSession } from "../../sessions/live";

function publishedHandoffs(inputs: BoardInputs) {
  const paths = new Map<string, string>();
  const published = inputs.plans.published ?? inputs.plans;
  if (published.record.kind !== "read" || !isGoodToShow(published.record)) return paths;
  for (const [key, activity] of inputs.joinedActivity) {
    const [path] = activity.wipIn;
    if (!path || activity.wipIn.length !== 1 || activity.tickedIn.length || activity.built) continue;
    const { spec, phase } = splitKey(key);
    const doc = published.joined(spec)?.phases.find(p => p.id === phase);
    if (!doc?.code || !doc.handoff || doc.retired || doc.deployed || !doc.tasks.some(t => t.done)
      || !doc.tasks.some(t => !t.done) || doc.tasks.some(t => t.unpushed)) continue;
    const handedOff = Date.parse(doc.handoff.at);
    if (!Number.isFinite(handedOff) || doc.tasks.some(t => t.doneAt && Date.parse(t.doneAt) > handedOff)) continue;
    if (inputs.claims.some(h => h.claim.workspace === path || (h.claim.spec === spec && h.claim.phase === phase))) continue;
    paths.set(key, path);
  }
  return paths;
}

export function selectionWorld(inputs: BoardInputs, now: Date, proposed?: ReadonlyMap<string, import("../../plan/state-source").JoinedPlan>, spec?: string) {
  const sessions: Result<LiveSession[]> = inputs.sessions === "local" ? { ok: false, reason: "sessions not read" } : inputs.sessions;
  const view = recordViewOf(inputs.plans.record);
  const questions = (view ? questionRows(view) : []).filter(q => proposed?.get(q.spec)?.questions === undefined);
  for (const [spec, plan] of proposed ?? []) {
    for (const q of plan.questions ?? []) if (!q.answer) questions.push({ ...q, spec, version: "proposed" });
  }
  const { states, nodes, prs } = inputs;
  const handoffs = publishedHandoffs(inputs);
  const layouts = new Map([...states].map(([name, state]) => [name, specLayout(state, nodes.get(name)?.specBranch)]));
  const phaseTasks = (name: string, phase: string) => inputs.plans.joined(name)?.phases.find((doc) => doc.id === phase)?.tasks;
  return { incomplete: inputs.incomplete, knownClaims: inputs.knownClaims, owedMerges: inputs.owedMerges, prFailure: prs !== "local" && !prs.ok ? prs.reason : undefined,
    prs: prs !== "local" && prs.ok ? prs.value : [], plans: inputs.plans, sessions, nodes, claims: inputs.claims,
    handoffs, joinedActivity: inputs.joinedActivity, ready: crewCandidates(inputs, now, new Set(handoffs.keys()), spec), states, layouts, phaseTasks, questions };
}
