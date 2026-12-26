import { holdsSpecOpen, requiredChecks } from "../../core/spec-completion";
import { waitsOf } from "../../core/phase-needs";
import { rowKey } from "../../core/row-key";
import type { SpecState } from "../../core/spec-state";
import { parseRef, phasesInRef } from "../../core/phase-ref";

interface Phase { spec: string; phase: string }
type States = ReadonlyMap<string, Pick<SpecState, "phases">>;

// An unanswered question holds the phase it is about and every phase that needs it, in any spec. Nothing else waits.
// A phase that is done waits for nobody.
export function phasesHeldByQuestions(asked: readonly Phase[], states: States): ReadonlySet<string> {
  const held = new Set(asked.filter((about) => !isDone(about, states)).map(rowKey));
  if (!held.size) return held;
  const waits = new Map([...states].map(([spec, state]) => [spec, state.phases.map(p => ({
    id: p.id, work: p.work, done: p.done, waits: waitsOf(state, p),
  }))]));
  const required = requiredChecks(waits);
  let known: number;
  do {
    known = held.size;
    for (const [spec, phases] of waits)
      for (const { id, waits, done } of phases)
        if (!done && waits.some(ref => needsOneOf(held, ref, spec, states, required))) held.add(rowKey({ spec, phase: id }));
  } while (held.size > known);
  return held;
}

function isDone({ spec, phase }: Phase, states: States): boolean {
  return states.get(spec)?.phases.find(({ id }) => id === phase)?.done === true;
}

function needsOneOf(held: ReadonlySet<string>, raw: string, from: string, states: States, required: Map<string, Set<string>>): boolean {
  const ref = raw.replace(/^phase\s+/i, "").trim();
  const { target, phases } = ref.includes("#") || states.has(ref) ? parseRef(ref) : { target: from, phases: ref };
  const all = states.get(target)?.phases ?? [];
  const ids = phases ? phasesInRef(phases, all.map(p => p.id))
    : all.filter(p => holdsSpecOpen({ work: p.work, required: required.get(target)?.has(p.id) })).map(p => p.id);
  return ids.some(phase => held.has(rowKey({ spec: target, phase })));
}
