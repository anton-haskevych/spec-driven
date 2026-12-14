import { priorScoped, reserveScoped } from "./scoped-publication";
import { isDeepStrictEqual } from "node:util";
import { previewClaim, type Reservation } from "../../claims/managed";
import type { RuntimeBoardInputs } from "../../board/load";
import { publicationIntent } from "../../commands/handoff-intent";
import type { HandoffContext } from "../../commands/handoff-recovery";
import { claimDeps, type HandoffRequest } from "../../commands/managed-handoff";
import { committedDocuments } from "../../commands/managed-pickup";
import { confirmPublished, prepareSend, publicationState, sendPhase, type Published } from "../../commands/phase-send";
import { noteBody, noteFileText } from "../../core/handoff-note";
import { openPark } from "../../core/park";
import type { Result } from "../../core/result";
import { joinedHandoffNote } from "../../plan/joined-handoff-note";
import { recordViewOf } from "../../record/read";
import { withWorkspaceLease, type VerifyLease } from "../../workspaces/coordination";
import { verifyWriter } from "../writer-contract";
import { fileProgress } from "./file-progress";
import { readEntry } from "./managed-entry-intent";
import { previousDecision, publicationDecision, reserveDecision } from "./phase-approval";
import type { PhaseHandoff } from "./handoff-binding";
import { recoverPhaseNote } from "./phase-note";
import { hasRejection, noOtherPublication } from "./pre-send-recovery";
import { currentScope, fileCommits, joinedHistory, type FileHistory } from "./shared-handoff-scope";

type Question = { kind: "publication"; plan: "files" | "joined"; question: string };
type Outcome = Result<Question | Published>;
const hold = { ok: false, reason: "Preserve the claim and approvals. Reconcile the saved note, branch and default tips." } as const;

export function fileEvidence(s: PhaseHandoff) {
  const { cwd, git, target, entry, file, head, path } = s;
  const progress = fileProgress(git, cwd, target, file, entry.receipt);
  const note = committedDocuments(git, cwd, head, [path])?.get(path);
  const original = git.run(["--no-replace-objects", "show", target.head + ":" + path]);
  if (!progress || !note || !noteBody(note) || (target.fresh ? !original.code : original.code) || openPark(note)
    || noteFileText(noteBody(note), target.fresh ? undefined : original.stdout, target.phase) !== note) return;
  const commits = fileCommits(git, target.head, head, path, progress.history);
  if (commits) return { note, plan: { kind: "files" } as const, commits, progress: progress.history };
}

function joinedEvidence(s: PhaseHandoff, inputs: RuntimeBoardInputs, expected: Reservation, prior?: HandoffRequest) {
  const { git, target, head, deps, entry } = s;
  const record = inputs.plans.record;
  if (record.kind !== "read" || !record.live || record.view.tip.kind !== "at") return;
  const view = record.view;
  const note = joinedHandoffNote(view, target.spec, target.phase)?.note;
  if (!note || !recoverPhaseNote({ ...s, own: deps.own, holder: deps.holder, expected }, view, note)) return;
  const plan = { kind: "joined", recordHead: record.view.tip.sha } as const;
  if (prior?.approvedHeads) {
    const prefix = prior.approvedHeads.branch;
    const commits = fileCommits(git, prefix, head);
    if (commits) return { note, plan, commits, published: prefix };
    return;
  }
  const work = joinedHistory(git, target, head, view, deps, entry.receipt.registration);
  if (work) return { note, plan, ...work };
}

function describeSend(s: PhaseHandoff, inputs: RuntimeBoardInputs, expected: Reservation, prior?: HandoffRequest) {
  const { head, target: { spec, phase, defaultBranch, docs } } = s;
  const tip = recordViewOf(inputs.plans.record)?.tip;
  const board = tip?.kind === "at" ? tip.sha : null;
  const main = prior?.approvedHeads?.main ?? inputs.base.sha;
  const evidence = s.plan.kind === "files" ? fileEvidence(s) : joinedEvidence(s, inputs, expected, prior);
  if (!evidence || inputs.plans.pending || inputs.base.branch !== defaultBranch) return;
  const alreadySent = s.scoped && evidence.plan.kind === "joined"
    && (head === s.target.head || ("published" in evidence && evidence.published === head));
  if (!evidence.commits.length && !alreadySent) return;
  const { note, plan, ...work } = evidence;
  if (s.scoped && noteBody(note) !== s.requestedNote) return;
  const history: FileHistory = { ...work, main, board };
  const approvedHeads = { branch: history.published ?? s.target.head, main, board };
  const request = { spec, phase, head, defaultBranch, docs, plan, note, expected, approvedHeads };
  if (prior && !isDeepStrictEqual(prior, request)) return;
  return { history, request };
}

type Proposal = { ctx: HandoffContext; history: FileHistory; inputs: RuntimeBoardInputs };
function eligible(s: PhaseHandoff, { ctx, history, inputs }: Proposal) {
  const { git, cwd, target, entry, deps } = s;
  return currentScope(git, cwd, target, entry.proof, ctx.request, inputs, deps, history, entry.receipt)
    && !!publicationState(ctx) && s.unchanged();
}

async function decide(s: PhaseHandoff, proposal: Proposal, reply: boolean, retry?: { digest: string; current(): Promise<boolean> }): Promise<Outcome> {
  const { ctx, history } = proposal;
  const { request } = ctx;
  if (!eligible(s, proposal)) return { ...hold, reason: "Preserve the claim. Verify the original branch, registration and publication scope." };
  if (!await s.current() || (retry && !await retry.current())) return hold;
  const decision = s.scoped ? undefined : publicationDecision(s, request, history, retry?.digest);
  if (decision && !reply) return { ok: true, value: { kind: "publication", plan: request.plan.kind, question: decision.question } };
  if (decision && !decision.approved()) return hold;
  const destination = prepareSend(ctx);
  if (!destination || (decision && !decision.approved()) || !await s.current() || (retry && !await retry.current())) return hold;
  const attempt = decision ? reserveDecision(s, request, destination, decision, retry)
    : reserveScoped(s, request, destination, retry);
  return sendPhase(ctx, s.generation, destination, attempt);
}

async function recover(s: PhaseHandoff, proposal: Proposal, reply: boolean,
  intent: NonNullable<ReturnType<typeof publicationIntent>>): Promise<Outcome> {
  const { ctx, history } = proposal;
  const first = s.scoped ? priorScoped(s, intent) : await previousDecision(s, intent, publicationDecision(s, ctx.request, history));
  if (!first || !await first.current() || !await s.current()) return hold;
  const digest = first.rejection();
  if (!digest) {
    if (hasRejection(s.common, s.file) || readEntry(s.marker + ".retry") !== undefined) return hold;
    return confirmPublished(ctx, first.destination, async () => await first.current() && await s.current());
  }
  const current = async () => await first.current() && first.rejection() === digest;
  if (readEntry(s.marker + ".retry") === undefined) {
    const work = s.plan.kind === "joined" ? joinedEvidence(s, proposal.inputs, ctx.request.expected) : undefined;
    if (s.plan.kind === "joined" && (!work || (work.published ?? s.target.head) !== ctx.request.approvedHeads?.branch)) return hold;
    return decide(s, { ...proposal, history: { ...history, published: work?.published } }, reply, { digest, current });
  }
  const retry = s.scoped ? priorScoped(s, intent, digest) : await previousDecision(s, intent, publicationDecision(s, ctx.request, history, digest), true);
  if (!retry) return hold;
  return confirmPublished(ctx, retry.destination, async () => await retry.current() && await current() && await s.current());
}

async function operate(s: PhaseHandoff, reply: boolean, verifyLease: VerifyLease): Promise<Outcome> {
  const { cwd, deps, target: { spec, phase }, git, generation, before, marker } = s;
  const writer = () => s.unchanged() ? verifyWriter({ ...deps, projectDir: cwd, verifyLease }, generation) : hold;
  if (!writer().ok || readEntry(marker) !== before) return hold;
  const fresh = await deps.read();
  if (!fresh.ok) return { ...hold, reason: "Preserve the claim. Recheck the current writer and checkout before publication." };
  const owner = await previewClaim(cwd, { action: "release", spec, phase }, { ...deps, verifyLease: writer, read: async () => fresh });
  if (!owner.ok || !s.entry.proof.matchesClaim(owner.value)) return hold;
  const intent = before === undefined ? undefined : publicationIntent(cwd, { spec, phase, generation }, deps);
  if ((before !== undefined) !== !!intent || !noOtherPublication(s.common, intent?.file)) return hold;
  const evidence = describeSend(s, fresh.value, owner.value, intent?.request);
  if (!evidence || !writer().ok) return { ...hold, reason: "Preserve the claim. Reconcile the committed work and the original note receipt." };
  const { request, history } = evidence;
  const claims = claimDeps({
    ...deps, verifyWriter: writer,
    async read() {
      const latest = await deps.read();
      return latest.ok && describeSend(s, latest.value, owner.value, request) ? latest : hold;
    },
  }, verifyLease, request);
  const proposal = { ctx: { dir: cwd, git, claims, request }, history, inputs: fresh.value };
  return intent ? recover(s, proposal, reply, intent) : decide(s, proposal, reply);
}

export async function publishPhase(s: PhaseHandoff, reply: boolean) {
  const result = await withWorkspaceLease<Question | Published>(s.cwd, s.deps.runner, lease => operate(s, reply, lease));
  return result.ok ? result : { ...result, status: "reconcile" } as const;
}
