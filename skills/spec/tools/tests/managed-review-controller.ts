import { realpathSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { AsyncRunner, Runner } from "../core/run";
import type { PlanSource } from "../plan/read-plans";
import { readPickupTurns } from "../runtime/claude/pickup-authority-transcript";
import { inviteManagedReview, soleReviewAuthor, type ReviewHost, type ManagedReviewAuthority } from "../runtime/codex/managed-review";
import { ManagedReviewBinding } from "../runtime/codex/managed-review-binding";
import type { ManagedReviewResultAuthority } from "../runtime/codex/managed-review-result";
import { assignmentBase } from "../runtime/codex/managed-review-result-git";
import { localRunner } from "../runtime/codex/planning-publication-git";
import { markedProject, proofProjectAt, ProofRefusal } from "./installed-file-proof-catalogs";
import { verifiedSdkTurns } from "./managed-review-claude";
import { localFindings } from "./managed-review-local";
import { pendingReview, type ReviewController } from "./managed-review-pending";
import { observePickup, type Acknowledgement } from "./managed-review-pickup";

const changed = { ok: false, reason: "Preserve the original review. Recheck the pilot, approval and selected receiver." } as const;

// Controller only. Keep this object alive and retain independent Claude approval.
// await withClaudeReview(async trial => {
//   const ack = await controller.originalAcknowledgement(trial.entry, trial.input);
//   const receiver = await trial.select(ack);
//   try {
//     const pending = await receiver.review(controller);
//     const read = await controller.independentLocalDecision(pending.scope);
//     const local = await pending.confirm(read);
//     if (!local.ok) return local;
//     return await local.value.inspect();
//   }
//   finally { receiver.close(); }
// });
// Use only the actual thread/start and turn/start acknowledgements for
// trial.input unchanged. Never find a replacement by searching.
// assign forwards each batch to the active reviewer, preserving task_name,
// fork_turns and the exact first command. Never submit reports on its behalf.
// verifyCouncil must stop for unresolved decisions. Return the checked context
// only when ready for specialists. synthesize returns the proposed dated
// findings file. Keep the original SDK turn open. The controller's independent
// reader must recheck the separate decision on each call and return Result of
// { scope, turn, approved: true, unanswered: false }. Never infer it from
// the proposal. Inspect before closing either connection. The SDK guard
// still forbids uploads. Only the marked disposable Git fixture continues:
//   const inspected = await local.value.inspect(); // stop on any refusal
//   const prepared = await inspected.preparePublication();
//   const upload = prepared.value;
//   const readPublish = await controller.independentPublicationDecision(upload.scope);
//   const sent = await upload.send(readPublish);
//   const receipt = await upload.receive();
// Retain both readers and the same trial across a lost acknowledgement.
// Never resend to infer success. Preserve uncertain work if receipt fails.
// bun test skills/spec/tools/tests/managed-review-pickup.test.ts
// bun test skills/spec/tools/tests/publish-commands.git.test.ts -t 'Claude invitation'
export async function inviteReviewTrial(root: string, spec: string, author: ReviewHost, decision: ManagedReviewAuthority,
  daemon?: AsyncRunner) {
  const { cwd, common } = author.caller;
  const { originKey } = author.pin;
  const { home } = author;
  const sdk = verifiedSdkTurns(author, decision);
  const readTurns = sdk ?? readPickupTurns;
  const isolated = { GIT_ALLOW_PROTOCOL: "file", GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };
  const git = localRunner(author.runner);
  const sandbox: Runner = { run: (argv, options) => git.run(argv, { ...options, env: { ...options?.env, ...isolated } }) };
  const check = () => {
    const project = proofProjectAt(root, cwd, { ...process.env, ...isolated }, sandbox);
    if (project.key !== originKey || realpathSync(cwd) !== cwd || common !== join(cwd, ".git")
      || author.home !== home || (sdk ? verifiedSdkTurns(author, decision) !== sdk
        : !home.startsWith(root + "/") || realpathSync.native(home) !== home))
      throw new ProofRefusal(changed.reason);
    return project;
  };
  const runner: Runner = { run(argv, options) {
    if (argv[1] === "push" && (options?.cwd !== cwd || argv.at(-2) !== check().origin))
      throw new ProofRefusal(changed.reason);
    return sandbox.run(argv, options);
  } };
  check();
  const transcript = () => readTurns(home, cwd, author.own.id, AbortSignal.timeout(5000));
  const original = await transcript();
  if (!original) throw new ProofRefusal(changed.reason);
  let plans: PlanSource | undefined;
  const result = await inviteManagedReview(spec, decision, async () => ({ ...author, runner, async read() {
    const observed = await author.read();
    if (observed.ok) plans = observed.value.plans;
    return observed;
  } }), readTurns);
  if (!result.ok) throw new ProofRefusal(result.reason);
  const { entry, status, input, ...approved } = result.value;
  const invitation: ManagedReviewAuthority = { async read() {
    const current = await decision.read();
    return current.ok && isDeepStrictEqual(current.value, approved) && markedProject(root) ? current : changed;
  } };

  // Native createdAt has second precision. Do not release the brief in
  // the same second as approval, when an older session is indistinguishable.
  const after = Math.floor(Date.now() / 1000);
  await Bun.sleep(Math.max(0, (after + 1) * 1000 - Date.now()));
  const beforeRelease = await author.reviewSessions();
  if (!beforeRelease.ok || !soleReviewAuthor(beforeRelease.value, author)
    || !(await invitation.read()).ok || !isDeepStrictEqual(original, await transcript()))
    throw new ProofRefusal(changed.reason);
  let reserved = false;
  async function select(ack: Acknowledgement) {
    if (reserved) throw new ProofRefusal(changed.reason);
    reserved = true;
    check();
    const { reads, confirmed, pickup, close } = await observePickup(invitation, after, ack, daemon);
    const bound = { runner, invitation, confirmed, reads };
    try {
      check();
      if (!plans || !assignmentBase(approved.scope.publication, pickup, plans, runner)
        || !isDeepStrictEqual(original, await transcript()) || !await ManagedReviewBinding.read(spec, bound))
        throw new ProofRefusal(changed.reason);
    } catch (error) { close(); throw error; }

    const recipient: ManagedReviewResultAuthority["recipient"] = async () => {
      check();
      const snapshot = await author.reviewSessions();
      if (!snapshot.ok || !plans || !isDeepStrictEqual(original, await transcript())) return changed;
      const current = { author: author.own, holder: author.holder, generation: author.generation,
        cwd: author.caller.cwd, common: author.caller.common, originKey: author.pin.originKey };
      return { ok: true, value: { current, snapshot: snapshot.value, plans } };
    };
    let started = false;
    async function review(controller: ReviewController) {
      if (started) throw new ProofRefusal(changed.reason);
      started = true;
      const pending = await pendingReview(spec, { ...bound, recipient }, controller);
      const fresh: ManagedReviewResultAuthority["recipient"] = async () => {
        check();
        const board = await author.read();
        if (!board.ok || board.value.documents.some(row => row.claim.spec === spec)
          || board.value.remoteDocuments?.some(row => row.document.claim.spec === spec)) return changed;
        const live = await recipient();
        return live.ok ? { ok: true, value: { ...live.value, plans: board.value.plans } } : changed;
      };
      const disposableOrigin = sdk ? undefined : () => check().origin;
      return { ...pending, ...localFindings({ ...bound, recipient: fresh }, pending.receipt, disposableOrigin) };
    }
    // Keep mutable fixture ports separate from the retained trial readers.
    return { bound: { runner: { ...runner }, invitation: { ...invitation }, confirmed,
      reads: { ...reads, source: structuredClone(reads.source) } }, review, close };
  }
  return { entry, status, input, invitation: structuredClone(approved), select };
}

export type ReviewTrial = Awaited<ReturnType<typeof inviteReviewTrial>>;
