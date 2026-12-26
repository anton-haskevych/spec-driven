import type { SpecFolder } from "../core/spec-folders";
import { BASED_ON_WRITER } from "../hub/schema";
import type { NoteRequest } from "../phases/note";
import { recordViewOf } from "../record/read";
import type { UnsentChange } from "../record/unsent";
import type { RecordView } from "../record/view";
import { displacedNotes, SETTLES_IT } from "./displaced-changes";
import { findPhaseDoc } from "./ops/change";
import { basedOn, isNoteOf } from "./ops/note-baseline";
import type { NoteIntent } from "./ops/phase-state";
import { PLAN_INTENTS } from "./plan-intents";
import type { PhaseOutcome } from "./phase-writer";
import type { PlanSource } from "./read-plans";
import { recordPlanCommand } from "./record-plan";
import { NOT_SENT, type RecordWorld } from "./record-send";
import type { JoinedPlan } from "./state-source";

// One look at the board: what it says, and what this computer still has to send.
export interface BoardSeen {
  joined: JoinedPlan;
  view: RecordView | undefined;
  unsent: readonly UnsentChange[];
}

export function boardSeen({ joined, record }: Pick<PlanSource, "joined" | "record">, spec: string): BoardSeen | undefined {
  const plan = joined(spec);
  return plan && { joined: plan, view: recordViewOf(record), unsent: record.kind === "read" ? record.unsent ?? [] : [] };
}

// Writes, replaces or clears the hand-off note of a phase. `asker`: who does it, by the name the hub knows it.
export async function recordNote(world: RecordWorld, spec: SpecFolder, { joined, view, unsent }: BoardSeen, request: NoteRequest, asker: string): Promise<PhaseOutcome> {
  const found = findPhaseDoc(joined, request.phase), phase = typeof found === "string" ? request.phase : found.id;
  const base = request.basedOn ?? (view && typeof found !== "string" ? basedOn(found.handoff, { spec: spec.name, phase }, view, unsent) : undefined);
  const intent: NoteIntent = { spec: spec.name, phase, ...(request.note === undefined ? {} : { note: request.note }), at: request.at, by: world.actor?.ref.id ?? asker, ...(base && { basedOn: base }) };
  const displaced = displacedNotes(world.changes, spec.name, phase), read = displaced.filter(({ shownTo }) => shownTo.includes(asker)).map(({ id }) => id);
  const outcome = await recordPlanCommand(world, spec, joined, { command: "note", args: intent, plan: (see) => PLAN_INTENTS.note.plan(intent, see, world.actor), saving: { settles: read, ...(base && { needsWriter: BASED_ON_WRITER }) } });
  const isWaiting = outcome.kind === "unchanged" && unsent.some((change) => isNoteOf(change, spec.name, phase));
  if (outcome.kind === "unchanged" && !isWaiting) world.changes?.settle(read);
  const shown: PhaseOutcome = isWaiting ? { ...outcome, line: `${outcome.line} · an earlier edit of it is ${NOT_SENT}` } : outcome;
  return displaced.length > read.length ? { ...shown, notice: `Kept on this computer and not on the board: an earlier edit of phase ${phase}'s hand-off note. ${SETTLES_IT}` } : shown;
}
