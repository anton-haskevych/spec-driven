import { samePhase } from "../core/phase-title";
import type { Result } from "../core/result";
import type { PhaseState } from "../core/spec-state";
import { renderReadySet } from "../ready/render";
import { firstUnheld } from "./held-phases";
import type { PackInput } from "./packs";
import { normalizePhaseHint } from "./request";

type SelectionInput = Pick<PackInput, "state" | "ready" | "held">;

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
  if (id !== undefined && id.toLowerCase() !== "next") {
    const match = uniquePhase(input.state.phases, id);
    if (!match.ok) return { ok: false, reason: `Stop: ${match.reason} in ${input.state.spec.name}. Check the requested phase.` };
    return { ok: true, value: { phase: match.value, note: `from your hint "${hint}"` } };
  }
  const unheld = firstUnheld(input.state.spec.name, input.ready.ready, input.held);
  const phase = unheld.phase;
  if (!phase && unheld.skipped.length > 0) return { ok: false, reason: `Every ready phase is in flight in another session: ${unheld.skipped.join(", ")}. Tell the user and stop.` };
  if (!phase) return { ok: false, reason: noPhaseReady(input) };
  const others = input.ready.ready.length - unheld.skipped.length > 1 ? "first ready phase; others are ready too" : "first ready phase";
  const note = unheld.skipped.length > 0 ? `${others}; skipped ${unheld.skipped.join(", ")}` : others;
  return { ok: true, value: { phase, note } };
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
