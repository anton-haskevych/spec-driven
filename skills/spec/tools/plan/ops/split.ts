import { familyOf, nextLetterIds } from "../../phases/ids";
import { phasePointer } from "../../phases/template";
import type { PhaseDoc, Task } from "../docs/phase-doc";
import { phaseDocDone, type JoinedPlan } from "../state-source";
import { findPhaseDoc, insertAfter, type Edit, type PlanChange } from "./change";
import { newPhase } from "./add";
import { placesTaken, type Placed } from "./placed";
import { listIds } from "./id-list";

// Drafts and legacy changes use open positions. New queued changes bind those positions to task IDs.
export interface SplitIntent<T extends number | string = number> {
  spec: string;
  id: string;
  titles: string[];
  items: T[][];
}

// The phase keeps its id; the parts get the next free letters and the tasks, ids and all.
export function splitEdit(intent: SplitIntent<number | string> & { at?: Placed[] }): (plan: JoinedPlan) => Edit<PlanChange> {
  return (plan) => {
    const phase = findPhaseDoc(plan, intent.id);
    if (typeof phase === "string") return { refused: phase };
    if (phaseDocDone(phase)) return { refused: `Phase ${phase.id} is done; add a phase after it with phase add --after ${phase.id}` };
    const ids = intent.at?.map(({ id }) => id) ?? nextLetterIds(phase.id, plan.spec.phases, intent.titles.length);
    if (ids.length < intent.titles.length) return { refused: `Phase ${phase.id} has only ${ids.length} free letters left` };
    const taken = takeTasks(phase, intent.items);
    if (typeof taken === "string") return { refused: taken };
    const places = intent.at ?? intent.titles.map((title, index) => ({ id: ids[index]!, file: phasePointer(ids[index]!, title) })), gone = placesTaken(plan, places);
    if (gone) return gone;
    const parts = intent.titles.map((title, index) => newPhase(places[index]!.id, title, places[index]!.file, phase, taken[index] ?? []));
    const moved = new Set(taken.flat().map((task) => task.id));
    const kept = { ...phase, tasks: phase.tasks.filter((task) => !moved.has(task.id)) };
    const phases = insertAfter(
      plan.phases.map((each) => (each.id === phase.id ? kept : each)),
      familyOf(phase.id, plan.spec.phases),
      parts,
    );
    const added = parts.map((part) => `${part.id} added with ${listIds(part.tasks.map((task) => task.id))}`).join("; ");
    return { phases, line: (version) => `split: phase ${phase.id} keeps ${listIds(kept.tasks.map((task) => task.id))}; ${added} (plan v${version})` };
  };
}

export function takeTasks(phase: PhaseDoc, items: readonly (number | string)[][]): Task[][] | string {
  const open = phase.tasks.filter((task) => !task.done);
  const selected = (item: number | string) => typeof item === "number" ? open[item - 1] : open.find(t => t.id === item);
  const missing = items.flat().find(item => !selected(item));
  if (missing !== undefined) return `no open task #${missing} in phase ${phase.id}; open tasks: ${open.map((task, index) => `#${index + 1} ${task.id}`).join(", ") || "none"}`;
  return items.map(part => part.map(item => selected(item)!));
}
