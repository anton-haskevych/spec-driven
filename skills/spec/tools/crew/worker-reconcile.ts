import type { RuntimeSession } from "../runtime/sessions";
import { babysitterVerdict, closeOutVerdict, type CloseOut, type CloseOutFacts } from "./close-out";
import { findCrewLine } from "./crew-line";
export type CheckHeldPr = (handle: WorkerHandle) => CloseOut | undefined;
import { sameWorker, sameWorkerSession, type OwnedWorker, type WorkerControl, type WorkerHandle } from "./worker-ownership";

type ProcessStatus = "clear" | "present" | "unknown";
type Completion = {
  handle: WorkerHandle;
  text: string;
  facts: ({ kind: "execute" } & Omit<CloseOutFacts, "crewLine">) | { kind: "babysit"; claimLive: boolean };
};

export interface WorkerObservation {
  handle: WorkerHandle;
  newestTurn: string;
  activity: "running" | "completed" | "interrupted" | "failed" | "unknown";
  attention?: RuntimeSession["attention"];
  children?: { foreground: ProcessStatus; yielded: ProcessStatus; descendants: ProcessStatus };
  completion?: Completion;
  control?: WorkerControl & { handle: WorkerHandle; outcome: "acknowledged" | "failed" | "unknown" };
}

export type WorkerDecision =
  | { capacity: "hold"; worker: OwnedWorker; kind: "wait" }
  | { capacity: "hold"; worker: OwnedWorker; kind: "attention"; reason: string }
  | { capacity: "hold"; worker: OwnedWorker; kind: "control"; request: WorkerControl & { handle: WorkerHandle } }
  | { capacity: "hold"; worker: OwnedWorker; kind: "close-out"; verdict: CloseOut }
  | { capacity: "release"; kind: "closed"; verdict: Extract<CloseOut, { kind: "ok" }> };

function attention(worker: OwnedWorker, reason: string): WorkerDecision {
  return { capacity: "hold", worker, kind: "attention", reason };
}

function closeOut(handle: WorkerHandle, completion?: Completion, checkPr?: CheckHeldPr): CloseOut | undefined {
  if (!completion || !sameWorker(handle, completion.handle)) return;
  const { target, cwd } = handle.reservation;
  const { facts, text } = completion;
  if (typeof facts.claimLive !== "boolean") return;
  if (facts.kind === "babysit" && target.kind === "babysit") {
    if (facts.claimLive) return babysitterVerdict(target.id, true, text);
    if (!handle.reservation.heldPr || !text.trim()) return;
    return checkPr?.(handle);
  }
  if (facts.kind !== "execute" || target.kind !== "execute" || facts.tree !== cwd
    || typeof facts.dirty !== "boolean" || (facts.lane && facts.lane.spec !== target.spec)) return;
  const crewLine = findCrewLine(text);
  if (!crewLine) return { kind: "missing", missing: ["no Crew: line"] };
  const verdict = closeOutVerdict({ ...facts, crewLine });
  return verdict.kind === "ok" ? { ...verdict, crewLine } : verdict;
}

function planControl(worker: OwnedWorker, request: WorkerControl): WorkerDecision {
  if (!request.id.trim() || request.id !== request.id.trim()) return attention(worker, "missing control identity");
  const { handle } = worker;
  const { action, id } = request;
  const next: OwnedWorker = action === "interrupt"
    ? { state: "stopping", handle, pending: { action, id } }
    : { state: "archive-pending", handle, pending: { action, id } };
  return { capacity: "hold", worker: next, kind: "control", request: { action, id, handle } };
}

function settled(worker: OwnedWorker, read: WorkerObservation, request?: WorkerControl, checkPr?: CheckHeldPr): WorkerDecision {
  const children = read.children;
  if (children?.foreground !== "clear" || children.yielded !== "clear" || children.descendants !== "clear") {
    return attention(worker, "process cleanup unverified");
  }
  if (read.activity !== "completed") return attention(worker, read.activity);
  const verdict = closeOut(worker.handle, read.completion, checkPr);
  if (!verdict) return attention(worker, "missing owned completion evidence");
  if (verdict.kind === "ok") {
    if ("pending" in worker && worker.pending?.action === "archive") return { capacity: "release", kind: "closed", verdict };
    if (request?.action === "archive") return planControl(worker, request);
  }
  return { capacity: "hold", worker, kind: "close-out", verdict };
}

export function reconcileWorker(worker: OwnedWorker, read?: WorkerObservation, request?: WorkerControl, checkPr?: CheckHeldPr): WorkerDecision {
  if (worker.state === "superseded") return attention(worker, "unowned continuation");
  if (!read || !sameWorkerSession(worker.handle, read.handle) || !read.newestTurn) {
    return attention("pending" in worker ? { ...worker, state: "control-outcome-unknown" } : worker, "ownership unverified");
  }
  if (read.newestTurn !== worker.handle.turn) {
    return attention({ ...worker, state: "superseded" }, "unowned continuation");
  }
  if (read.handle.turn !== worker.handle.turn) return attention(worker, "ownership unverified");
  if (read.attention) {
    const current = read.attention === "error" || read.activity === "running";
    return attention(worker, current ? read.attention : "ownership unverified");
  }
  if ("pending" in worker) {
    const { pending, handle } = worker;
    const receipt = read.control;
    if (!receipt || !sameWorker(handle, receipt.handle) || receipt.id !== pending.id
      || receipt.action !== pending.action || receipt.outcome !== "acknowledged") {
      return attention({ state: "control-outcome-unknown", handle, pending }, "control unconfirmed");
    }
  }
  if (read.activity === "unknown") return attention(worker, "activity unknown");
  if (read.activity === "running") {
    if (worker.state === "owned" && request?.action === "interrupt") return planControl(worker, request);
    return { capacity: "hold", worker, kind: "wait" };
  }
  return settled(worker, read, request, checkPr);
}
