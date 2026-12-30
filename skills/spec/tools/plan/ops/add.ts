import { newWorkProblem, readWork } from "../../core/work-kind";
import { newTasks } from "../docs/new-tasks";
import { withoutUndefined } from "../../core/read-fields";
import { familyOf, nextIntegerId, nextLetterIds } from "../../phases/ids";
import { phasePointer, type PhaseFileEdges } from "../../phases/template";
import type { PhaseDoc, Task } from "../docs/phase-doc";
import type { JoinedPlan } from "../state-source";
import { placesTaken, type Placed } from "./placed";
import { findPhaseDoc, insertAfter, type Edit, type PlanChange } from "./change";

export interface AddIntent {
  spec: string;
  title: string;
  after?: string;
  edges: PhaseFileEdges;
  tasks: string[];
}

export function addEdit(intent: AddIntent & { at?: Placed }, source: "new" | "legacy" = "new"): (plan: JoinedPlan) => Edit<PlanChange> {
  return (plan) => {
    const placed = placement(plan, intent.after, intent.at?.id);
    if (typeof placed === "string") return { refused: placed };
    const problem = newWorkProblem(placed.id, intent.edges);
    if (problem && source === "new") return { refused: problem };
    const file = intent.at?.file ?? phasePointer(placed.id, intent.title), taken = placesTaken(plan, [{ id: placed.id, file }]);
    if (taken) return taken;
    const phase = newPhase(placed.id, intent.title, file, intent.edges, newTasks(plan.phases, placed.id, intent.tasks));
    return {
      phases: insertAfter(plan.phases, placed.family, [phase]),
      line: (version) => `add: phase ${phase.id} — ${phase.title} → ${file}${taskCount(phase.tasks)} (plan v${version})`,
    };
  };
}

// Edges and code copied from a phase file's frontmatter shape; `needs` is always written out.
export function newPhase(id: string, title: string, file: string, edges: PhaseFileEdges, tasks: Task[]): PhaseDoc {
  return withoutUndefined({
    id,
    title,
    outcome: "",
    file,
    needs: [...(edges.needs ?? [])],
    needsMerged: edges.needsMerged?.length ? [...edges.needsMerged] : undefined,
    needsDeployed: edges.needsDeployed?.length ? [...edges.needsDeployed] : undefined,
    sameFilesAs: edges.sameFilesAs?.length ? [...edges.sameFilesAs] : undefined,
    pr: edges.pr,
    ...readWork(edges.work, edges.code ?? true),
    gate: edges.gate,
    why: edges.why,
    tasks,
  });
}

function placement(plan: JoinedPlan, after: string | undefined, given: string | undefined): { id: string; family: string[] } | string {
  const ids = plan.spec.phases;
  if (after === undefined) return { id: given ?? nextIntegerId(ids), family: [] };
  const base = findPhaseDoc(plan, after);
  if (typeof base === "string") return base;
  const id = given ?? nextLetterIds(base.id, ids, 1)[0];
  return id ? { id, family: familyOf(base.id, ids) } : `Phase ${base.id} has no free letter left`;
}

function taskCount(tasks: readonly Task[]): string {
  return tasks.length === 0 ? "" : ` · ${tasks.length} ${tasks.length === 1 ? "task" : "tasks"}`;
}
