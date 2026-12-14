import { isDeepStrictEqual } from "node:util";
import { previewClaim } from "../../claims/managed";
import { withNativePublication } from "../../commands/managed-handoff";
import { fullCommit } from "../../core/commit";
import { isRecord } from "../../core/frontmatter";
import { noteBody } from "../../core/handoff-note";
import type { Result } from "../../core/result";
import { systemRunner } from "../../core/run";
import { phaseDocPath } from "../../plan/kinds";
import { cleanHandoff } from "../../publish/managed-handoff";
import { pendingSpecDocs } from "../../publish/snapshot";
import { joinedHandoffNote } from "../../plan/joined-handoff-note";
import { listOutbox, outboxDir } from "../../record/outbox";
import { gitRecordPort } from "../../record/ref";
import { openRecordView } from "../../record/view";
import { withWorkspaceLease } from "../../workspaces/coordination";
import { editCheckout, editRefs, editRegistration } from "../managed-edit-checks";
import { verifyWriter } from "../writer-contract";
import { inspectCandidate } from "./candidate";
import { originalProof } from "./entry-recovery";
import { codexTurn, previousTurn, runInstalledFileHandoff } from "./installed-cycle";
import type { RestartCatalogs } from "./installed-restart";
import { runJoinedCycle, type JoinedCyclePort } from "./joined-cycle";
import { readEntry } from "./managed-entry-intent";
import { nativeEntry } from "./native-execute-entry";
import { bindNativeStep } from "./native-pickup";
import { pendingProgress } from "./paired-board-recovery";
import { recoverPhaseNote } from "./phase-note";
import { preSendEntry, preSendProof, recordRejection } from "./pre-send-recovery";
import { joinedHistory, originalJoinedPhase } from "./shared-handoff-scope";

const stale = { ok: false, reason: "Check the original pickup, joined note, registration and current claim." } as const;
const uncertain = { ok: false, reason: "Preserve work and reconcile the board note and claim before continuing." } as const;
type Bound = Extract<Awaited<ReturnType<typeof bindNativeStep>>, { ok: true }>["value"];

function boardAt(bound: Bound, expected: string, registration: NonNullable<ReturnType<typeof originalProof>>["receipt"]["registration"]) {
  const { git, base: { cwd, target }, selection: { own }, holder } = bound;
  const port = gitRecordPort(git);
  const tip = port?.fetchTip();
  if (!port || tip?.kind !== "at" || tip.sha !== expected) return;
  const view = openRecordView(port, tip);
  if (!view.ok || !editRegistration(git, cwd, target, own, holder, registration, view.value)) return;
  const handoff = joinedHandoffNote(view.value, target.spec, target.phase);
  if (handoff) return { handoff, view: view.value };
}

function pendingVersion(common: string) {
  const entries = listOutbox(outboxDir(common));
  if (!entries.length) return;
  const [entry] = entries;
  if (entries.length !== 1 || !entry || !isRecord(entry.args) || !isRecord(entry.args.operation)) return false;
  const version = entry.args.operation.phaseVersion;
  return typeof version === "string" && fullCommit(version) ? version : false;
}

const publishAnswer = "Yes, publish and hand off";
const retryAnswer = "Yes, retry the feature push";

async function proposal(bound: Bound, note: string, retry: boolean) {
  const { base, native, selection, file, git, captured, holder, common, installations, unchanged } = bound;
  const { cwd, target: live, generation, executionPath } = base;
  const { spec, phase, head, branch, docs, defaultBranch } = live;
  const { own, claudeRoot, codexRoot } = selection;
  const heldEntry = retry ? preSendEntry(bound, "joined") : nativeEntry(bound);
  if (!note || note !== noteBody(note) || docs !== "main" || !heldEntry || heldEntry.plan.kind !== "joined") return;
  const { target, op } = heldEntry;
  const deps = { ...native, runner: systemRunner, installations, inspectCandidate, now: () => new Date().toISOString() };
  const read = await native.read();
  if (!read.ok) return;
  const inputs = read.value;
  const { record } = inputs.plans;
  if (record.kind !== "read" || !record.live || record.view.tip.kind !== "at") return;
  const board = record.view.tip.sha;
  const plan = { kind: "joined", recordHead: board } as const;
  const entry = originalProof(cwd, op, deps);
  if (!entry?.current() || entry.receipt.registration.kind !== "registered") return;
  const { receipt } = entry;
  const request = { ...base, target, head, receipt, note, plan, action: "handoff" } as const;
  const entryTurn = previousTurn({ selection, holder, common, request }, file, readEntry(file + ".installed"));
  if (!entryTurn || entryTurn === captured.originalTurn || entryTurn === captured.selectionId) return;
  const current = async (signal?: AbortSignal) => unchanged() && entry.current()
    && await codexTurn(selection, entryTurn) && (await captured.refresh(signal)).ok;
  const verify = (verifyLease: () => Result<true>) => verifyWriter({
    projectDir: cwd, own, runner: systemRunner, installations, inspectCandidate, verifyLease,
  }, generation);
  const held = await withWorkspaceLease(cwd, systemRunner, async verifyLease => {
    if (!verify(verifyLease).ok || !await current()) return stale;
    return previewClaim(cwd, { action: "release", spec, phase }, { ...deps, verifyLease: () => verify(verifyLease) });
  });
  if (!held.ok || !entry.proof.matchesClaim(held.value)) return;
  const expected = held.value;
  const work = joinedHistory(git, target, head, record.view, deps, receipt.registration);
  if (!work) return;
  if (!cleanHandoff(git, { head, plan, note, spec, phase, docs, defaultBranch, expected }).ok
    || !editRefs(git, inputs, target, work.published ?? target.head) || !editCheckout(git, cwd, target, head, inputs, holder)) return;
  const main = inputs.base.sha;
  const pending = pendingSpecDocs(git, main);
  if (!pending.ok || pending.value.deleted.length || pending.value.publish.length) return;
  const { commits } = work;
  const version = pendingVersion(common);
  const latest = boardAt(bound, board, receipt.registration);
  if (!latest || version === false) return;
  const previous = retry ? originalJoinedPhase(git, cwd, target, deps, receipt.registration, board, latest.view, latest.handoff, note) : undefined;
  if (retry && (!previous || version || inputs.plans.pending || !commits.length)) return;
  const phaseVersion = previous?.phaseVersion ?? version ?? latest.view.version(phaseDocPath(spec, phase));
  if (!phaseVersion || !fullCommit(phaseVersion)) return;
  const operation = { action: "note", spec, phase, expected, phaseVersion, generation, note } as const;
  const scope = { ...selection, executionPath, common, holder, operation };
  const queued = version ? pendingProgress(scope, "reconcile") : undefined;
  const recovery = queued?.scope;
  const actor = { ref: own, host: holder.host };
  if (version) {
    if (!queued || !recoverPhaseNote({ git, common, cwd, target, own, holder, generation, entry, expected, head },
      latest.view, note, queued)) return;
  } else if (!retry && (latest.handoff.note === note || inputs.plans.pending)) return;
  const approved = { ...scope, ...(recovery && { recovery }), target, receipt, entryTurn };
  const history = { main, board, ...work };
  const action = recovery ? "reconcile" as const : "publish" as const;
  const input = { ...base, action, target, note, expected, phaseVersion, receipt };
  const render = (pin: { binding: string; executionPath: string }, again = false) => {
    const tip = !again && previous ? previous.parent : board;
    const digest = JSON.stringify([pin.binding, claudeRoot, codexRoot, holder, common, { ...input, executionPath: pin.executionPath },
      { ...history, board: tip }, entryTurn, recovery]);
    const answer = again ? retryAnswer : recovery ? "Yes, reconcile and hand off" : publishAnswer;
    return [
      "Hand off " + spec + " phase " + phase + " from " + JSON.stringify(cwd) + "?",
      (recovery || again ? "Verify the existing joined note without resending it at " : "Publish this joined note on the board at ") + tip,
      JSON.stringify(note),
      work.published && commits.length
        ? "Advance origin/" + branch + " from " + work.published + " since pickup " + target.head + ". Send only these new commits."
        : work.published ? "Verify origin/" + branch + " at " + head + " since pickup " + target.head + ". No feature commits will be sent."
        : (commits.length ? "Advance " : "Verify ") + "origin/" + branch + " from " + target.head,
      ...commits.map(commit => commit.sha + " " + JSON.stringify(commit.files)),
      "Reply “" + answer + "” to approve these steps, release the claim and end this registration.",
      "Handoff check " + Bun.CryptoHasher.hash("sha256", digest, "hex"),
    ].join("\n");
  };
  const prior = retry ? await preSendProof(bound, entryTurn, receipt, publishAnswer, { plan, retryAnswer }) : undefined;
  const renewed = prior?.proposal({ spec, phase, head, docs, defaultBranch, plan, note, expected }, history,
    work.published ?? target.head, render, render(captured, true));
  if (retry && (!renewed || !await prior?.current())) return;
  const port: JoinedCyclePort = {
    read: bound.input.read, catalogs: bound.catalogs,
    async authorizeNote(scope) {
      if (retry || !isDeepStrictEqual(scope, approved) || !await current()) return stale;
      return { ok: true, value: true };
    },
    async authorize(scope, signal) {
      if (scope.request.action !== "handoff" || scope.request.plan.kind !== "joined") return stale;
      const tip = scope.request.plan.recordHead;
      const expectedScope = { selection, holder, common, priorTurn: entryTurn, request: {
        ...request, plan: { kind: "joined", recordHead: tip },
      } };
      if (!isDeepStrictEqual(scope, expectedScope) || !await current(signal)) return stale;
      const landed = boardAt(bound, tip, receipt.registration);
      const parent = git.out(["--no-replace-objects", "show", "-s", "--format=%P", tip]);
      if (!landed || !parent.ok || parent.value !== (previous?.parent ?? recovery?.base ?? board) || ((recovery || retry) && tip !== board)
        || landed.handoff.note !== note || !isDeepStrictEqual(landed.handoff.actor, actor)) return stale;
      return { ok: true, value: { scope, turn: captured.selectionId, completed: entryTurn, restarted: true, approved: true } };
    },
  };
  return { input, request, question: renewed?.question ?? render(captured),
    answer: retry ? retryAnswer : recovery ? "Yes, reconcile and hand off" : publishAnswer, port, history, permit: renewed?.permit };
}

async function joined(spec: string, phase: string, note: string, stage: "question" | "reply", catalogs?: RestartCatalogs, retry = false) {
  const bound = await bindNativeStep(spec, phase, stage, "handoff", catalogs);
  if (!bound.ok) return stale;
  const ready = await proposal(bound.value, note, retry);
  if (!ready) return stale;
  if (stage === "question") return { ok: true, value: ready.question } as const;
  const { captured } = bound.value;
  if (!captured.matchesQuestion(ready.question) || !captured.matchesAnswer(ready.answer)) return stale;
  if (retry) return ready.permit ? runInstalledFileHandoff(ready.request, ready.port, ready.history, ready.permit) : stale;
  const send = () => runJoinedCycle(ready.input, ready.port, { history: ready.history });
  return captured.peerBinding && ready.input.action === "publish" && ready.history.commits.length
    ? withNativePublication(captured.peerBinding, send, recordRejection(bound.value, ready.question)) : send();
}

export function prepareNativeJoinedHandoff(spec: string, phase: string, note: string, catalogs?: RestartCatalogs, retry = false) {
  return joined(spec, phase, note, "question", catalogs, retry).catch(() => stale);
}

export function confirmNativeJoinedHandoff(spec: string, phase: string, note: string, catalogs?: RestartCatalogs, retry = false) {
  return joined(spec, phase, note, "reply", catalogs, retry).catch(() => uncertain);
}
