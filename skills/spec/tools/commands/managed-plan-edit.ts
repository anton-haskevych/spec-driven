import { isDeepStrictEqual } from "node:util";
import { isGateItem } from "../core/gate";
import { isOffered } from "../core/people";
import type { PhaseFileEdges } from "../phases/template";
import { questionsFolder, validateRecordDoc } from "../plan/kinds";
import { planIntentRunner, type PlanIntents } from "../plan/plan-intents";
import { readWritablePlan, type JoinedPlan } from "../plan/state-source";
import { aboutOf } from "../questions/question-doc";
import { RECORD_LAYOUT } from "../record/layout";
import { UNREADABLE } from "../record/outbox";
import { planWrites } from "../record/plan-writes";
import { recordLayout, viewWith } from "../record/view";
import type { RecordPlan } from "../record/write";
import { readSessionDoc, sessionDocPath } from "../sessions/session-doc";
import { canStamp, STAMP_CONFLICT, type SessionFacts } from "../sessions/stamp";

const COMMANDS = ["task", "set", "move", "add", "split"] as const;
type Command = typeof COMMANDS[number];
export type ManagedPlanRequest = { action: "plan"; expectedTip: string } & {
  [K in Command]: { command: K; intent: Parameters<PlanIntents[K]["plan"]>[0] }
}[Command];

function validEdges(fields: Omit<PhaseFileEdges, "pr"> & { pr?: string | null }): boolean {
  return (!fields.pr || /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(fields.pr))
    && [fields.needs, fields.needsDeployed, fields.sameFilesAs].every((list) => !list
      || (list.length === new Set(list).size && list.every((ref) => /^\S+$/.test(ref))));
}

function validTarget(request: ManagedPlanRequest, plan: JoinedPlan): boolean {
  const phase = (id: string) => plan.phases.find((p) => p.id === id);
  const text = (s: string) => !!s.trim() && s === s.trim() && !/[\r\n]/.test(s);
  switch (request.command) {
    case "task": {
      const i = request.intent;
      if (i.action === "add") return !!phase(i.phase) && i.texts.length > 0 && i.texts.every(text);
      return !!phase(i.phase)?.tasks.some((task) => task.id === i.task) && (i.action === "drop" || text(i.text));
    }
    case "set": {
      const { phase: id, fields } = request.intent;
      return !!phase(id) && Object.keys(fields).length > 0 && (!fields.title || text(fields.title)) && validEdges(fields);
    }
    case "move": {
      const { to, from, tasks } = request.intent;
      return !!phase(to) && tasks.length > 0 && new Set(tasks).size === tasks.length
        && (!from || tasks.every((id) => phase(from)?.tasks.some((t) => t.id === id)));
    }
    case "add": {
      const { after, title, tasks, edges } = request.intent;
      return (!after || !!phase(after)) && text(title) && tasks.every(text) && validEdges(edges);
    }
    case "split": {
      const { id, titles, items } = request.intent;
      return !!phase(id) && titles.length > 0 && titles.every(text) && items.length === titles.length
        && new Set(items.flat()).size === items.flat().length;
    }
  }
}

// Reusing a task ID can silently transfer an old gate approval to new work.
function protectedWorkChanged(before: JoinedPlan, after: JoinedPlan): boolean {
  for (const question of before.questions ?? []) {
    const about = aboutOf(question.about);
    if (!about) continue;
    const remaining = after.phases.find(p => p.id === about.phase);
    if (!question.answer && !remaining?.tasks.some(t => !t.done)) return true;
    if (!about.task) continue;
    const linked = (plan: JoinedPlan) => plan.phases.find((p) => p.id === about.phase)?.tasks.find((t) => t.id === about.task);
    if (about.spec !== before.spec.name || !isDeepStrictEqual(linked(before), linked(after))) return true;
  }
  return before.phases.some((phase) => {
    const next = after.phases.find((p) => p.id === phase.id);
    return !next || (phase.gate && next.gate !== phase.gate) || phase.tasks.some((task) =>
      (task.done || task.gate || isGateItem(task.text)) && !isDeepStrictEqual(task, next.tasks.find((t) => t.id === task.id)));
  });
}

export function pinnedPlan(request: ManagedPlanRequest, facts: SessionFacts, now: Date, checkFiles: (plan: JoinedPlan) => string | undefined): RecordPlan {
  const { command, intent, expectedTip } = request;
  if (request.action !== "plan" || !COMMANDS.includes(command)
    || Object.keys(request).some((key) => !["action", "generation", "command", "intent", "expectedTip"].includes(key))) return UNREADABLE;
  const edit = planIntentRunner(command)(intent);
  if (edit === UNREADABLE || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(intent.spec)) return UNREADABLE;
  return (view) => {
    if (view.tip.kind !== "at" || view.tip.sha !== expectedTip) return { refused: "board changed, reread before editing the plan" };
    const plan = readWritablePlan(view, intent.spec);
    if (!plan || plan.spec.layout !== RECORD_LAYOUT || recordLayout(view) !== RECORD_LAYOUT) {
      return { refused: "complete joined plan on the current board layout required" };
    }
    if (!isOffered(plan.spec.owner, facts.who)) return { refused: "spec assigned to someone else" };
    const session = readSessionDoc(view.doc(sessionDocPath(facts.ref))).doc;
    if (!canStamp(view, facts, now) || (session && (session.tree !== facts.tree
      || (session.spec && session.spec !== intent.spec) || (session.branch && session.branch !== facts.branch)))) {
      return { refused: STAMP_CONFLICT };
    }
    const paths = view.paths();
    const taskIds = plan.phases.flatMap((phase) => phase.tasks.map((task) => task.id));
    if (paths.filter((path) => path.startsWith(questionsFolder(intent.spec))).length !== (plan.questions?.length ?? 0)
      || paths.filter((path) => path.startsWith("specs/" + intent.spec + "/phases/")).length !== plan.phases.length
      || new Set(plan.spec.phases.map((id) => id.toLowerCase())).size !== plan.phases.length
      || !Number.isSafeInteger(plan.spec.planVersion + 1) || new Set(taskIds).size !== taskIds.length) {
      return { refused: "ambiguous board plan or questions" };
    }
    if (!validTarget(request, plan)) return { refused: "invalid plan edit or mismatched target" };
    const change = edit(view);
    if ("unchanged" in change) {
      const problem = checkFiles(plan);
      return problem ? { refused: problem } : change;
    }
    if (!("ops" in change)) return change;
    const preview = planWrites(view, change.ops, validateRecordDoc);
    if (preview.kind !== "planned") return { refused: "invalid or conflicting plan edit" };
    const next = readWritablePlan(viewWith(view, preview.changes), intent.spec);
    if (!next || protectedWorkChanged(plan, next)) return { refused: "preserve completed work, gates and question targets" };
    const problem = checkFiles(next);
    return problem ? { refused: problem } : change;
  };
}
