import type { FileChange } from "../core/land-on-ref";
import { isPlainObject } from "./document";
import { planWrites, type RecordOp, type Validate } from "./plan-writes";
import type { UnsentChange } from "./unsent";
import { viewWith, type RecordView } from "./view";
import type { RecordPlan } from "./write";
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
  send: { change: UnsentChange; changes: FileChange[]; message: string; recheck?: string[] }[];
  // `behind`: the remote didn't answer, something on the board is in the way, or older changes that aren't here yet.
  wait: { id: number; reason: string; behind: "denied" | "remote" | "publication" | "board" | "older changes" }[];
  // Without a reason it was on the board already.
  drop: { change: UnsentChange; reason?: string; recover?: true }[];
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
  for (const change of unsent) {
    const dependency = ports.dependency?.(change);
    const plan = planForGroup(change, ports, group, unplannedSpecs);
    if (!plan) {
      if (dependency) heldPaths.add(dependency);
      continue;
    }
    const later = plan(withWaiting), touched = "ops" in later ? later.ops : [];
    const wait = (reason: string, behind: "denied" | "remote" | "publication" | "board") => {
      group.wait.push({ id: change.id, reason, behind });
      for (const { path } of touched) heldPaths.add(path);
      if (dependency) heldPaths.add(dependency);
      heldSpecs.add(specOf(change));
      const written = planWrites(withWaiting, touched, validate);
      if (written.kind === "planned") withWaiting = viewWith(withWaiting, written.changes);
    };
    if (deniedOn(change, confirmed)) {
      wait(change.problem ?? "board push denied", "denied");
      continue;
    }
    if ((dependency && heldPaths.has(dependency)) || touched.some(({ path }) => heldPaths.has(path))) {
      const brought = bring(change, board, group.send);
      if (brought.kind === "gone") group.drop.push({ change, reason: brought.reason });
      else if (brought.kind === "offline") wait(brought.reason, "remote");
      else wait(BEHIND, "board");
      continue;
    }
    const spec = specOf(change);
    const refuse = (reason: string, final = false) => unplannedSpecs.has(spec) || (!final && heldSpecs.has(spec))
      ? wait(BEHIND, "board") : void group.drop.push({ change, reason });
    const written = forDelivery(change, board, plan(board), ports);
    if ("refused" in written) refuse(written.refused, written.final);
    else if ("wait" in written) wait(written.wait, "publication");
    else if (!written.changes.length) group.drop.push({ change });
    else {
      const brought = bring(change, board, group.send);
      if (brought.kind === "gone") group.drop.push({ change, reason: brought.reason });
      else if (brought.kind !== "pushed") wait(brought.reason, brought.kind === "waits" ? "board" : "remote");
      else {
        group.send.push({ change, ...written });
        board = viewWith(board, written.changes);
        withWaiting = viewWith(withWaiting, written.changes);
      }
    }
  }
  return group;
}

function forDelivery(change: UnsentChange, board: RecordView, planned: ReturnType<RecordPlan>, ports: GroupPorts) {
  if ("refused" in planned) return planned;
  const ops = "ops" in planned ? planned.ops : [];
  const stamp = ops.length ? ports.stamp?.(change, board, ops) : undefined;
  const written = planWrites(board, ops, ports.validate, stamp);
  if (written.kind === "invalid") return { refused: written.problems.join("; ") };
  if (written.kind === "conflict") return { refused: `${written.path} changed since it was read` };
  const extra = ports.complete?.(change, board, viewWith(board, written.changes));
  if (extra && "wait" in extra) return extra;
  const message = ("message" in planned ? planned.message : undefined) ?? `record: ${change.command}`;
  return { changes: written.changes.concat(extra?.changes ?? []), message, ...(extra?.recheck && { recheck: extra.recheck }) };
}

function planForGroup(change: UnsentChange, { planners, tooEarly }: GroupPorts, group: Group, unplanned: Set<unknown>): RecordPlan | undefined {
  const checked = replay(change, planners);
  if (checked.kind === "recover") {
    group.drop.push({ change, reason: checked.reason, recover: true });
    return;
  }
  if (checked.kind === "unknown") group.wait.push({ id: change.id, reason: UNKNOWN_COMMAND, behind: "board" });
  else {
    const early = tooEarly?.(change);
    if (early === undefined) return checked.plan;
    group.wait.push({ id: change.id, reason: TOO_EARLY + early, behind: "older changes" });
  }
  unplanned.add(specOf(change));
}

function specOf({ args, id }: UnsentChange): unknown {
  return isPlainObject(args) && typeof args.spec === "string" ? args.spec : id;
}
