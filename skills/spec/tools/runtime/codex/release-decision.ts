import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { createExclusive } from "../../claims/atomic-file";
import { releasePublished, type Cleanup, type ReleaseDecision } from "../../commands/handoff-release";
import type { OwnershipDeps } from "../../commands/managed-ownership";
import { keep, type PublishedHandoff } from "../../commands/release-check";
import { fullCommit } from "../../core/commit";
import { isRecord } from "../../core/frontmatter";
import { stateDirIn } from "../../core/git";
import { parseJson } from "../../core/json";
import { releaseAnswer } from "./branch-release";
import { turnToken } from "./entry-success";
import { clearQueue } from "./field-request-guard";
import { readEntry } from "./managed-entry-intent";
import type { PhaseBinding } from "./phase-binding";
import { markerAt } from "./pre-send-recovery";

const hash = (x: unknown) => Bun.CryptoHasher.hash("sha256", JSON.stringify(x), "hex");
type Active = Pick<PhaseBinding, "matchesQuestion" | "matchesAnswer" | "matchesRequest" | "priorApproval" | "originalTurn" | "selectionId" | "binding">;
export type ReleaseTarget = { spec: string; phase: string; reply: boolean };
export function releasePath(common: string, { spec, phase }: Pick<ReleaseTarget, "spec" | "phase">) {
  return stateDirIn(common, "release-handoff-" + hash([spec, phase]) + ".json");
}

export interface Selection {
  cwd: string;
  common: string;
  deps: OwnershipDeps;
  proof: PublishedHandoff;
  active: Active;
  anchor: string;
  executionPath: string;
  publication: string;
  current(): Promise<boolean>;
  intact(): boolean;
}

function prompt(s: Selection, cleanup: Cleanup, turn: string, binding: string) {
  const { proof, cwd, publication, anchor, executionPath } = s;
  const { request, main, board, lane } = proof;
  const pin = hash([proof, cwd, publication, executionPath, anchor, cleanup, turn, binding]);
  return [
    "Release " + request.spec + " phase " + request.phase + " in " + JSON.stringify(cwd) + "?",
    "Verified " + JSON.stringify(request.expected.local?.claim.branch) + " at " + request.head
      + (lane ? " and " + JSON.stringify(lane.specBranch) + " at the same commit." : "."),
    "Default branch " + JSON.stringify(request.defaultBranch) + " at " + main + ".",
    board ? "End only this registration on " + board + " at " + cleanup.child + "." : "No registration to end.",
    "Remove only this claim. Keep the checkout and crew slot. Reply exactly “" + releaseAnswer + "”.",
    "Release check " + pin,
  ].join("\n");
}

export function cleanupOf(value: unknown): Cleanup | undefined {
  if (isRecord(value) && typeof value.mirror === "string" && /^[a-f0-9]{64}$/.test(value.mirror)
    && (value.child === null || (typeof value.child === "string" && fullCommit(value.child))))
    return { child: value.child, mirror: value.mirror };
}

function decision(s: Selection, reply: boolean): ReleaseDecision | undefined {
  const { common, active, anchor, proof: { request } } = s;
  const { originalTurn: turn, selectionId: id, binding } = active;
  const command = "release " + request.spec + " " + request.phase;
  const file = releasePath(common, request);
  const draft = join(common, "spec-driven-release-" + hash([file, turn, binding]) + ".json");
  let saved = readEntry(file);
  let identity = markerAt(file);
  if (!turnToken(id) || !turnToken(turn) || !binding || turn === anchor || id === anchor
    || (turn !== id) !== reply || !active.matchesRequest(command)) return;
  const intact = () => s.intact() && clearQueue(common) && active.selectionId === id && active.originalTurn === turn
    && active.binding === binding && active.matchesRequest(command) && readEntry(file) === saved
    && isDeepStrictEqual(markerAt(file), identity);
  const receipt = (cleanup: Cleanup, approval: string) => JSON.stringify({ cleanup, approval });
  if (saved !== undefined) {
    const row = parseJson(saved);
    const previous = isRecord(row) && cleanupOf(row.cleanup);
    if (reply || !identity || !previous || !isRecord(row) || typeof row.approval !== "string"
      || !turnToken(row.approval) || receipt(previous, row.approval) !== saved) return;
    const current = async () => {
      const prior = await active.priorApproval?.(anchor, releaseAnswer, true);
      return !!prior?.messages?.question && !!prior.messages.answer && !!prior.binding && prior.executionPath === s.executionPath
        && prior.requestHash === hash(command) && prior.replyId === row.approval && turnToken(prior.turnId)
        && new Set([anchor, turn, prior.turnId, prior.replyId]).size === 4
        && prior.questionHash === hash(prompt(s, previous, prior.turnId, prior.binding)) && await s.current() && intact();
    };
    return { previous, current, intact, decide: () => false, reserve: () => false };
  }
  return newDecision(s, { draft, reply, intact, reserve(cleanup) {
    saved = receipt(cleanup, id);
    if (!createExclusive(file, saved, crypto.randomUUID())) return false;
    identity = markerAt(file);
    return !!identity && intact();
  } });
}

function newDecision(s: Selection, input: Pick<ReleaseDecision, "intact" | "reserve"> & { draft: string; reply: boolean }) {
  const { active } = s;
  const { draft, reply } = input;
  const proposed = reply ? cleanupOf(parseJson(readEntry(draft) ?? "")) : undefined;
  const approved = () => !!proposed && !!markerAt(draft) && readEntry(draft) === JSON.stringify(proposed)
    && active.matchesQuestion(prompt(s, proposed, active.originalTurn, active.binding)) && active.matchesAnswer(releaseAnswer);
  if (reply && !approved()) return;
  const intact = () => input.intact() && (!reply || approved());
  return {
    proposed, intact, current: async () => await s.current() && intact(),
    decide(cleanup: Cleanup) {
      if (!intact()) return false;
      if (reply) return isDeepStrictEqual(cleanup, proposed);
      if (!createExclusive(draft, JSON.stringify(cleanup), crypto.randomUUID())) return false;
      return { kind: "release-only", finalAnswer: prompt(s, cleanup, active.originalTurn, active.binding) } as const;
    },
    reserve: input.reserve,
  };
}

export async function requestRelease(selection: Selection | undefined, target: ReleaseTarget) {
  if (!selection || selection.proof.request.spec !== target.spec || selection.proof.request.phase !== target.phase) return keep;
  const approval = decision(selection, target.reply);
  if (!approval || !approval.intact()) return keep;
  const { cwd, common, proof, deps } = selection;
  const result = await releasePublished(cwd, proof, deps, approval);
  if (!result.ok || result.value.kind !== "released" || proof.request.plan.kind !== "joined" || proof.lane) return result;
  const verified = releaseReadback(common, proof, result.value.board);
  if (!verified || !approval.intact()) return keep;
  if (!createExclusive(verified.path, verified.text, crypto.randomUUID()) && readEntry(verified.path) !== verified.text) return keep;
  return result;
}

// The approval file is a write-ahead intent. Only successful release readback
// records this second witness, including the exact registration deletion.
export function releaseReadback(common: string, proof: PublishedHandoff, child: string | null, worker?: import("../../crew/worker-ownership").WorkerHandle) {
  const file = releasePath(common, proof.request);
  const text = readEntry(file);
  const marker = markerAt(file);
  const row = parseJson(text ?? "");
  if (!child || !marker || !isRecord(row) || cleanupOf(row.cleanup)?.child !== child) return;
  if (worker) {
    if (text !== JSON.stringify({ cleanup: cleanupOf(row.cleanup), assignment: hash({ handle: worker, request: proof.request }) })) return;
  } else if (!turnToken(row.approval)) return;
  const path = stateDirIn(common, "crew-released-" + hash(proof.request) + ".json");
  return { path, text: hash([proof.request, proof.board, proof.main, child, text, marker]) };
}
