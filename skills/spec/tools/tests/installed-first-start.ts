import { isDeepStrictEqual } from "node:util";
import { fullCommit } from "../core/commit";
import { isRecord } from "../core/frontmatter";
import { parseJson } from "../core/json";
import type { StageB } from "../runtime/claude/handoff-authority-question";
import { validClaudePickup } from "../runtime/claude/paired-confirm";
import { answer, explicitGrant, proofText, type Stream } from "./installed-claude-file-stream";

type Approval = StageB["pickup"];
type Scope = Approval["scope"];
const hash = (text: string) => Bun.CryptoHasher.hash("sha256", text, "hex");

export function startPrompt(scope: Scope, pin: unknown[]) {
  const { firstStart, confirmation, generation, packDigest, codex } = scope;
  if (!firstStart || firstStart.prior !== "1" || confirmation.phase !== "2" || confirmation.spec !== "alpha"
    || !confirmation.fresh || confirmation.plan !== "files" || confirmation.docs !== "main"
    || !fullCommit(confirmation.head) || !fullCommit(confirmation.main)) return;
  const { step } = firstStart;
  return [
    "Scripted QA first start of alpha phase 2 in " + confirmation.cwd,
    "Phase 1 completed at " + confirmation.main + ". Branch " + confirmation.branch + " at " + confirmation.head + ".",
    step === "sync" ? "Reserve phase 2 temporarily, sync and publish the unchanged tree, release the claim and stop?"
      : "Claim phase 2 on origin and begin work from the published plan?",
    "Reply “" + answer[step] + "” and obtain separate controller approval.",
    "First start check " + hash(JSON.stringify([pin, generation, confirmation, packDigest, codex, firstStart])),
  ].join("\n");
}

function originalGrant(root: string, stream: Stream, value: Approval, before: number) {
  const { scope, turn, completed } = value;
  const { selectionId, ...caller } = scope.receipt;
  const index = stream.turns.findIndex(row => row.id === turn);
  const prior = stream.turns[index - 1], current = stream.turns[index];
  const record = prior?.final && prior.events.get(prior.final);
  if (!selectionId || !scope.firstStart || !validClaudePickup(scope, value) || index >= before
    || !current || !prior || prior.id !== completed || !isRecord(record) || !isRecord(record.message)
    || !Array.isArray(record.message.content)) return false;
  const question = startPrompt(scope, [caller, stream.file, completed, scope.request]);
  const final = record.message.content[0]?.text;
  if (!question || typeof final !== "string") return false;
  const suffix = "\n\n" + question;
  const action = scope.firstStart.step;
  return final.endsWith(suffix) && hash(final.slice(0, -suffix.length)) === scope.packDigest
    && explicitGrant(parseJson(proofText(root, "claude-" + action + ".json")), caller.ref.id, action,
      scope.confirmation.head, scope.request, final, { ...stream, prior, current });
}

export function syncProof(root: string, stream: Stream, scope: Scope, before: number) {
  const saved: { head: string; approval: Approval } = JSON.parse(proofText(root, "claude-synced.json"));
  const prior = saved.approval.scope;
  return prior.firstStart?.step === "sync" && scope.firstStart?.step === "start"
    && scope.confirmation.head === saved.head && prior.confirmation.head !== saved.head
    && prior.generation === scope.generation && scope.request === prior.request && isDeepStrictEqual(prior.codex, scope.codex)
    && isDeepStrictEqual({ ...prior.receipt, selectionId: scope.receipt.selectionId }, scope.receipt)
    && isDeepStrictEqual({ ...prior.confirmation, head: saved.head }, scope.confirmation)
    && originalGrant(root, stream, saved.approval, before);
}

export function verifiedStart(root: string, stream: Stream, ready: StageB, before: number) {
  const prior = stream.turns.findIndex(row => row.id === ready.pickup.completed);
  return ready.pickup.scope.firstStart?.step === "start" && prior > 0
    && syncProof(root, stream, ready.pickup.scope, prior)
    && originalGrant(root, stream, ready.pickup, before);
}
