import { realpathSync } from "node:fs";
import { isAbsolute, join, relative, sep } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { changeIfUnchanged, readIfPresent } from "../../claims/atomic-file";
import type { Result } from "../../core/result";
import { LOCAL_CODEX } from "../../hooks/codex-scope";
import { sameSession, sameSource } from "../identity";
import { isSessionDescendant } from "../is-session-descendant";
import type { RuntimeSession, SessionRef } from "../sessions";
import type { BoundPilot, CodexEntryDeps } from "./entry";
import { launchPickup, missedReviewTurn, reviewParticipants, uncertain, verifyPickup } from "./pickup-native";
import type { ProbeRpc } from "./probe-rpc";
import { acceptReview } from "./review-accept";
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
  const { request, own, argv } = bound;
  const file = pickupFile(request.cwd, deps.runner);
  const pending = pendingPickup(file);
  const route = deps.reviewLaunch;
  if (route && (!route.current() || !isDeepStrictEqual(route.expected, pending))) return uncertain("review reservation changed");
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
  if (pending?.reviewRoute && pending.successor && pending.reviewTurn !== null && !reviewParticipants(pending, sessions, own.id))
    return uncertain("review participants no longer observed in this checkout");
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
  if (pending?.mode === "review" && outgoing && own.id === pending.successor
    && sessions.some((s) => sameSession(s.ref, outgoing) && (s.status !== "idle" || s.parent))) {
    return { ok: false, reason: "the author still occupies the review or is no longer an independent root" };
  }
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
  if ((pending || request.continueAt) && self?.parent) return { ok: false, reason: "only an independent local root can continue" };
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

async function dispatchAndRefresh(t: Transition, pending?: Pickup): Promise<Result<string>> {
  const result = await t.dispatch();
  if (!result.ok || t.bound.target.mode !== "review") return result;
  const fresh = await recheck(t, pending);
  return fresh.ok ? result : fresh;
}

async function newPickup(t: Transition, head: string): Promise<Result<string>> {
  const { request, own, target, native } = t.bound;
  if (target.mode !== "handoff" && target.mode !== "review") return { ok: false, reason: "local pickup requires an explicit handoff or review" };
  const { cwd, legacyProjectDir, revision } = request;
  const action = target.mode === "review" ? { schema: 2, mode: "review" } as const : { schema: 1, phase: target.phase } as const;
  const route = t.deps.reviewLaunch;
  const p: Pickup = { ...action, ...(route && { reviewRoute: route.pin, ...(route.publishedPlan && { publishedPlan: route.publishedPlan }) }), outgoing: own.id, spec: target.spec, cwd,
    original: realpathSync(legacyProjectDir), revision, root: t.deps.assets.root, head };
  if (!native.endpoint || !t.connect) return { ok: false, reason: "local pickup transport unavailable" };
  const connected = await t.connect(native.endpoint);
  if (!connected.ok) return connected;
  try {
    const reserved = await serializePilotWrite(t.file, async () => {
      if (retired(t.file, own) || pendingPickup(t.file)) return uncertain("a handoff already started");
      const current = await recheck(t);
      if (!current.ok) return current;
      const context = await dispatchAndRefresh(t);
      if (!context.ok) return context;
      p.idleChildren = t.bound.native.snapshot.sessions.flatMap((s) =>
        s.status === "idle" && s.parent && sameSession(s.parent, own) && sameSource(s.ref.source, own.source) ? [s.ref.id] : []);
      const clean = checkout(t, p);
      if (!clean.ok) return clean;
      return reservePickup(t.file, p) ? context : uncertain("another local pickup won the reservation");
    });
    if (!reserved.ok) return reserved;
    const check = (reviewer: Pickup) => readyForReview(t, reviewer);
    if (!route) return await launchPickup(connected.value, t.file, p, check);
    const sent = await serializePilotWrite(t.file, () => route.send(connected.value, t.file, p, check));
    if (!sent.ok) return sent;
    const verified = await existingPickup(t, sent.value);
    return verified.ok ? { ok: true, value: verified.value + " Stop using this checkout. Findings and decisions pending." } : verified;
  } finally { connected.value.close(); }
}

function checkout(t: Transition, p: Pickup): Result<true> {
  if (p.mode !== "review") return pinCheckout(p, t.deps.runner);
  if (p.original !== realpathSync(t.bound.request.legacyProjectDir) || t.file !== pickupFile(p.cwd, t.deps.runner)
    || p.root !== t.deps.assets.root || p.revision !== t.deps.assets.revision) return { ok: false, reason: "review project or package changed" };
  return reviewCheckout(p, t.deps.runner, t.bound.request.reviewedAt);
}

async function readyForReview(t: Transition, p: Pickup): Promise<Result<true>> {
  const { own, native } = t.bound;
  if (!p.successor || native.snapshot.sessions.some((s) => s.ref.id === p.successor)
    || retired(t.file, { source: own.source, id: p.successor })) return { ok: false, reason: "reviewer was already known" };
  const available = await recheck(t, p);
  if (!available.ok) return available;
  const context = await dispatchAndRefresh(t, p);
  if (!context.ok) return context;
  const reviewer = t.bound.native.snapshot.sessions.find((s) => s.ref.id === p.successor && sameSource(s.ref.source, own.source));
  if (!reviewer || reviewer.cwd !== p.cwd || reviewer.parent || reviewer.status !== "idle") {
    return { ok: false, reason: "fresh independent reviewer unavailable" };
  }
  return checkout(t, p);
}

async function authorizedPickup(t: Transition, p: Pickup): Promise<Result<string>> {
  const unchanged = () => JSON.stringify(pendingPickup(t.file)) === JSON.stringify(p);
  if (!unchanged()) return uncertain("pickup changed");
  const available = await recheck(t, p);
  if (!available.ok) return available;
  const pinned = checkout(t, p);
  if (!pinned.ok) return pinned;
  const result = await dispatchAndRefresh(t, p);
  if (!result.ok || p.mode !== "review") return result;
  const committed = checkout(t, p);
  if (!committed.ok) return committed;
  return unchanged() ? result : uncertain("pickup changed");
}

async function finishReview(t: Transition, p: Pickup, reviewedAt: string, rpc: ProbeRpc): Promise<Result<string>> {
  const evidence = t.deps.reviewEvidence;
  if (!evidence) return uncertain("trusted specialist evidence unavailable");
  const coverage = await acceptReview(t.deps.runner, reviewedAt, p, evidence, {
    source: LOCAL_CODEX, request: (method, params) => rpc.request(method, params),
  });
  if (!coverage.ok) return coverage;
  const reports = coverage.value.specialists.map((s) => `- ${s.role} — ${"gap" in s ? "gap (" + s.gap + ")" : s.verdict}`);
  if (coverage.value.kind === "gaps") return {
    ok: false, reason: ["Specialist coverage has gaps. Keep the review reservation.", ...reports].join("\n"),
  };
  const current = await authorizedPickup(t, p);
  if (!current.ok) return current;
  if (t.deps.verifyFindings && !await t.deps.verifyFindings()) return uncertain("local findings evidence changed");
  completePickup(t.file, p);
  return { ok: true, value: [
    `Verified local review commit scope at ${reviewedAt}.`,
    "All five specialists reported.",
    ...reports,
    "Participation does not establish user approval. Report open decisions. No publication, execution or managed close.",
  ].join("\n") };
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
    const missing = reconcile && p.mode === "review" && (p.reviewTurn === undefined || !!p.reviewRoute);
    const before = missing && readIfPresent(t.file);
    const first = missing ? await missedReviewTurn(connected.value, p) : undefined;
    if (missing && (!first || !before || !isDeepStrictEqual(pendingPickup(t.file), p))) return uncertain("review turn unavailable");
    const observed = first ? { ...p, reviewTurn: first.turn, ...(p.reviewRoute && { reviewMessage: first.message }) } : p;
    const verified = await verifyPickup(connected.value, observed, stage);
    if (!verified.ok || (reconcile && p.mode !== "review")) return verified;
    return await serializePilotWrite(t.file, async () => {
      const result = await authorizedPickup(t, p);
      if (!result.ok) return result;
      if (first && before) {
        if (!isDeepStrictEqual(first, await missedReviewTurn(connected.value, p))
          || !(await authorizedPickup(t, p)).ok || (p.reviewRoute && !await t.deps.reviewLaunch?.confirmed(p))
          || (p.reviewTurn === undefined && !changeIfUnchanged(t.file, before, JSON.stringify(observed))))
          return uncertain("review receipt changed");
      }
      if (reconcile) return verified;
      if (request.reviewedAt) return finishReview(t, p, request.reviewedAt, connected.value);
      if (stage === "confirm") completePickup(t.file, p);
      else recordPickup(t.file, { ...p, orientation: verified.value });
      return { ok: true, value: `${result.value}\n\nVerified local pickup at ${p.head}. No managed close or publication.` };
    });
  } finally { connected.value.close(); }
}
