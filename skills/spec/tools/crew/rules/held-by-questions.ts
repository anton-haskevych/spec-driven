import { prerequisiteRefs } from "../../core/phase-edges";
import { rowKey } from "../../core/row-key";
import type { SpecState } from "../../core/spec-state";
import { parseRef, phasesInRef } from "../../graph/relations";

interface Phase { spec: string; phase: string }
type States = ReadonlyMap<string, Pick<SpecState, "phases">>;

// An unanswered question holds the phase it is about and every phase that needs it, in any spec. Nothing else waits.
// A phase that is done waits for nobody.
export function phasesHeldByQuestions(asked: readonly Phase[], states: States): ReadonlySet<string> {
  const held = new Set(asked.filter((about) => !isDone(about, states)).map(rowKey));
  let known: number;
  do {
    known = held.size;
    for (const [spec, { phases }] of states)
      for (const { id, edges, done } of phases)
        if (!done && prerequisiteRefs(edges).some((ref) => needsOneOf(held, ref, spec, states))) held.add(rowKey({ spec, phase: id }));
  } while (held.size > known);
  return held;
}

function isDone({ spec, phase }: Phase, states: States): boolean {
  return states.get(spec)?.phases.find(({ id }) => id === phase)?.done === true;
}

function needsOneOf(held: ReadonlySet<string>, raw: string, from: string, states: States): boolean {
  const ref = raw.replace(/^phase\s+/i, "").trim();
  const { target, phases } = ref.includes("#") || states.has(ref) ? parseRef(ref) : { target: from, phases: ref };
  const ids = states.get(target)?.phases.map(({ id }) => id) ?? [];
  return (phases ? phasesInRef(phases, ids) : ids).some((phase) => held.has(rowKey({ spec: target, phase })));
}
