import { isDeepStrictEqual } from "node:util";
import { previewClaim } from "../../claims/managed";
import { fullCommit } from "../../core/commit";
import { isRecord } from "../../core/frontmatter";
import { noteBody } from "../../core/handoff-note";
import type { Result } from "../../core/result";
import { systemRunner } from "../../core/run";
import { phaseDocPath } from "../../plan/kinds";
import { readWritablePlan } from "../../plan/state-source";
import { cleanHandoff } from "../../publish/managed-handoff";
import { pendingSpecDocs } from "../../publish/snapshot";
import { questionsOn } from "../../questions/on-phase";
import { NOTES_LAYOUT } from "../../record/layout";
import { listOutbox, outboxDir } from "../../record/outbox";
import { gitRecordPort } from "../../record/ref";
import { openRecordView } from "../../record/view";
import { withWorkspaceLease } from "../../workspaces/coordination";
import { editCheckout, editRefs, editRegistration } from "../managed-edit-checks";
import { verifyWriter } from "../writer-contract";
import { inspectCandidate } from "./candidate";
import { originalProof } from "./entry-recovery";
import { codexTurn, previousTurn } from "./installed-cycle";
import type { RestartCatalogs } from "./installed-restart";
import { runJoinedCycle, type JoinedCyclePort } from "./joined-cycle";
import { readEntry } from "./managed-entry-intent";
import { nativeEntry } from "./native-execute-entry";
import { bindNativeStep } from "./native-pickup";
import { pendingProgress } from "./paired-board-recovery";
import { fileCommits } from "./shared-handoff-scope";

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
  const plan = readWritablePlan(view.value, target.spec);
  const phase = plan?.phases.find(row => row.id === target.phase);
  if (!plan || plan.spec.layout < NOTES_LAYOUT || !phase?.handoff || phase.parks?.length || questionsOn(plan, target.phase).length) return;
  return { phase, handoff: phase.handoff, view: view.value };
}

function pendingVersion(common: string) {
  const entries = listOutbox(outboxDir(common));
  if (!entries.length) return;
  const [entry] = entries;
  if (entries.length !== 1 || !entry || !isRecord(entry.args) || !isRecord(entry.args.operation)) return false;
  const version = entry.args.operation.phaseVersion;
  return typeof version === "string" && fullCommit(version) ? version : false;
}

async function proposal(bound: Bound, note: string) {
  const { base, native, selection, file, git, captured, holder, common, installations, unchanged } = bound;
  const { cwd, target: live, generation, executionPath } = base;
  const { spec, phase, head, branch, docs, defaultBranch } = live;
  const { own, claudeRoot, codexRoot } = selection;
  const heldEntry = nativeEntry(bound);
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
  if (!cleanHandoff(git, { head, plan, note, spec, phase, docs, defaultBranch, expected }).ok
    || !editRefs(git, inputs, target, target.head) || !editCheckout(git, cwd, target, head, inputs, holder)) return;
  const main = inputs.base.sha;
  const pending = pendingSpecDocs(git, main);
  if (!pending.ok || pending.value.deleted.length || pending.value.publish.length) return;
  const commits = fileCommits(git, target.head, head);
  const version = pendingVersion(common);
  const latest = boardAt(bound, board, receipt.registration);
  if (!commits || !latest || version === false) return;
  const phaseVersion = version ?? latest.view.version(phaseDocPath(spec, phase));
  if (!phaseVersion || !fullCommit(phaseVersion)) return;
  const operation = { action: "note", spec, phase, expected, phaseVersion, generation, note } as const;
  const scope = { ...selection, executionPath, common, holder, operation };
  const recovery = version ? pendingProgress(scope, "reconcile")?.scope : undefined;
  const actor = { ref: own, host: holder.host };
  if (version) {
    if (!recovery || recovery.attempt.commit !== board || recovery.head !== head
      || latest.handoff.note !== note || !isDeepStrictEqual(latest.handoff.actor, actor)) return;
  } else if (latest.handoff.note === note || inputs.plans.pending) return;
  const approved = { ...scope, ...(recovery && { recovery }), target, receipt, entryTurn };
  const history = { main, board, commits };
  const action = recovery ? "reconcile" as const : "publish" as const;
  const input = { ...base, action, target, note, expected, phaseVersion, receipt };
  const digest = JSON.stringify([captured.binding, claudeRoot, codexRoot, holder, common, input, history, entryTurn, recovery]);
  const answer = recovery ? "Yes, reconcile and hand off" : "Yes, publish and hand off";
  const question = [
    "Hand off " + spec + " phase " + phase + " from " + JSON.stringify(cwd) + "?",
    (recovery ? "Verify the existing joined note without resending it at " : "Publish this joined note on the board at ") + board,
    JSON.stringify(note),
    (commits.length ? "Advance " : "Verify ") + "origin/" + branch + " from " + target.head,
    ...commits.map(commit => commit.sha + " " + JSON.stringify(commit.files)),
    "Reply “" + answer + "” to approve these steps, release the claim and end this registration.",
    "Handoff check " + Bun.CryptoHasher.hash("sha256", digest, "hex"),
  ].join("\n");
  const port: JoinedCyclePort = {
    read: bound.input.read, catalogs: bound.catalogs,
    async authorizeNote(scope) {
      if (!isDeepStrictEqual(scope, approved) || !await current()) return stale;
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
      if (!landed || !parent.ok || parent.value !== (recovery?.base ?? board) || (recovery && tip !== board)
        || landed.handoff.note !== note || !isDeepStrictEqual(landed.handoff.actor, actor)) return stale;
      return { ok: true, value: { scope, turn: captured.selectionId, completed: entryTurn, restarted: true, approved: true } };
    },
  };
  return { input, question, answer, port, history };
}

async function joined(spec: string, phase: string, note: string, stage: "question" | "reply", catalogs?: RestartCatalogs) {
  const bound = await bindNativeStep(spec, phase, stage, "handoff", catalogs);
  if (!bound.ok) return stale;
  const ready = await proposal(bound.value, note);
  if (!ready) return stale;
  if (stage === "question") return { ok: true, value: ready.question } as const;
  const { captured } = bound.value;
  if (!captured.matchesQuestion(ready.question) || !captured.matchesAnswer(ready.answer)) return stale;
  return runJoinedCycle(ready.input, ready.port, { history: ready.history });
}

export function prepareNativeJoinedHandoff(spec: string, phase: string, note: string, catalogs?: RestartCatalogs) {
  return joined(spec, phase, note, "question", catalogs).catch(() => stale);
}

export function confirmNativeJoinedHandoff(spec: string, phase: string, note: string, catalogs?: RestartCatalogs) {
  return joined(spec, phase, note, "reply", catalogs).catch(() => uncertain);
}
