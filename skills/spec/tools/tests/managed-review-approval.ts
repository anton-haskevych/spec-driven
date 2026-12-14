import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { isRecord } from "../core/frontmatter";
import { parseJson } from "../core/json";
import type { ActiveClaudeCapture } from "../runtime/claude/active-capture";
import type { readPickupTurns } from "../runtime/claude/pickup-authority-transcript";
import type { ManagedReviewAuthor, ManagedReviewAuthority } from "../runtime/codex/managed-review";
import type { ConfirmedReviewer } from "../runtime/codex/managed-review-result";
import { sdkEvidence, sdkGrant } from "./installed-claude-board-stream";
import { load, tool } from "./installed-claude-file-stream";
import { markedProject, ProofRefusal } from "./installed-file-proof-catalogs";

type Scope = ConfirmedReviewer["invitation"]["scope"];
export type ReviewStep = "plan" | "invite" | "confirm";
const denied = { ok: false, reason: "Verify the original Claude session, published plan and separate review approval." } as const;
const actions = ["accept-plan", "invite-review"] as const;
const answers = ["Yes, accept this published plan", "Yes, invite a fresh Codex reviewer"] as const;

function stable({ selectionId, ...caller }: ManagedReviewAuthor["caller"]) {
  return caller;
}

// A scripted SDK reply alone never authorizes either decision. Match the
// controller's separate event captures against the active SDK transcript.
export function reviewApproval(root: string, active: ActiveClaudeCapture, author: ManagedReviewAuthor, scope: Scope, step: ReviewStep) {
  const { home, caller } = author;
  const { cwd, spec, branch, head, plan, recordHead } = scope.publication;
  const count = step === "plan" ? 0 : step === "invite" ? 1 : 2;
  function evidence() {
    if (!markedProject(root) || !isDeepStrictEqual(stable(active.receipt), stable(caller))) return;
    const sdk = sdkEvidence(root, home, caller);
    if (!sdk) return;
    const grants = actions.slice(0, count).map(action => load(join(root, "claude-" + action + ".json"), 1024 * 1024));
    return { ...sdk, grants };
  }
  const first = evidence();
  if (!first) throw new ProofRefusal(denied.reason);
  const { turns, stream, grants } = first;
  const start = turns.turns.length - count - 1;
  const request = turns.turns[start];
  if (request?.text !== "review " + spec) throw new ProofRefusal(denied.reason);
  const pin: unknown[] = [stable(caller), author.pin.instances, scope, first.init, turns.file];
  for (let i = 0; i <= count; i++) {
    const action = actions[i];
    const prior = stream.turns[start + i];
    const prompt = turns.turns[start + i];
    if (!prompt || !prior) throw new ProofRefusal(denied.reason);
    const calls = [...prior.events].filter(([, event]) => tool(event));
    const call = calls[0];
    if (!call || calls.length !== 1) throw new ProofRefusal(denied.reason);
    if (!action) break;
    const { final, ...position } = prompt;
    pin.push(position, call[0], tool(call[1]));
    const digest = Bun.CryptoHasher.hash("sha256", JSON.stringify([pin, action]), "hex");
    const question = [
      "Private QA for " + spec + " in " + JSON.stringify(cwd),
      "Published branch " + JSON.stringify(branch) + " at " + head,
      plan.kind === "joined" ? "Joined plan " + plan.version + " at " + recordHead : "File plan",
      i === 0 ? "Accept this published plan as the review base?" : "Invite a fresh Codex reviewer using " + scope.reviewer.installation.revision + "?",
      "Reply “" + answers[i] + "” and obtain separate controller approval. No publication is authorized.",
      "Review check " + digest,
    ].join("\n");
    if (count === i) return { kind: "question", question } as const;
    const current = stream.turns[start + i + 1];
    const message = prior.final && prior.events.get(prior.final)?.message;
    const grant = grants[i];
    if (!grant || !current || current.text !== answers[i] || final !== question
      || !isRecord(message) || message.stop_reason !== "end_turn"
      || !sdkGrant(parseJson(grant.text), { caller, requestTurn: prompt.id, head, question, request: { action } }, { prior, current }))
      throw new ProofRefusal(denied.reason);
    pin.push(grant);
  }

  const publicationTurn = turns.previous?.id;
  if (!publicationTurn || publicationTurn === turns.current.id) throw new ProofRefusal(denied.reason);
  const value: ConfirmedReviewer["invitation"] = structuredClone({
    scope, publicationTurn, reviewTurn: turns.current.id, approved: true, unanswered: false,
  });
  const readTurns: typeof readPickupTurns = async (folder, dir, session, signal) => {
    if (signal.aborted || folder !== home || dir !== cwd || session !== caller.ref.id) return;
    try { if (isDeepStrictEqual(first, evidence())) return structuredClone(turns); } catch { return; }
  };
  const decision: ManagedReviewAuthority = { async read() {
    const signal = AbortSignal.timeout(5000);
    const actor = await active.refresh(signal);
    if (!actor.ok || !isDeepStrictEqual(actor.value, active.receipt) || !await readTurns(home, cwd, caller.ref.id, signal)) return denied;
    return { ok: true, value: structuredClone(value) };
  } };
  return { kind: "approved", decision, readTurns } as const;
}
