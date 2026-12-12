import { isDeepStrictEqual } from "node:util";
import type { RuntimeBoardInputs } from "../../board/load";
import { previewClaim } from "../../claims/managed";
import { fullCommit } from "../../core/commit";
import type { Git } from "../../core/git";
import { systemRunner } from "../../core/run";
import { phaseDocPath } from "../../plan/kinds";
import { readWritablePlan } from "../../plan/state-source";
import { cleanHandoff } from "../../publish/managed-handoff";
import { pendingSpecDocs } from "../../publish/snapshot";
import { questionsOn } from "../../questions/on-phase";
import { NOTES_LAYOUT } from "../../record/layout";
import { gitRecordPort } from "../../record/ref";
import { openRecordView, type RecordView } from "../../record/view";
import { defaultClaudeHome } from "../../sessions/live";
import { procStartDirs } from "../../sessions/procfs";
import { withWorkspaceLease } from "../../workspaces/coordination";
import { inspectCandidate } from "../codex/candidate";
import { cycleReaders } from "../codex/cycle-readers";
import type { originalProof } from "../codex/entry-recovery";
import type { InstalledSelection } from "../codex/installed-selection";
import type { JoinedCycleRequest } from "../codex/joined-cycle";
import { readEntry } from "../codex/managed-entry-intent";
import { installedPair } from "../codex/ownership-entry";
import { recoverPairedBoard, runPairedBoard, type BoardScope, type PairedBoardDeps } from "../codex/paired-board";
import { pendingProgress } from "../codex/paired-board-recovery";
import { runSharedHandoff } from "../codex/shared-handoff";
import { fileCommits, type FileHistory } from "../codex/shared-handoff-scope";
import { managedWriterPort } from "../codex/writer-project";
import { sessionKey } from "../identity";
import { editCheckout, editRefs, editRegistration } from "../managed-edit-checks";
import { verifyWriter } from "../writer-contract";
import type { ClaudeEntryReceipt } from "./active-capture";
import { managedClaude } from "./managed";
import type { ClaudePairedDeps } from "./paired-entry";

type Binding = Parameters<typeof cycleReaders>[0];
type Context = Pick<Binding, "selection" | "holder"> &
  Pick<JoinedCycleRequest, "target" | "receipt" | "generation" | "note" | "action"> & {
    caller: ClaudeEntryReceipt; head: string; git: Git; file: string;
    ports: Parameters<typeof cycleReaders>[1]; read: InstalledSelection["read"];
    entry: NonNullable<ReturnType<typeof originalProof>>;
  };
export interface JoinedApproval {
  action: JoinedCycleRequest["action"];
  path: string;
  board: BoardScope;
  history: FileHistory & { board: string };
  destination: { originKey: string; branch: string; docs: string; release: true; endRegistration: true };
}

const stale = { ok: false, reason: "Verify the joined phase, approval, checkout and registered Claude claim." } as const;
const uncertain = { ok: false, reason: "Keep the claim and reconcile the joined note and publication before continuing. Do not resend." } as const;

function registeredHandoff(ctx: Context, view: RecordView) {
  const { git, target, holder, receipt, selection: { cwd, own } } = ctx;
  if (!editRegistration(git, cwd, target, own, holder, receipt.registration, view)) return;
  const plan = readWritablePlan(view, target.spec);
  const phase = plan?.phases.find(row => row.id === target.phase);
  if (!plan || plan.spec.layout < NOTES_LAYOUT || !phase?.handoff || phase.parks?.length || questionsOn(plan, target.phase).length) return;
  return phase.handoff;
}

function parent(git: Git, tip: string) {
  const result = git.out(["--no-replace-objects", "show", "-s", "--format=%P", tip]);
  return result.ok && fullCommit(result.value) ? result.value : undefined;
}

function matchesCheckout(ctx: Context, inputs: RuntimeBoardInputs, approval: JoinedApproval) {
  const { git, head, note, target, selection: { cwd }, holder, file } = ctx;
  const { history, board: { operation: { expected } } } = approval;
  const { spec, phase, docs, defaultBranch } = target;
  const { record } = inputs.plans;
  const pending = pendingSpecDocs(git, history.main);
  const plan = { kind: "joined", recordHead: history.board } as const;
  return record.kind === "read" && record.live && record.view.tip.kind === "at" && record.view.tip.sha === history.board
    && inputs.base.sha === history.main && readEntry(file + ".handoff") === undefined && ctx.entry.current()
    && pending.ok && !pending.value.deleted.length && !pending.value.publish.length
    && cleanHandoff(git, { spec, phase, docs, defaultBranch, head, plan, note, expected }).ok
    && editRefs(git, inputs, target, target.head) && editCheckout(git, cwd, target, head, inputs, holder);
}

export function claudeBoardDependencies(ctx: Pick<Context, "caller" | "selection" | "ports">,
  readers: PairedBoardDeps["readers"], matches: (inputs: RuntimeBoardInputs) => boolean, deps?: ClaudePairedDeps): PairedBoardDeps {
  const { caller: { pid, procStart }, selection: { own }, ports } = ctx;
  const runner = systemRunner;
  const managed = deps?.managed ?? { runner, env: process.env, claudeHome: defaultClaudeHome({}), startDirs: procStartDirs() };
  return {
    runner, env: managed.env,
    readClaudeInitiator() {
      const live = managedClaude(managed, true);
      return live.ok && isDeepStrictEqual(live.value.processes.get(sessionKey(own)), { pid, procStart }) ? live : stale;
    },
    catalogs: deps && (() => ({
      ...managedWriterPort(ports.readHost, { runner, sessions: ports.native }),
      claude: deps.capture.marketplace, codex: deps.codex,
    })),
    async readers(dir, runtime) {
      const active = await readers(dir, runtime);
      if (!active.ok) return active;
      return { ok: true, value: { ...active.value, async read() {
        const fresh = await active.value.read();
        return fresh.ok && matches(fresh.value) ? fresh : stale;
      } } };
    },
  };
}

export async function observeClaudeClaim(ctx: Pick<Context, "selection" | "holder" | "target" | "entry" | "generation">,
  readers: PairedBoardDeps["readers"]) {
  const { selection, holder, target: { spec, phase }, generation, entry } = ctx;
  const { cwd, own } = selection;
  const pair = installedPair(selection);
  if (!pair.ok) return;
  const bound = await readers(cwd, "claude");
  if (!bound.ok) return;
  const runner = systemRunner;
  return withWorkspaceLease(cwd, runner, async verifyLease => {
    const fresh = await bound.value.read();
    if (!fresh.ok) return stale;
    const held = await previewClaim(cwd, { action: "release", spec, phase }, {
      own, holder, runner, read: async () => fresh, now: () => new Date().toISOString(),
      verifyLease: () => verifyWriter({ projectDir: cwd, own, runner, installations: pair.value, inspectCandidate, verifyLease }, generation),
    });
    if (!held.ok || !entry.proof.matchesClaim(held.value)) return stale;
    return { ok: true, value: { inputs: fresh.value, expected: held.value } };
  });
}

async function prepare(ctx: Context) {
  const { selection, caller, holder, target, head, receipt, note, generation, action, git, ports } = ctx;
  const { own, cwd, claudeRoot: executionPath, revision } = selection;
  const { common } = caller;
  const { spec, phase } = target;
  if (selection.runtime !== "claude" || target.docs !== "main" || target.fresh || receipt.registration.kind !== "registered"
    || !fullCommit(receipt.registration.sha)) return;
  const base = { shared: true, cwd, expectedOwn: own, revision, generation, target, receipt, head, note, action: "handoff" } as const;
  const step = (recordHead: string) => ({ ...base, plan: { kind: "joined", recordHead } } as const);
  const readersAt = (tip: string) => cycleReaders({
    selection, holder, common, request: { ...step(tip), executionPath },
  }, ports);
  const readers = readersAt(receipt.registration.sha);
  const observed = await observeClaudeClaim(ctx, readers);
  if (!observed?.ok) return;
  const { inputs, expected } = observed.value;
  const { record } = inputs.plans;
  if (!expected.originKey || record.kind !== "read" || !record.live || record.view.tip.kind !== "at") return;
  const board = record.view.tip.sha;
  const main = inputs.base.sha;
  const commits = fileCommits(git, target.head, head);
  const prior = registeredHandoff(ctx, record.view);
  if (!prior || !commits || !fullCommit(board) || !fullCommit(main)) return;
  const actor = { ref: own, host: holder.host };
  const path = phaseDocPath(spec, phase);
  const recovering = action === "reconcile";
  const from = recovering ? parent(git, board) : board;
  if (!from) return;
  const version = git.out(["--no-replace-objects", "rev-parse", from + ":" + path]);
  if (!version.ok || !fullCommit(version.value)) return;
  const operation = { action: "note", spec, phase, expected, phaseVersion: version.value, generation, note } as const;
  const scope = { ...selection, executionPath, common, holder, operation };
  const recovery = recovering ? pendingProgress(scope, "reconcile")?.scope : undefined;
  if (recovering) {
    if (!recovery || recovery.base !== from || recovery.attempt.commit !== board || recovery.head !== head
      || prior.note !== note || !isDeepStrictEqual(prior.actor, actor)) return;
  } else if (inputs.plans.pending || prior.note === note || record.view.version(path) !== version.value) return;
  const approval: JoinedApproval = {
    action, path, board: { ...scope, ...(recovery && { recovery }) }, history: { board, main, commits },
    destination: { originKey: expected.originKey, branch: target.branch, docs: target.defaultBranch, release: true, endRegistration: true },
  };
  if (!matchesCheckout(ctx, inputs, approval)) return;
  return { approval, readers, readersAt, step, actor, from };
}

export async function runClaudeJoined(ctx: Context, approve: (proposal: JoinedApproval) => Promise<boolean>, deps?: ClaudePairedDeps) {
  const prepared = await prepare(ctx);
  if (!prepared) return stale;
  const { approval, readers, readersAt, step, actor, from } = prepared;
  const proposal = structuredClone(approval);
  if (await approve(proposal) !== true || !isDeepStrictEqual(approval, proposal)) return stale;
  const { git, head, note, ports, read, selection: { cwd, revision, own, claudeRoot: executionPath, runtime, codexRoot } } = ctx;
  const { history: { board }, board: { operation, recovery } } = approval;
  const boardDeps = claudeBoardDependencies(ctx, readers, inputs => matchesCheckout(ctx, inputs, approval), deps);
  const input = { cwd, revision, executionPath, expectedOwn: own, read };
  const pin = { head, board };
  const authorize = async (actual: BoardScope) => isDeepStrictEqual(actual, approval.board) && await ports.current()
    ? { ok: true, value: true } as const : stale;
  const sent = recovery
    ? await recoverPairedBoard(input, operation, "reconcile", authorize, boardDeps, pin)
    : await runPairedBoard(input, operation, authorize, boardDeps, pin);
  if (!sent.ok || !isDeepStrictEqual(sent.attemptedBy, actor)) return uncertain;
  const tip = recovery && sent.value.kind === "unchanged" ? board
    : !recovery && sent.value.kind === "landed" ? sent.value.sha : undefined;
  if (!tip || !fullCommit(tip) || !await ports.current()) return uncertain;
  const port = gitRecordPort(git);
  const latest = port?.fetchTip();
  if (!port || latest?.kind !== "at" || latest.sha !== tip || parent(git, tip) !== from) return uncertain;
  const view = openRecordView(port, latest);
  const landed = view.ok && registeredHandoff(ctx, view.value);
  if (!landed || landed.note !== note || !isDeepStrictEqual(landed.actor, actor)) return uncertain;
  const result = await runSharedHandoff({ ...step(tip), runtime, codexRoot, claudeRoot: executionPath },
    undefined, readersAt(tip), { ...approval.history, board: tip });
  return { ...result, recordHead: tip };
}
