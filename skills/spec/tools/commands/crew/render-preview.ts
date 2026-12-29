import { ownerOf } from "../../core/people";
import type { Result } from "../../core/result";
import type { CrewFacts } from "../../crew/crew-facts";
import { MACHINE_WORKERS } from "../../crew/machine";
import { overseerLine } from "../../crew/overseer";
import type { Pick } from "../../crew/pick";
import { cloudKey, occupies, type CrewRun, type Crews } from "../../crew/rules/crews";
import { refillText } from "../../crew/rules/refill";
import { freeSlots } from "../../crew/rules/slots";
import { APP_NAMES } from "../../runtime/identity";
import { stayLine } from "./cloud-filling";
import type { Recommendation } from "./preview-crew";

export function renderPreview(result: Result<Recommendation>): string {
  if (!result.ok) return "Crew conditional · " + result.reason;
  const choice = result.value;
  const none = (...parts: (string | undefined)[]) => ["Crew picks none", ...parts].filter(Boolean).join(" · ");
  switch (choice.kind) {
    case "paused": return none("the crew is paused", cloudLine(choice.run, choice.rows));
    case "unavailable": return none(choice.node.meta.stale ?? "check owner or status", ownerOf(choice.node.meta) ?? choice.node.status);
    case "missingLane": return none(`assign a lane to ${choice.phase} before starting`);
    case "blocked": return none(choice.reason);
    case "directed": return none(overseerLine(choice.directing), slotsLine(choice.facts));
    case "picks": return renderPicks(choice);
  }
}

function renderPicks(choice: Extract<Recommendation, { kind: "picks" }>): string {
  const { facts, here, waiting, inCloud, moves, stays, cloudHold, assigned, reason, unread, question, needsEnrollment } = choice;
  const named = (picks: readonly Pick[]) => picks.map(pick => pick.phase + ("relaunch" in pick ? " (resume)" : "")).join(", ");
  const moving = moves.picks.map(p => p.phase + " (move) · " + APP_NAMES[cloudKey(p.move.worker.moveToCloud?.destination?.host ?? "claude")]);
  return [`Crew picks ${named(here) || "none"}`, ...moving, inCloud.length && `in the cloud ${named(inCloud)}`, facts.run.runner, slotsLine(facts),
    waiting.length && `waiting for a slot · eligible ${named(waiting)}`,
    assigned.length && `assigned ${assigned.join(", ")} until close-out`,
    stays && stayLine(stays, facts.run), cloudHold, ...moves.waits, reason,
    unread.length && `read before they start · ${unread.map(({ phase, changed }) => `${phase}: ${changed.join("; ")}`).join(" · ")}`,
    question && `${question.kind === "gate" ? "approval" : "decision"} ${question.about}`,
    needsEnrollment && "conditional on board enrollment"].filter(Boolean).join(" · ");
}

function cloudLine(run: CrewRun, crews: Crews): string {
  const active = crews.workers.filter(w => w.run === run.id && w.cloud && occupies(w));
  return [refillText(run), ...active.map(w => `${w.state} ${w.target} · ${APP_NAMES[cloudKey(w.host)]}`)].filter(Boolean).join(" · ");
}

function slotsLine({ run, crews }: CrewFacts): string {
  const place = crews.queue.places.findIndex(({ demand }) => demand.crew === run.id);
  return [`${MACHINE_WORKERS - freeSlots(crews).length} of ${MACHINE_WORKERS} slots busy${place < 0 ? "" : `, place ${place + 1} in line`}`, cloudLine(run, crews)].filter(Boolean).join(" · ");
}
