import { realpathSync } from "node:fs";
import { isAbsolute, join, relative, sep } from "node:path";
import type { Result } from "../../core/result";
import { sameSession, sameSource } from "../identity";
import { isSessionDescendant } from "../is-session-descendant";
import type { RuntimeSession, SessionRef } from "../sessions";
import type { BoundPilot, CodexEntryDeps } from "./entry";
import { launchPickup, uncertain, verifyPickup } from "./pickup-native";
import { reviewCheckout } from "./review-commit";
import { completePickup, pendingPickup, pickupFile, pinCheckout, recordPickup, reservePickup, retired, retiredPickup, serializePilotWrite, type Pickup } from "./pickup-state";

type Dispatch = () => Promise<Result<string>>;
interface Transition {
  bound: BoundPilot;
  deps: CodexEntryDeps;
  connect: CodexEntryDeps["connectPickup"];
  file: string;
  dispatch: Dispatch;
  refresh: () => Promise<Result<true>>;
}

export async function withPickup(bound: BoundPilot, deps: CodexEntryDeps, dispatch: Dispatch, refresh: Transition["refresh"]): Promise<Result<string>> {
  const { request, own, native, argv } = bound;
  const file = pickupFile(request.cwd, deps.runner);
  const pending = pendingPickup(file);
  const session = native.snapshot.sessions.find((s) => sameSession(s.ref, own));
  if ((pending || request.continueAt) && session?.parent) return { ok: false, reason: "only an independent local root can continue" };
  const exclusive = exclusivePilot(bound, file, pending);
  if (!exclusive.ok) return exclusive;
  const connect = bound.target.mode === "review" ? deps.connectReview : deps.connectPickup;
  const transition = { bound, deps, file, dispatch, refresh, connect };
  if (pending) return existingPickup(transition, pending);
  if (request.continueAt) return newPickup(transition, request.continueAt);
  if (bound.target.mode === "review") return { ok: false, reason: "review requires a reserved independent reviewer. Only the outgoing root can request a fresh review at a clean commit." };
  if (argv[0] !== "phase" && !(argv[0] === "lessons" && argv[1] === "add")) return dispatch();
  return serializePilotWrite(file, async () => {
    if (retired(file, own) || pendingPickup(file)) return uncertain("handoff started during discovery");
    return dispatch();
  });
}

function exclusivePilot(bound: BoundPilot, file: string, pending?: Pickup): Result<true> {
  const { own, request, native } = bound;
  const sessions = native.snapshot.sessions;
  const ended = sessions.flatMap((s) => [s.ref, ...(s.parent ? [s.parent] : [])]).filter((ref) => retired(file, ref));
  // The daemon can unload the writer before its idle recon children. A missing
  // parent alone proves nothing. Require the native edge and the saved child ID.
  const belongsTo = (s: RuntimeSession, root: SessionRef) => {
    if (sameSession(s.ref, root) || isSessionDescendant(s, root, sessions)) return true;
    if (!s.parent || !sameSession(s.parent, root) || !sameSource(s.ref.source, root.source)) return false;
    const receipt = pending?.outgoing === root.id ? pending : retiredPickup(file, root);
    return receipt?.cwd === request.cwd && receipt.idleChildren?.includes(s.ref.id);
  };
  const outgoing = pending && { source: own.source, id: pending.outgoing };
  const visible = sessions.filter((s) => {
    if (!sameSource(s.ref.source, own.source)) return true;
    if (ended.some((ref) => belongsTo(s, ref))) return sameSession(s.ref, own) || s.status !== "idle";
    if (!pending || !outgoing) return true;
    if (own.id === pending.successor && belongsTo(s, outgoing)) {
      // Stage A can overlap the retiring root's report, never another active delegate.
      return s.status !== "idle" && (pending.mode === "review" || !!request.confirmed || !sameSession(s.ref, outgoing));
    }
    return !(own.id === pending.outgoing && s.ref.id === pending.successor && request.continueAt);
  });
  const self = sessions.find((s) => sameSession(s.ref, own));
  if (!self || ended.some((ref) => belongsTo(self, ref))) {
    return { ok: false, reason: "local handoff ended this writer; use the successor" };
  }
  return verifyExclusivePilot(request.cwd, visible, own, !!request.continueAt || !!request.reviewedAt);
}

function verifyExclusivePilot(workspace: string, sessions: readonly RuntimeSession[], own: SessionRef, launching: boolean): Result<true> {
  const unavailable = { ok: false, reason: "native session cwd evidence unavailable; exclusive pilot use cannot be verified" } as const;
  try {
    for (const session of sessions) {
      if (sameSession(session.ref, own) || ((!launching || session.status === "idle") && isSessionDescendant(session, own, sessions))) continue;
      if (!isAbsolute(session.cwd)) return unavailable;
      const local = relative(workspace, realpathSync(session.cwd));
      if (local !== ".." && !local.startsWith(`..${sep}`) && !isAbsolute(local)) {
        return { ok: false, reason: "another native session occupies the exclusive pilot checkout" };
      }
    }
    return { ok: true, value: true };
  } catch {
    return unavailable;
  }
}

async function recheck(t: Transition, pending?: Pickup): Promise<Result<true>> {
  const refreshed = await t.refresh();
  if (!refreshed.ok) return refreshed;
  return exclusivePilot(t.bound, t.file, pending);
}

async function newPickup(t: Transition, head: string): Promise<Result<string>> {
  const { request, own, target, native } = t.bound;
  if (target.mode !== "handoff" && target.mode !== "review") return { ok: false, reason: "local pickup requires an explicit handoff or review" };
  const { cwd, legacyProjectDir, revision } = request;
  const action = target.mode === "review" ? { schema: 2, mode: "review" } as const : { schema: 1, phase: target.phase } as const;
  const p: Pickup = { ...action, outgoing: own.id, spec: target.spec, cwd,
    original: realpathSync(legacyProjectDir), revision, root: t.deps.assets.root, head };
  if (!native.endpoint || !t.connect) return { ok: false, reason: "local pickup transport unavailable" };
  const connected = await t.connect(native.endpoint);
  if (!connected.ok) return connected;
  try {
    const reserved = await serializePilotWrite(t.file, async () => {
      if (retired(t.file, own) || pendingPickup(t.file)) return uncertain("a handoff already started");
      const current = await recheck(t);
      if (!current.ok) return current;
      p.idleChildren = t.bound.native.snapshot.sessions.flatMap((s) =>
        s.status === "idle" && s.parent && sameSession(s.parent, own) && sameSource(s.ref.source, own.source) ? [s.ref.id] : []);
      const context = await t.dispatch();
      if (!context.ok) return context;
      const clean = pinCheckout(p, t.deps.runner);
      if (!clean.ok) return clean;
      return reservePickup(t.file, p) ? context : uncertain("another local pickup won the reservation");
    });
    if (!reserved.ok) return reserved;
    return await launchPickup(connected.value, t.file, p);
  } finally { connected.value.close(); }
}

function checkout(t: Transition, p: Pickup): Result<true> {
  return p.mode === "review" ? reviewCheckout(p, t.deps.runner, t.bound.request.reviewedAt) : pinCheckout(p, t.deps.runner);
}

async function existingPickup(t: Transition, p: Pickup): Promise<Result<string>> {
  const { own, request, target, native, argv } = t.bound;
  const reconcile = !!request.continueAt && own.id === p.outgoing && request.continueAt === p.head;
  const successor = own.id === p.successor && !request.continueAt && request.skill === join(p.root, "skills/spec/SKILL.md")
    && (argv[0] === "context" || (p.mode === "review" && p.orientation));
  const mode = p.mode ?? (reconcile ? "handoff" : "resume");
  if (!(reconcile || successor) || mode !== target.mode || p.spec !== target.spec || p.phase !== target.phase || p.cwd !== request.cwd
    || p.revision !== request.revision || p.root !== t.deps.assets.root || p.original !== realpathSync(request.legacyProjectDir)) {
    return uncertain("reserved for the exact handoff and its successor only");
  }
  const clean = checkout(t, p);
  if (!clean.ok) return clean;
  if (!native.endpoint || !t.connect) return uncertain("local pickup transport unavailable");
  const connected = await t.connect(native.endpoint);
  if (!connected.ok) return uncertain(connected.reason);
  try {
    const stage = reconcile ? "reconcile" : target.confirmed ? "confirm" : "orient";
    const verified = await verifyPickup(connected.value, p, stage);
    if (!verified.ok || reconcile) return verified;
    return await serializePilotWrite(t.file, async () => {
      const current = pendingPickup(t.file);
      if (!current || JSON.stringify(current) !== JSON.stringify(p)) return uncertain("pickup changed");
      const available = await recheck(t, current);
      if (!available.ok) return available;
      const pinned = checkout(t, p);
      if (!pinned.ok) return pinned;
      const result = await t.dispatch();
      if (!result.ok) return result;
      if (request.reviewedAt) {
        const committed = checkout(t, p);
        if (!committed.ok) return committed;
        completePickup(t.file, p);
        return { ok: true, value: `Verified local review commit scope at ${request.reviewedAt}. Report actual coverage and open decisions. No publication or managed close.` };
      }
      if (stage === "confirm") completePickup(t.file, p);
      else recordPickup(t.file, { ...p, orientation: verified.value });
      return { ok: true, value: `${result.value}\n\nVerified local pickup at ${p.head}. No managed close or publication.` };
    });
  } finally { connected.value.close(); }
}
