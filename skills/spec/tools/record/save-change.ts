import { projectChanged } from "../core/command-change";
import { change, stopsOlder } from "../hub/change";
import type { Lease } from "../hub/lease";
import type { Hub } from "../hub/open";
import { crewId } from "../runtime/identity";
import { confirmedIn } from "./confirmed";
import { savedEvents } from "./event-rules";
import { planSaved, type Conflict, type Validate } from "./plan-writes";
import { takePlaceOf } from "./displaced";
import { leftToSend, takeSending } from "./sending-turn";
import { unsentIn, type SavedChange, type Saving } from "./unsent";
import type { ChangePlanners } from "./next-group";
import { viewWith, type RecordView } from "./view";
import { withUnsent } from "./with-unsent";
import { replay } from "./replay";
import type { RecordPlan } from "./write";

interface Place {
  hub: Hub;
  project: string;
  commonDir: string;
  planners: ChangePlanners;
  validate: Validate;
}

export type Saved =
  // `send`: nobody sends at the moment, and whoever saved this starts the one that does.
  // `others`: where senders of older versions were just stopped.
  // `view`: what people see with it.
  | { kind: "saved"; id: number; view: RecordView; send?: Lease; others?: ReturnType<typeof leftToSend> }
  | { kind: "unchanged" }
  | { kind: "refused"; reason: string }
  | { kind: "invalid"; problems: string[] }
  | Conflict;

const authorOf = ({ actor, facts }: SavedChange): string => JSON.stringify({ ...(actor && { actor }), ...(facts && { facts }) });

// Plans a change on what people see now and saves it, all in one step, so two sessions never decide from the same old
// board. Sending plans it again on whatever the remote has by then.
export function saveChange({ hub, project, commonDir, planners, validate }: Place, saved: SavedChange & Saving, plan: RecordPlan, now = Date.now()): Saved {
  const checked = replay(saved, planners);
  if (checked.kind !== "ready") return { kind: "refused", reason: checked.kind === "unknown" ? "unknown board change" : checked.reason };
  let refused: Exclude<Saved, { kind: "saved" }> | undefined;
  const result = change<Saved>(hub, (db) => {
    const not = (why: typeof refused) => (refused = why, { ok: false, reason: "" } as const);
    const confirmed = confirmedIn(db, project);
    if (confirmed.tip.kind === "absent") return not({ kind: "refused", reason: "The board was not read yet. Try again in a moment" });
    const visible = withUnsent(confirmed, unsentIn(db, project), planners, validate);
    const planned = plan(visible);
    if ("refused" in planned) return not({ kind: "refused", reason: planned.refused });
    if ("unchanged" in planned) return not({ kind: "unchanged" });
    const written = planSaved(saved, visible, planned.ops, validate);
    if (written.kind !== "planned") return not(written);
    if (!written.changes.length) return not({ kind: "unchanged" });
    const { actor, facts, needsWriter, settles = [] } = saved, marker = crypto.randomUUID();
    takePlaceOf(db, settles, marker);
    const others = needsWriter !== undefined && stopsOlder(db, needsWriter) ? leftToSend(db, now).filter((each) => each.project !== project) : undefined;
    const events = savedEvents(project, { person: facts?.who ?? "", subject: planned.message ?? saved.command, paths: written.changes.map(({ path }) => path), ...(actor && { bySession: crewId(actor.ref) }) });
    const send = takeSending(db, project, now);
    const id = (db.query<{ seq: number }, []>("SELECT seq FROM sqlite_sequence WHERE name = 'unsent'").get()?.seq ?? 0) + 1;
    return { ok: true, value: { kind: "saved", id, view: viewWith(visible, written.changes), ...(send && { send }), ...(others && { others }) }, events,
      unsent: [{ project, commonDir, kind: saved.command, args: saved.args, actor: authorOf(saved), marker, ...(needsWriter !== undefined && { needsWriter }) }] };
  });
  if (result.ok && result.value.kind === "saved") projectChanged();
  return result.ok ? result.value : refused ?? { kind: "refused", reason: result.reason };
}
