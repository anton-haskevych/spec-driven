import type { Database } from "bun:sqlite";
import type { FileChange } from "../core/land-on-ref";
import { projectChanged } from "../core/command-change";
import { change, stopsOlder } from "../hub/change";
import type { Lease } from "../hub/lease";
import type { Hub } from "../hub/open";
import { crewId } from "../runtime/identity";
import { confirmedIn } from "./confirmed";
import { savedEvents } from "./event-rules";
import { asStored } from "./change-kinds";
import { planSaved, type Conflict, type Validate } from "./plan-writes";
import { displacedIn, takePlaceOf } from "./displaced";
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
  // `noBoard`: there is none to save it on, or nobody here has read it.
  | { kind: "refused"; reason: string; noBoard?: true }
  | { kind: "invalid"; problems: string[] }
  | Conflict;

// For a change that must happen once. `waits`: it is saved already. `displaced`: the board had no place for it. `moved`: the
// board is not `seenOn` any more, so whoever looked there for it has to look again.
export type SavedOnce = Saved | { kind: "waits" } | { kind: "displaced"; reason: string } | { kind: "moved" };

const authorOf = ({ actor, facts }: SavedChange): string => JSON.stringify({ ...(actor && { actor }), ...(facts && { facts }) });

// Plans a change on what people see now and saves it, all in one step, so two sessions never decide from the same old
// board. Sending plans it again on whatever the remote has by then.
export const saveChange = (place: Place, saved: SavedChange & Saving, plan: RecordPlan, now?: number): Saved => save<never>(place, saved, plan, now);

export function saveOnce(place: Place, saved: SavedChange & Saving & { marker: string }, seenOn: string, plan: RecordPlan, now?: number): SavedOnce {
  const { project } = place, { marker } = saved;
  return save<Exclude<SavedOnce, Saved>>(place, saved, plan, now, (db, { tip }) => {
    if (unsentIn(db, project).some((each) => each.marker === marker)) return { kind: "waits" };
    const given = displacedIn(db, project).find((each) => each.marker === marker);
    if (given) return { kind: "displaced", reason: given.reason };
    return tip.kind === "at" && tip.sha === seenOn ? undefined : { kind: "moved" };
  });
}

function save<Early>({ hub, project, commonDir, planners, validate }: Place, saved: SavedChange & Saving, plan: RecordPlan, now = Date.now(), early?: (db: Database, confirmed: RecordView) => Early | undefined): Saved | Early {
  const readable = (change: SavedChange) => {
    const checked = replay(change, planners);
    return checked.kind === "ready" ? undefined : { kind: "refused" as const, reason: checked.kind === "unknown" ? "unknown board change" : checked.reason };
  };
  let refused: Exclude<Saved, { kind: "saved" }> | Early | undefined;
  const result = change<Saved>(hub, (db) => {
    const not = (why: typeof refused) => (refused = why, { ok: false, reason: "" } as const);
    const confirmed = confirmedIn(db, project);
    if (confirmed.tip.kind === "absent") return not({ kind: "refused", reason: "The board was not read yet. Try again in a moment", noBoard: true });
    const stop = early?.(db, confirmed);
    if (stop) return not(stop);
    const waiting = unsentIn(db, project), visible = withUnsent(confirmed, waiting, planners, validate);
    const planned = plan(visible);
    if ("refused" in planned) return not({ kind: "refused", reason: planned.refused });
    if ("unchanged" in planned) return not({ kind: "unchanged" });
    const written = planSaved(saved, visible, planned.ops, validate);
    if (written.kind !== "planned") return not(written);
    if (!written.changes.length) return not({ kind: "unchanged" });
    const args = saved.settledArgs?.() ?? saved.args, unreadable = readable({ ...saved, args });
    if (unreadable) return not(unreadable);
    const { actor, facts, needsWriter, settles = [], marker = crypto.randomUUID() } = saved;
    const stored = asStored({ command: saved.command, args }, waiting);
    takePlaceOf(db, settles, marker);
    const others = needsWriter !== undefined && stopsOlder(db, needsWriter) ? leftToSend(db, now).filter((each) => each.project !== project) : undefined;
    const events = savedEvents(project, { person: facts?.who ?? "", subject: planned.message ?? saved.command, paths: written.changes.map(({ path }) => path), ...(actor && { bySession: crewId(actor.ref) }) });
    const send = takeSending(db, project, now);
    const id = (db.query<{ seq: number }, []>("SELECT seq FROM sqlite_sequence WHERE name = 'unsent'").get()?.seq ?? 0) + 1;
    return { ok: true, value: { kind: "saved", id, view: viewWith(visible, written.changes), ...(send && { send }), ...(others && { others }) }, events,
      unsent: [{ project, commonDir, kind: stored.command, args: stored.args, madeOn: { tip: saved.madeOn?.tip ?? confirmed.tip.sha, docs: { ...docsAt(visible, written.changes), ...saved.madeOn?.docs } }, actor: authorOf(saved), marker, ...(needsWriter !== undefined && { needsWriter }) }] };
  });
  if (result.ok && result.value.kind === "saved") projectChanged();
  return result.ok ? result.value : refused ?? { kind: "refused", reason: result.reason };
}

function docsAt(view: RecordView, changes: readonly FileChange[]): Record<string, unknown> {
  return Object.fromEntries(changes.flatMap(({ path }) => { const doc = view.doc(path); return doc === undefined ? [] : [[path, doc]]; }));
}
