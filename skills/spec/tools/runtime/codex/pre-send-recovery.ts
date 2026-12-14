import { lstatSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { createExclusive } from "../../claims/atomic-file";
import { claimRef } from "../../claims/remote-payload";
import { publicationIntent } from "../../commands/handoff-intent";
import type { HandoffRequest } from "../../commands/managed-handoff";
import { fullCommit } from "../../core/commit";
import { isRecord } from "../../core/frontmatter";
import { stateDirIn, type Git } from "../../core/git";
import { parseJson } from "../../core/json";
import { NETWORK } from "../../core/remote-push";
import { systemRunner } from "../../core/run";
import { RECORD_REF } from "../../record/layout";
import type { EntryReceipt } from "./entry-success";
import { readEntry, validOperation } from "./managed-entry-intent";
import { pickupSource } from "./native-execute-entry";
import type { bindNativeStep } from "./native-pickup";
import { entryOperation } from "./shared-handoff";
import type { FileHistory } from "./shared-handoff-scope";

type Bound = Extract<Awaited<ReturnType<typeof bindNativeStep>>, { ok: true }>["value"];
export type PriorApprovalReader = Bound["captured"]["priorApproval"];
type Approval = NonNullable<Awaited<ReturnType<PriorApprovalReader>>>;
const hash = (value: unknown) => Bun.CryptoHasher.hash("sha256", JSON.stringify(value), "hex");

export function preSendEntry({ base, native, origin, file, common }: Bound, kind: "files" | "joined" = "files") {
  if (kind === "joined" ? base.target.docs !== "main" || !hasRejection(common, file)
    : base.target.docs !== "main" && !(base.target.docs === "branch" && hasRejection(common, file))) return;
  const saved = parseJson(readEntry(file) ?? "");
  if (!isRecord(saved) || !isRecord(saved.target) || typeof saved.target.head !== "string"
    || !fullCommit(saved.target.head) || saved.target.head === base.target.head) return;
  const source = pickupSource(saved);
  if (!source || source.originKey !== origin || source.plan.kind !== kind) return;
  const target = { ...base.target, head: saved.target.head, ...(saved.target.fresh === true && { fresh: true as const }) };
  const op = entryOperation({ ...base, target, runtime: "codex", plan: source.plan }, saved, native);
  if (op && validOperation(op) && op.action === (saved.mode === "resume" ? "confirm" : "execute"))
    return { target, plan: source.plan, op };
}

export function markerAt(file: string, limit = 4096n) {
  const info = lstatSync(file, { bigint: true, throwIfNoEntry: false });
  if (!info?.isFile() || info.nlink !== 1n || info.size > limit) return;
  return [info.dev, info.ino, info.ctimeNs, info.size].map(String);
}

export function noOtherPublication(common: string, except?: string, release?: string) {
  const folder = stateDirIn(common, "handoff-intents");
  const stat = lstatSync(folder, { throwIfNoEntry: false });
  return (!stat || (stat.isDirectory() && readdirSync(folder).every(name => join(folder, name) === except)))
    && !readdirSync(stateDirIn(common)).some(name => name.startsWith("release-") && stateDirIn(common, name) !== release);
}

type Intent = NonNullable<ReturnType<typeof publicationIntent>>;
type Pin = Pick<Approval, "binding" | "turnId" | "replyId" | "questionHash">;
export const rejectionFile = (common: string, marker: string) => join(common, "spec-driven-handoff-rejected-" + hash(marker));

export function hasRejection(common: string, file: string) {
  return readEntry(rejectionFile(common, file + ".handoff")) !== undefined;
}

export function rejectionDigest(marker: string, intent: Intent, pin: Pin | ClaudeAttempt | { attempt: string; binding: string; selected: string }) {
  const attempt = markerAt(marker);
  const record = markerAt(intent.file, BigInt(Buffer.byteLength(intent.text)));
  const parts = "attempt" in pin ? ["handoff", pin.attempt, pin.binding, pin.selected]
    : "turn" in pin ? ["claude", pin.turn, pin.digest] : [pin.binding, pin.turnId, pin.replyId, pin.questionHash];
  if (attempt && record) return hash(["atomic rejection v1", marker, attempt, readEntry(marker), intent.file, record, intent.text,
    ...parts]);
}

export function rememberRejection(common: string, file: string, pin: Pin | ClaudeAttempt | { attempt: string; binding: string; selected: string }) {
  return (intent: Intent) => {
    const marker = file + ".handoff";
    const digest = rejectionDigest(marker, intent, pin);
    if (digest) createExclusive(rejectionFile(common, marker), digest, crypto.randomUUID());
  };
}

export function recordRejection({ common, file, captured }: Pick<Bound, "common" | "file" | "captured">, question: string) {
  return rememberRejection(common, file, { binding: captured.binding, turnId: captured.originalTurn,
    replyId: captured.selectionId, questionHash: hash(question) });
}

export function recordClaudeRejection(common: string, file: string, attempt: ClaudeAttempt) {
  return rememberRejection(common, file, attempt);
}

export interface RetryPermit { readonly digest: string }
type Check = (file: string, text: string, request: HandoffRequest) => Promise<boolean>;
const approvals = new WeakMap<RetryPermit, Check>();

export function consumeRetry(permit: RetryPermit, file: string, text: string, request: HandoffRequest) {
  const check = approvals.get(permit);
  approvals.delete(permit);
  return check?.(file, text, request);
}

export interface ClaudeAttempt { turn: string; digest: string }

function unchangedRefs(git: Git, spec: string, phase: string, branch: string, defaultBranch: string, head: string,
  remote: string, history: FileHistory, originalHead: string) {
  if (!fullCommit(remote) || !fullCommit(history.main) || !fullCommit(originalHead) || originalHead === head) return false;
  const feature = "refs/heads/" + branch;
  const claim = claimRef(spec, phase);
  const listed = git.run(["ls-remote", "--symref", "origin", "HEAD", feature, RECORD_REF, claim], NETWORK);
  const expected = ["ref: refs/heads/" + defaultBranch + "\tHEAD", history.main + "\tHEAD",
    originalHead + "\t" + feature, remote + "\t" + claim];
  if (history.board) expected.push(history.board + "\t" + RECORD_REF);
  return !listed.code && !listed.stderr && isDeepStrictEqual(listed.stdout.trimEnd().split("\n").sort(), expected.sort());
}

export function claudeFileRetry(git: Git, common: string, marker: string, expected: string, operation: HandoffRequest,
  history: FileHistory, original: string, refused?: { generation: string; attempt: ClaudeAttempt }) {
  const { spec, phase, head, defaultBranch, expected: { remote, local } } = operation;
  const branch = local?.claim.branch;
  const identity = markerAt(marker);
  if (!identity || !branch || !remote || local.claim.ref.source.runtime !== "claude") return;
  if (operation.plan.kind === "joined") {
    if (!refused || operation.docs !== "main" || operation.plan.recordHead !== history.board) return;
  } else if (refused && (operation.docs !== "branch" || history.board !== null)) return;
  const approved = { ...operation, approvedHeads: { branch: original, main: history.main, board: history.board } };
  const intent = refused && publicationIntent(local.claim.workspace, { spec, phase, generation: refused.generation },
    { own: local.claim.ref, holder: remote.holder, runner: systemRunner });
  if (refused && (!intent || !isDeepStrictEqual(intent.request, approved))) return;
  const rejection = rejectionFile(common, marker);
  const digest = refused && intent && rejectionDigest(marker, intent, refused.attempt);
  const spent = join(common, "spec-driven-handoff-retry-" + hash([marker, expected]));
  const intact = () => isDeepStrictEqual(markerAt(marker), identity) && readEntry(marker) === expected
    && !lstatSync(spent, { throwIfNoEntry: false }) && noOtherPublication(common, intent?.file)
    && (refused ? (digest && intent && readEntry(intent.file) === intent.text && markerAt(rejection, 64n)
      && readEntry(rejection) === digest && rejectionDigest(marker, intent, refused.attempt) === digest)
      : readEntry(rejection) === undefined)
    && unchangedRefs(git, spec, phase, branch, defaultBranch, head, remote.sha, history, original);
  if (!intact()) return;
  return {
    fingerprint: hash(refused ? [identity, expected, digest] : [identity, expected]),
    permit(turn: string, current: () => Promise<boolean>) {
      const permit: RetryPermit = { digest: hash([identity, expected, turn]) };
      approvals.set(permit, async (path, text, request) => marker === path && expected === text && isDeepStrictEqual(approved, request)
        && await current() && !!intact() && createExclusive(spent, permit.digest, crypto.randomUUID()));
      return permit;
    },
  };
}

export async function preSendProof(bound: Bound, entryTurn: string, receipt: EntryReceipt, answer: string,
  joined?: { plan: { kind: "joined"; recordHead: string }; retryAnswer: string }) {
  const { captured, base, common, file, git, selection } = bound;
  const { spec, phase, defaultBranch, branch, head } = base.target;
  const marker = file + ".handoff";
  const text = JSON.stringify({ schema: 1, binding: receipt.binding, nonce: receipt.nonce, head, plan: joined?.plan ?? { kind: "files" } });
  const identity = markerAt(marker);
  const spent = join(common, "spec-driven-handoff-retry-" + hash([marker, text]));
  const rejection = rejectionFile(common, marker);
  const digest = readEntry(rejection);
  const rejected = digest !== undefined;
  const branchOnly = base.target.docs === "branch";
  if (joined && (!rejected || !captured.peerBinding || branchOnly || receipt.registration.kind !== "registered")) return;
  if (branchOnly && (!rejected || !captured.peerBinding || receipt.registration.kind !== "skipped"
    || receipt.registration.reason !== "branch")) return;
  if (rejected && (!markerAt(rejection, 64n) || !/^[0-9a-f]{64}$/.test(digest))) return;
  const prior = await captured.priorApproval(entryTurn, answer, rejected ? true : undefined);
  if (!prior) return;
  const intent = rejected ? publicationIntent(base.cwd, { spec, phase, generation: base.generation },
    { own: selection.own, holder: bound.holder, runner: systemRunner }) : undefined;
  const intact = () => identity && isDeepStrictEqual(markerAt(marker), identity) && readEntry(marker) === text
    && !lstatSync(spent, { throwIfNoEntry: false }) && noOtherPublication(common, intent?.file)
    && readEntry(rejection) === digest && (!rejected || (intent && readEntry(intent.file) === intent.text
      && rejectionDigest(marker, intent, prior) === digest));
  if (!intact()) return;
  const canonical = prior.executionPath === join(selection.codexRoot, "skills/spec/SKILL.md");
  if (!canonical && prior.executionPath !== join(selection.codexRoot, "skills/spec-handoff/SKILL.md")) return;
  if (prior.requestHash !== hash((canonical ? "handoff " : "") + spec + " " + phase)) return;
  const current = async () => !!intact() && isDeepStrictEqual(prior, await captured.priorApproval(entryTurn, answer, rejected ? true : undefined))
    && (await captured.refresh()).ok && !!intact();
  const fingerprint = hash(rejected ? [prior, identity, text, digest] : [prior, identity, text]);
  const original = (operation: HandoffRequest, history: FileHistory, originalHead: string) => {
    const { expected: { remote } } = operation;
    return !!remote && unchangedRefs(git, spec, phase, branch, defaultBranch, head, remote.sha, history, originalHead);
  };
  const proposal = (operation: HandoffRequest, history: FileHistory, originalHead: string, previous: (pin: Approval) => string,
    question: string) => {
    if (hash(previous(prior)) !== prior.questionHash || !original(operation, history, originalHead)) return;
    const expected = { ...operation, approvedHeads: { branch: originalHead, main: history.main, board: history.board } };
    if (intent && !isDeepStrictEqual(intent.request, expected)) return;
    if (joined && (!intent || !isDeepStrictEqual(operation.plan, joined.plan) || history.board !== joined.plan.recordHead)) return;
    if (branchOnly && (history.board !== null || !intent)) return;
    const check = hash([fingerprint, captured.binding, question]);
    const reason = branchOnly || joined
      ? "Origin rejected the previous push. Retry only the feature branch. Origin/" + defaultBranch + " remains at " + history.main + "."
      : rejected ? "Origin rejected both updates in the previous atomic push. Both refs still have their original tips."
      : "The previous handoff stopped before a publication intent was recorded. Both origin refs still have their original tips.";
    const prompt = [
      reason, question,
      "This is a new approval for one publication attempt. Retry check " + check,
    ].join("\n\n");
    const permit: RetryPermit = { digest: check };
    if (captured.matchesQuestion(prompt) && captured.matchesAnswer(joined?.retryAnswer ?? answer)) {
      approvals.set(permit, async (path, content, request) => path === marker && content === text
        && isDeepStrictEqual(expected, request) && await current() && original(operation, history, originalHead)
        && !!intact() && createExclusive(spent, hash([check, captured.selectionId]), crypto.randomUUID()));
    }
    return { question: prompt, permit };
  };
  return { current, proposal };
}
