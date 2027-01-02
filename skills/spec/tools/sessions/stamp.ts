import { isoTimestamp } from "../core/schedule";
import { readSpecDoc } from "../plan/docs/spec-doc";
import { isPlainObject, mergePatch } from "../record/document";
import type { RecordOp } from "../record/plan-writes";
import type { RecordView } from "../record/view";
import type { RecordPlan } from "../record/write";
import type { TreeWork } from "../workspaces/changes";
import { readSessionDoc, sameActor, sessionDocPath, type SessionActor, type SessionDoc, type SessionMode } from "./session-doc";

// What the command layer knows about the session writing: gathered once per command, at the first try that writes something. The
// plan runs again on every tip it loses a race to, and then it is known.
export interface SessionFacts extends SessionActor {
  who: string;
  tree: string;
  branch?: string;
  work?: TreeWork;
}

// What a write changes about the session itself: registration sets all three, a plan's own ops the spec.
export interface SessionChange {
  mode?: SessionMode;
  spec?: string;
  title?: string;
  planVersion?: number;
}

export const STAMP_CONFLICT = "the stored session is newer, unreadable or belongs to another user, machine or session";

// A slug alone cannot identify the machine. Recheck the actual document on every retry.
export function canStamp(view: RecordView, facts: SessionActor & { who: string }, now: Date): boolean {
  const path = sessionDocPath(facts.ref);
  if (view.version(path) === undefined) return true;
  const raw = view.doc(path);
  if (!isPlainObject(raw) || "schemaVersion" in raw || "version" in raw) return false;
  const earlier = readSessionDoc(raw).doc;
  return !!earlier && sameActor(earlier, facts) && earlier.who === facts.who && Date.parse(earlier.lastWriteAt) <= now.getTime();
}

// Takes the session's document off the board, unless it is somebody else's or was written again.
export function endPlan(facts: SessionActor & { who: string }, now: Date): RecordPlan {
  const path = sessionDocPath(facts.ref);
  let version: string | undefined;
  return (view) => {
    const current = view.version(path);
    if (current === undefined) return { unchanged: true };
    if (!canStamp(view, facts, now) || (version && version !== current)) return { refused: STAMP_CONFLICT };
    version = current;
    return { ops: [{ op: "delete", path, ifVersion: current }], message: "record: session ended" };
  };
}

function preserveExtensions(raw: unknown, earlier: SessionDoc | undefined, doc: SessionDoc): unknown {
  if (!earlier || !isPlainObject(raw)) return doc;
  const extra = Object.entries(raw).filter(([key]) => !Object.hasOwn(earlier, key));
  return { ...Object.fromEntries(extra), ...doc, ref: raw.ref };
}

export function stampSession(view: RecordView, facts: SessionFacts, now: Date, change: SessionChange = {}): RecordOp[] {
  if (!canStamp(view, facts, now)) return [];
  const path = sessionDocPath(facts.ref);
  const raw = view.doc(path);
  const earlier = readSessionDoc(raw).doc;
  const spec = change.spec ?? earlier?.spec;
  const title = change.title ?? earlier?.title;
  const planVersion = spec === undefined ? undefined : change.planVersion ?? readSpecDoc(view.doc(`specs/${spec}/spec.json`)).doc?.planVersion;
  const doc: SessionDoc = {
    ref: facts.ref,
    who: facts.who,
    host: facts.host,
    tree: facts.tree,
    mode: change.mode ?? earlier?.mode ?? "execute",
    lastWriteAt: isoTimestamp(now),
    ...(spec === undefined ? {} : { spec }),
    ...(facts.branch === undefined ? {} : { branch: facts.branch }),
    ...(title === undefined ? {} : { title }),
    ...(planVersion === undefined ? {} : { planVersion }),
    ...(facts.work?.ahead === undefined ? {} : { ahead: facts.work.ahead }),
    ...(facts.work === undefined ? {} : { edited: facts.work.edited }),
  };
  return [{ op: "replace", path, doc: preserveExtensions(raw, earlier, doc) }];
}

// The session stamps every batch it makes: one more op in the same commit, no extra push, and its time
// is the heartbeat. A plan that writes nothing leaves no stamp.
export function withStamp(plan: RecordPlan, facts: () => SessionFacts | undefined, now: Date): RecordPlan {
  return (view) => {
    const intent = plan(view);
    const session = "ops" in intent ? facts() : undefined;
    if (!("ops" in intent) || !session) return intent;
    const stamp = stampOps(view, session, now, intent.ops);
    if (!stamp.length) return { refused: STAMP_CONFLICT };
    return { ...intent, alongside: [...(intent.alongside ?? []), ...stamp] };
  };
}

// Empty when the board has something newer about this session.
export function stampOps(view: RecordView, session: SessionFacts, at: Date, ops: readonly RecordOp[]): RecordOp[] {
  const spec = specTouched(ops);
  return stampSession(view, session, at, spec === undefined ? {} : stampChange(view, spec, ops));
}

function stampChange(view: RecordView, spec: string, ops: readonly RecordOp[]): SessionChange {
  const op = ops.find(({ path }) => path === `specs/${spec}/spec.json`);
  if (!op || op.op === "delete") return { spec };
  const next = op.op === "update" ? mergePatch(view.doc(op.path), op.patch) : op.doc;
  const version = readSpecDoc(next).doc?.planVersion;
  return version === undefined ? { spec } : { spec, planVersion: version };
}

// An execute session never registers; the one spec its write is about says where it works.
function specTouched(ops: readonly RecordOp[]): string | undefined {
  const specs = new Set(ops.flatMap(({ path }) => SPEC_PATH.exec(path)?.[1] ?? []));
  const [only] = specs;
  return specs.size === 1 ? only : undefined;
}

const SPEC_PATH = /^specs\/([^/]+)\//;
