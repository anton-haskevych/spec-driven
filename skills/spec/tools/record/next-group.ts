import type { FileChange } from "../core/land-on-ref";
import { kindOf, namedSpecs } from "./change-kinds";
import { planSaved, type RecordOp, type Validate } from "./plan-writes";
import type { UnsentChange } from "./unsent";
import { viewWith, type RecordView } from "./view";
import type { RecordPlan, Said } from "./write";
import type { SessionActor } from "../sessions/session-doc";
import { replay } from "./replay";

// How each command's saved arguments become a plan again. Undefined: they can't be read.
export type ChangePlanners = Readonly<Record<string, (args: unknown, actor?: SessionActor) => RecordPlan | undefined>>;

// What the remote says about the commit a change names. `waits`: a release holds its branch. `gone`: the branch went on
// without it. A change that names none is always there.
export type Brought = { kind: "pushed" } | { kind: "offline" | "waits" | "gone"; reason: string };

export interface GroupPorts {
  planners: ChangePlanners;
  complete?(change: UnsentChange, before: RecordView, after: RecordView): Completion | undefined;
  dependency?(change: UnsentChange): string | undefined;
  validate: Validate;
  bring(change: UnsentChange, view: RecordView, accepted: Readonly<Group["send"]>): Brought;
  // Why older ones of the same clone, which go first, are not here yet.
  tooEarly?(change: UnsentChange): string | undefined;
  // What the session says about itself in the same commit. It is left out when the board has something newer.
  stamp?(change: UnsentChange, view: RecordView, ops: readonly RecordOp[]): RecordOp[];
}

type Completion = { changes: FileChange[]; recheck?: string[] } | { wait: string };

export interface Group {
  // `before`: the board it goes on top of.
  send: { change: UnsentChange; changes: FileChange[]; message: string; before: RecordView; said: readonly Said[]; recheck?: string[] }[];
  // `behind`: the remote didn't answer, something on the board is in the way, or older changes that aren't here yet.
  wait: { id: number; reason: string; behind: "denied" | "remote" | "publication" | "board" | "older changes" }[];
  // Without a reason it was on the board already.
  // `keep`: all of it stays here, whatever its kind.
  drop: { change: UnsentChange; reason?: string; keep?: true }[];
}

export const deniedOn = (change: UnsentChange, view: RecordView) => view.tip.kind === "at" && change.deniedAt === view.tip.sha;

export const UNKNOWN_COMMAND = "this version doesn't know it, a newer one sends it";
const TOO_EARLY = "older changes of the version before this one are still in files here and go first, but ";
const BEHIND = "an earlier change of the same phase or plan waits";

// What can go now, in order. Each is planned on the board as the ones before it leave it. A change that waits holds only
// later ones that touch one of its documents or need what it does.
export function nextGroup(confirmed: RecordView, unsent: readonly UnsentChange[], ports: GroupPorts): Group {
  const { validate, bring } = ports;
  const group: Group = { send: [], wait: [], drop: [] };
  let withWaiting = confirmed, board = confirmed;
  const heldPaths = new Set<string>(), heldSpecs = new Set<unknown>(), unplannedSpecs = new Set<unknown>();
  const taken = new Map<string, string>(), lostPlans = new Map<unknown, string>();
  for (const change of unsent) {
    const dependency = ports.dependency?.(change);
    const plan = planForGroup(change, ports, group, unplannedSpecs);
    if (!plan) {
      if (dependency) heldPaths.add(dependency);
      continue;
    }
    const later = plan(withWaiting), touched = "ops" in later ? later.ops : [];
    const lost = specsOf(change).flatMap((spec) => lostPlans.get(spec) ?? [])[0] ?? touched.flatMap(({ path }) => taken.get(path) ?? [])[0];
    if (lost !== undefined) {
      group.drop.push({ change, reason: `it was meant for something that found no place: ${lost}`, keep: true });
      continue;
    }
    const wait = (reason: string, behind: "denied" | "remote" | "publication" | "board") => {
      group.wait.push({ id: change.id, reason, behind });
      for (const { path } of touched) heldPaths.add(path);
      if (dependency) heldPaths.add(dependency);
      for (const spec of specsOf(change)) heldSpecs.add(spec);
      const written = planSaved(change, withWaiting, touched, validate);
      if (written.kind === "planned") withWaiting = viewWith(withWaiting, written.changes);
    };
    if (deniedOn(change, confirmed)) {
      wait(change.problem ?? "board push denied", "denied");
      continue;
    }
    const blocked = (dependency && heldPaths.has(dependency)) || touched.some(({ path }) => heldPaths.has(path));
    const written = blocked ? undefined : forDelivery(change, board, plan(board), ports);
    if (written && "refused" in written) {
      const specs = specsOf(change);
      if (specs.some((spec) => unplannedSpecs.has(spec) || (!written.final && heldSpecs.has(spec)))) wait(BEHIND, "board");
      else {
        group.drop.push({ change, reason: written.refused });
        for (const path of written.taken ?? []) taken.set(path, written.refused);
        if (kindOf(change.command)?.bringsPlan) for (const spec of specs) lostPlans.set(spec, written.refused);
      }
    } else if (written && "hold" in written && written.hold !== undefined) wait(written.hold, "board");
    else if (written && "wait" in written) wait(written.wait, "publication");
    else if (written && !written.changes.length) group.drop.push({ change });
    else {
      const brought = bring(change, board, group.send);
      if (brought.kind === "gone") group.drop.push({ change, reason: brought.reason });
      else if (brought.kind === "offline") wait(brought.reason, "remote");
      else if (!written) wait(BEHIND, "board");
      else if (brought.kind === "waits") wait(brought.reason, "board");
      else {
        group.send.push({ change, before: board, ...written });
        board = viewWith(board, written.changes);
        withWaiting = viewWith(withWaiting, written.changes);
      }
    }
  }
  return group;
}

function forDelivery(change: UnsentChange, board: RecordView, planned: ReturnType<RecordPlan>, ports: GroupPorts) {
  if ("refused" in planned) return planned;
  if ("hold" in planned && planned.hold !== undefined) return { hold: planned.hold };
  const ops = "ops" in planned ? planned.ops : [];
  const stamp = ops.length ? ports.stamp?.(change, board, ops) : undefined;
  const written = planSaved(change, board, ops, ports.validate, stamp);
  if (written.kind === "invalid") return { refused: written.problems.join("; ") };
  if (written.kind === "conflict") return { refused: `${written.path} changed since it was read` };
  const extra = ports.complete?.(change, board, viewWith(board, written.changes));
  if (extra && "wait" in extra) return extra;
  const message = ("message" in planned ? planned.message : undefined) ?? `record: ${change.command}`;
  return { changes: written.changes.concat(extra?.changes ?? []), message, said: "said" in planned ? planned.said ?? [] : [], ...(extra?.recheck && { recheck: extra.recheck }) };
}

function planForGroup(change: UnsentChange, { planners, tooEarly }: GroupPorts, group: Group, unplanned: Set<unknown>): RecordPlan | undefined {
  const checked = replay(change, planners);
  if (checked.kind === "recover") {
    group.drop.push({ change, reason: checked.reason, keep: true });
    return;
  }
  if (checked.kind === "unknown") group.wait.push({ id: change.id, reason: UNKNOWN_COMMAND, behind: "board" });
  else {
    const early = tooEarly?.(change);
    if (early === undefined) return checked.plan;
    group.wait.push({ id: change.id, reason: TOO_EARLY + early, behind: "older changes" });
  }
  for (const spec of specsOf(change)) unplanned.add(spec);
}

const specsOf = (change: UnsentChange): (string | number)[] => { const specs = namedSpecs(change); return specs.length ? specs : [change.id]; };
