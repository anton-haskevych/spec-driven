import { ghClient, prLookup } from "../../pr/gh";
import type { BoardInputs } from "../../board/inputs";
import { crewCandidates } from "../../board/lanes";
import { splitKey } from "../../core/row-key";
import { loadBoardInputs } from "../../board/load";
import type { Result } from "../../core/result";
import type { CrewDeps } from "../../crew/deps";
import { specLayout } from "../../pr/groups";
import { questionRows } from "../../questions/list";
import { recordViewOf } from "../../record/read";
import type { LiveSession } from "../../sessions/live";
import { bringUpToDate } from "../../sync/bring-up-to-date";
import { ownSessionId } from "../../sessions/own";
import type { ObserveBoard, TickBoards } from "./tick-world";

// The folder of a new worker takes a while, and the remote is asked again after it. A session that is asking already can take
// as long as its lease.
const PATIENCE_MS = 45_000;

export function boardObserver(root: string, deps: CrewDeps): ObserveBoard {
  return deps.observeBoard ?? (async (after) => {
    const now = () => deps.now().getTime();
    const current = await bringUpToDate(root, deps, { now, ...(after !== undefined && { after, patience: PATIENCE_MS }) });
    if (after !== undefined && !current) return { ok: false, reason: "nobody could read the remote since it was picked" };
    return loadBoardInputs(root, { local: false, ownSessionId: ownSessionId(deps.env) }, deps, deps.now());
  });
}

export function crewBoards(root: string, deps: CrewDeps): Required<TickBoards> & { observe: ObserveBoard } {
  const observe = boardObserver(root, deps);
  return {
    observe,
    async world() {
      const inputs = await observe();
      if (!inputs.ok) return inputs;
      return { ok: true, value: selectionWorld(inputs.value, deps.now()) };
    },
    lookup: branch => prLookup(ghClient(root, deps.runner), branch),
  };
}

function publishedHandoffs(inputs: BoardInputs) {
  const paths = new Map<string, string>();
  const published = inputs.plans.published ?? inputs.plans;
  if (published.record.kind !== "read" || !published.record.live) return paths;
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

export function selectionWorld(inputs: BoardInputs, now: Date, proposed?: ReadonlyMap<string, import("../../plan/state-source").JoinedPlan>) {
  const sessions: Result<LiveSession[]> = inputs.sessions === "local" ? { ok: false, reason: "sessions not read" } : inputs.sessions;
  const view = recordViewOf(inputs.plans.record);
  const questions = (view ? questionRows(view) : []).filter(q => !proposed?.has(q.spec));
  for (const [spec, plan] of proposed ?? []) {
    for (const q of plan.questions ?? []) if (!q.answer) questions.push({ ...q, spec, version: "proposed" });
  }
  const { states, nodes, prs } = inputs;
  const handoffs = publishedHandoffs(inputs);
  const layouts = new Map([...states].map(([name, state]) => [name, specLayout(state, nodes.get(name)?.specBranch)]));
  const phaseTasks = (name: string, phase: string) => inputs.plans.joined(name)?.phases.find((doc) => doc.id === phase)?.tasks;
  return { knownClaims: inputs.knownClaims, owedMerges: inputs.owedMerges, prFailure: prs !== "local" && !prs.ok ? prs.reason : undefined,
    prs: prs !== "local" && prs.ok ? prs.value : [], plans: inputs.plans, sessions, nodes, claims: inputs.claims,
    handoffs, joinedActivity: inputs.joinedActivity, ready: crewCandidates(inputs, now, new Set(handoffs.keys())), states, layouts, phaseTasks, questions };
}
