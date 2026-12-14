import { isDeepStrictEqual } from "node:util";
import type { Reservation } from "../../claims/managed";
import { fullCommit } from "../../core/commit";
import { gitAt } from "../../core/git";
import { noteBody } from "../../core/handoff-note";
import { parseJson } from "../../core/json";
import type { Result } from "../../core/result";
import { systemRunner, type Runner } from "../../core/run";
import { phaseDocPath } from "../../plan/kinds";
import { readWritablePlan } from "../../plan/state-source";
import { cleanHandoff } from "../../publish/managed-handoff";
import { NOTES_LAYOUT } from "../../record/layout";
import { gitRecordPort } from "../../record/ref";
import { openRecordView } from "../../record/view";
import { withWorkspaceLease } from "../../workspaces/coordination";
import { editRegistration } from "../managed-edit-checks";
import { editProof } from "./entry-success";
import { previousTurn, runInstalledCycle, runInstalledFileHandoff, type InstalledCyclePort, type InstalledCycleRequest } from "./installed-cycle";
import { entryFile, readEntry, validOperation } from "./managed-entry-intent";
import { boardWithCatalogs, recoverPairedBoard, runPairedBoard, type BoardScope, type PairedBoardDeps } from "./paired-board";
import { entryOperation } from "./shared-handoff";
import { joinedHistory, type FileHistory } from "./shared-handoff-scope";

type Handoff = Extract<InstalledCycleRequest, { action: "handoff" }>;
type Base = Omit<Handoff, "action" | "head" | "plan">;
export type JoinedCycleRequest = Base & { action: "publish" | "reconcile"; phaseVersion: string; expected: Reservation };
export interface JoinedCyclePort extends InstalledCyclePort {
  authorizeNote(scope: BoardScope & Pick<Base, "receipt" | "target"> & { entryTurn: string }): Promise<Result<true>>;
}
interface Deps {
  board?: PairedBoardDeps;
  cycle?: Parameters<typeof runInstalledCycle>[2];
  history?: FileHistory;
}

const refused = { ok: false, reason: "verify the original installed entry, joined phase, claim and registration" } as const;
const uncertain = { ok: false, reason: "reconcile the board note and held claim before continuing. Do not resend." } as const;

function handoff(base: Base, recordHead: string, history?: FileHistory): Handoff {
  const head = history?.commits.at(-1)?.sha ?? history?.published ?? base.target.head;
  return { ...base, action: "handoff", head, plan: { kind: "joined", recordHead } };
}

function verifyEntry(base: Base, scope: BoardScope, runner: Runner, history?: FileHistory) {
  const { operation, holder, common, executionPath, recovery, ...selection } = scope;
  const { own, cwd, runtime, claudeRoot, codexRoot, selectionId } = selection;
  const { target, receipt } = base;
  const { spec, phase, defaultBranch, docs } = target;
  const { expected, phaseVersion } = operation;
  const git = gitAt(cwd, runner);
  const file = entryFile(git, own, target);
  if (!file.ok || readEntry(file.value + ".handoff") !== undefined) return;
  const records = gitRecordPort(git);
  const tip = records?.fetchTip();
  if (!records || tip?.kind !== "at") return;
  const request = handoff(base, tip.sha, history);
  const { head, note } = request;
  const view = openRecordView(records, tip);
  if (!view.ok || !editRegistration(git, cwd, target, own, holder, receipt.registration, view.value)) return;
  if (history) {
    const work = joinedHistory(git, target, head, view.value, scope, receipt.registration);
    if (!work || history.board !== tip.sha || history.published !== work.published
      || !isDeepStrictEqual(work.commits, history.commits)) return;
  }
  const plan = readWritablePlan(view.value, spec);
  const previous = plan?.phases.find(row => row.id === phase)?.handoff;
  if (!plan || plan.spec.layout < NOTES_LAYOUT || !previous) return;
  if (recovery) {
    if (recovery.mode !== "reconcile" || recovery.attempt.commit !== tip.sha || recovery.head !== head
      || previous.note !== base.note || !isDeepStrictEqual(previous.actor, { ref: own, host: holder.host })) return;
  } else if (view.value.version(phaseDocPath(spec, phase)) !== phaseVersion || previous.note === base.note) return;
  if (!cleanHandoff(git, { spec, phase, defaultBranch, docs, expected, note, head, plan: request.plan }).ok) return;
  const entryTurn = previousTurn({ selection, holder, common, request }, file.value, readEntry(file.value + ".installed"));
  if (!entryTurn || (runtime === "codex" && entryTurn === selectionId)) return;
  const saved = parseJson(readEntry(file.value) ?? "");
  const op = entryOperation({ ...request, runtime, claudeRoot, codexRoot }, saved, scope);
  if (!op || !validOperation(op)) return;
  const proof = editProof(cwd, op, receipt, { own, holder, runner });
  if (!proof?.current() || !proof.matchesClaim(expected)) return;
  return { selection, holder, common, entryTurn, tip: tip.sha };
}

export async function runJoinedCycle(input: JoinedCycleRequest, port: JoinedCyclePort, deps: Deps = {}) {
  let attempted = false;
  try {
    const { action, expected, phaseVersion, ...base } = structuredClone(input);
    const { shared, cwd, expectedOwn, executionPath, revision, target, generation, receipt, note } = base;
    if ((action !== "publish" && action !== "reconcile") || shared !== true || target.docs !== "main" || target.fresh
      || receipt.registration.kind !== "registered" || !fullCommit(receipt.registration.sha)
      || !note || note !== noteBody(note) || typeof port.authorize !== "function" || typeof port.authorizeNote !== "function"
      || !isDeepStrictEqual(base, { shared, cwd, expectedOwn, executionPath, revision, target, generation, receipt, note })) return refused;
    const operation = { action: "note", spec: target.spec, phase: target.phase, expected, phaseVersion, generation, note } as const;
    const selection = { cwd, expectedOwn, executionPath, revision, read: port.read.bind(port) };
    const runner = deps.board?.runner ?? systemRunner;
    const history = structuredClone(deps.history);
    if (history && (!history.board || !fullCommit(history.board) || !fullCommit(history.main))) return refused;
    const expectedTip = history?.board ? { board: history.board, head: history.commits.at(-1)?.sha ?? history.published ?? target.head,
      published: history.published } : undefined;
    let approved: ReturnType<typeof verifyEntry>;
    const authorize = async (scope: BoardScope): Promise<Result<true>> => {
      const check = () => withWorkspaceLease(cwd, runner, async verify => {
        const bound = verifyEntry(base, scope, runner, history);
        return bound && verify().ok ? { ok: true, value: bound } : refused;
      });
      const first = await check();
      if (!first.ok) return refused;
      const proposal = { ...scope, receipt, target, entryTurn: first.value.entryTurn };
      const disclosed = structuredClone(proposal);
      const grant = await port.authorizeNote(disclosed);
      if (!grant.ok || grant.value !== true || !isDeepStrictEqual(disclosed, proposal)) return refused;
      const current = await check();
      if (!current.ok || !isDeepStrictEqual(first.value, current.value)) return refused;
      approved = current.value;
      attempted = true;
      return { ok: true, value: true };
    };
    const board = deps.board ?? (port.catalogs && boardWithCatalogs(port.catalogs));
    const sent = action === "publish" ? await runPairedBoard(selection, operation, authorize, board, expectedTip)
      : await recoverPairedBoard(selection, operation, "reconcile", authorize, board, expectedTip);
    if (!approved || !sent.ok || !isDeepStrictEqual(sent.attemptedBy, { ref: expectedOwn, host: approved.holder.host }))
      return attempted ? uncertain : refused;
    const recordHead = action === "publish" && sent.value.kind === "landed" ? sent.value.sha
      : action === "reconcile" && sent.value.kind === "unchanged" ? approved.tip : undefined;
    if (!recordHead || !fullCommit(recordHead)) return uncertain;
    const pin = approved;
    const authority: InstalledCyclePort = {
      read: selection.read, catalogs: port.catalogs,
      authorize(scope, signal) {
        if (scope.common !== pin.common || scope.priorTurn !== pin.entryTurn || !isDeepStrictEqual(scope.holder, pin.holder)
          || !isDeepStrictEqual(scope.selection, pin.selection)) return Promise.resolve(refused);
        return port.authorize(scope, signal);
      },
    };
    const next = handoff(base, recordHead, history);
    const result = history ? await runInstalledFileHandoff(next, authority, { ...history, board: recordHead })
      : await runInstalledCycle(next, authority, deps.cycle);
    return { ...result, recordHead };
  } catch { return attempted ? uncertain : refused; }
}
