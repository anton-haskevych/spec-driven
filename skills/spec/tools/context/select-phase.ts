import { builds } from "../core/work-kind";
import { rowKey } from "../core/row-key";
import { samePhase } from "../core/phase-title";
import type { Result } from "../core/result";
import type { PhaseState } from "../core/spec-state";
import { renderReadySet } from "../ready/render";
import { firstUnheldBuilder } from "./held-phases";
import type { PackInput } from "./packs";
import { CONTINUE, normalizePhaseHint } from "./request";

type SelectionInput = Pick<PackInput, "state" | "ready" | "held">;

export function namedFollowUp(phase: PhaseState, hint?: string, followUps?: string[]) {
  return !!hint && samePhase(phase.id, normalizePhaseHint(hint)) && followUps?.includes(phase.id)
    && !phase.done && (phase.work === "ask" || phase.work === "check");
}

function uniquePhase(phases: readonly PhaseState[], id: string): Result<PhaseState> {
  const matches = phases.filter((phase) => samePhase(phase.id, id));
  if (!matches[0]) return { ok: false, reason: `no Phase ${id}` };
  if (matches.length > 1) return { ok: false, reason: `ambiguous Phase ${id}` };
  return { ok: true, value: matches[0] };
}

export function exactPhase(phases: readonly PhaseState[], id: string): PhaseState | undefined {
  const match = uniquePhase(phases, id);
  return match.ok && match.value.id === id ? match.value : undefined;
}

export function selectExecutePhase(input: SelectionInput, hint?: string): Result<{ phase: PhaseState; note: string }> {
  const id = hint ? normalizePhaseHint(hint) : undefined;
  if (id?.toLowerCase() === CONTINUE) return leftPhase(input);
  if (id !== undefined && id.toLowerCase() !== "next") {
    const match = uniquePhase(input.state.phases, id);
    if (!match.ok) return { ok: false, reason: `Stop: ${match.reason} in ${input.state.spec.name}. Check the requested phase.` };
    return { ok: true, value: { phase: match.value, note: `from your hint "${hint}"` } };
  }
  const unheld = firstUnheldBuilder(input.state.spec.name, input.ready.ready, input.held);
  const phase = unheld.phase;
  if (!phase && input.ready.ready.some(p => !builds(p))) {
    const skipped = unheld.skipped.length ? "\nIn flight: " + unheld.skipped.join(", ") : "";
    return { ok: false, reason: "No unclaimed design or code is ready. Name a phase to work on it." + skipped + "\n" + renderReadySet(input.ready) };
  }
  if (!phase && unheld.skipped.length > 0) return { ok: false, reason: `Every ready phase is in flight in another session: ${unheld.skipped.join(", ")}. Tell the user and stop.` };
  if (!phase) return { ok: false, reason: noPhaseReady(input) };
  const others = input.ready.ready.filter(builds).length - unheld.skipped.length > 1 ? "first ready phase; others are ready too" : "first ready phase";
  const note = unheld.skipped.length > 0 ? `${others}; skipped ${unheld.skipped.join(", ")}` : others;
  return { ok: true, value: { phase, note } };
}

// Where somebody stopped: a phase that is held, else one that is begun. Several of them are the reader's choice.
function leftPhase(input: SelectionInput): Result<{ phase: PhaseState; note: string }> {
  const { state, held } = input, open = state.phases.filter(({ done }) => !done), holderOf = ({ id }: PhaseState) => held.get(rowKey({ spec: state.spec.name, phase: id }));
  const theirs = open.filter(holderOf), begun = theirs.length ? theirs : open.filter(({ summary }) => summary && summary.deliverables.checked > 0);
  const [phase, ...others] = begun;
  if (!phase) return selectExecutePhase(input);
  if (others.length) return { ok: false, reason: `Several phases were left: ${begun.map((each) => `${each.id} — ${each.name}${holderOf(each) ? ` (${holderOf(each)})` : ""}`).join(", ")}. Ask which one to continue.` };
  return { ok: true, value: { phase, note: "from \"continue\": it was left there" } };
}

// The phase a pack is about: the one it picks for work, else the one it suggests.
export function phaseInView(input: SelectionInput, hint?: string): PhaseState | undefined {
  const selected = selectExecutePhase(input, hint);
  return selected.ok ? selected.value.phase : undefined;
}

function noPhaseReady(input: SelectionInput): string {
  if (input.ready.waiting.length === 0) return "All phases complete — see pr-opening.md for the PR gate.";
  return `No phase is ready to start.\n${renderReadySet(input.ready)}\nTell the user what blocks the spec and stop.`;
}
