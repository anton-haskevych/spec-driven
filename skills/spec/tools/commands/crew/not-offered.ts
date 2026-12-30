import { askedPhases } from "../../crew/asked-phases";
import { phasesHeldByQuestions } from "../../crew/rules/held-by-questions";
import { rowKey } from "../../core/row-key";
import { describeHold, executePicks, type Hold } from "../../crew/holds";
import { workKey, type PassedOver, type Pick } from "../../crew/pick";
import { boardSpecOffered, directCommand, type CrewTerms } from "../../crew/scope";
import { ownerOf } from "../../core/people";
import { readySet } from "../../ready/ready-set";
import { refusalText, whyNoWorker } from "../../ready/who-runs";
import type { TickWorld } from "./tick-world";

export function describePassedOver({ spec, phase: id }: Pick, why: PassedOver, holds: readonly Hold[], { states, layouts }: TickWorld, crew: string | undefined): string {
  switch (why.kind) {
    case "lane": {
      const hold = holds.find(held => executePicks([held]).some(work => workKey(work, states, layouts) === why.key));
      return "its lane is taken by " + (hold ? describeHold(hold) : why.key);
    }
    case "no worker": {
      const phase = states.get(spec)?.phases.find((each) => each.id === id);
      const refusal = phase && whyNoWorker(spec, phase, { place: "here", by: why.by, direct: directCommand(crew) });
      return refusal ? refusalText(refusal) : "its kind changed meanwhile";
    }
    case "question": return UNANSWERED;
    case "merge-back": return "waits for " + why.of.spec + " " + why.of.phase + ": " + why.of.reason;
  }
}

const UNANSWERED = "it or a phase it needs has an unanswered question. Next: answer it, then launch with the answer";

// Why the board never offered this phase to the picker.
export function whyNotOffered(world: TickWorld, run: CrewTerms, work: Pick): string {
  const { spec, phase } = work;
  const node = world.nodes?.get(spec);
  if (node?.meta.stale) return "its plan is stale: " + node.meta.stale + ". Next: review the spec";
  if (node && run.runner && !boardSpecOffered(node, run.runner))
    return "its spec is not offered to " + run.runner + " (owner " + (ownerOf(node.meta) ?? "none") + ", status " + node.status + ")";
  if (phasesHeldByQuestions(askedPhases(run, world.questions), world.states).has(rowKey(work))) return UNANSWERED;
  const row = world.ready.find(ready => ready.spec === spec && ready.phase === phase);
  if (row?.treeBusy) return "its folder is busy, " + row.treeBusy;
  if (row?.onlyOn) return "its spec exists only on " + row.onlyOn + ". Next: publish it";
  if (row?.readyIn) return "it needs " + row.readyIn.needs.join(", ") + ", ticked only in " + row.readyIn.workspace;
  if (row?.sharesWith?.length) return "shares files with work in flight on " + row.sharesWith.join(", ");
  if (row && !row.safe) return "shares files with a phase in flight, or the board could not be read in full";
  const state = world.states.get(spec);
  const waiting = state && world.nodes && readySet(state, world.nodes).waiting.find(entry => entry.phase.id === phase);
  if (waiting) return waiting.reasons.join(", ");
  if (state?.reviewed === false) return "its plan was not reviewed yet. Next: review the spec";
  return "the board shows it in flight in a folder or a session. Next: spec.ts board flight";
}
