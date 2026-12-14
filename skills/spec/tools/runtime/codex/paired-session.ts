import { observedEnd } from "./board-outstanding";
import { hostname } from "node:os";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { sessionBinding, type ManagedBoardDeps } from "../../commands/managed-board";
import { fullCommit } from "../../core/commit";
import { authorName, gitAt, gitCommonDir } from "../../core/git";
import type { Result } from "../../core/result";
import { defaultBranch, systemRunner } from "../../core/run";
import { SPEC_NAME } from "../../launch/title";
import { boardBase } from "../../plan/board-base";
import { phaseDocPath, specDocPath, validateRecordDoc } from "../../plan/kinds";
import { planShapeOf } from "../../plan/plan-diff";
import { noticePlanChange, planMemoryForSession } from "../../plan/plan-version";
import { readWritablePlan } from "../../plan/state-source";
import { RECORD_LAYOUT } from "../../record/layout";
import { gitRecordPort } from "../../record/ref";
import { openRecordView, recordLayout, type RecordView } from "../../record/view";
import { writeRecord } from "../../record/write";
import { boardWriter } from "../../sessions/board-writer";
import { sessionFactsOf, treeFolder } from "../../sessions/facts";
import { defaultClaudeHome } from "../../sessions/live";
import { procStartDirs } from "../../sessions/procfs";
import { readSessionDoc, sessionDocPath, SESSION_MODES, type SessionActor, type SessionMode } from "../../sessions/session-doc";
import { canStamp, stampSession, type SessionFacts } from "../../sessions/stamp";
import { withWorkspaceLease } from "../../workspaces/coordination";
import type { ActiveFieldSelection } from "../claude/active-field";
import { managedClaude } from "../claude/managed";
import { sameSession } from "../identity";
import { writerSessionRefusal } from "../writer-state";
import { availableController, registerBoard } from "./crew-controller-record";
import { inspectCandidate } from "./candidate";
import { installedSelection, type InstalledSelection } from "./installed-selection";
import { managedReaders } from "./managed";
import { installedPair } from "./ownership-entry";
import type { BoardScope, PairedBoardDeps } from "./paired-board";
type VerifiedSession = Pick<SessionScope, "cwd" | "common" | "holder" | "own" | "operation" | "runtime" | "selectionId">;
interface Target { spec: string; generation: string }
export interface SessionReceipt extends Target {
  cwd: string;
  common: string;
  selectionId: string;
  actor: SessionActor;
  who: string;
  branch: string;
  planVersion: number;
  specVersion: string;
  phaseVersions: string[];
  sessionVersion: string | null;
  mode?: SessionMode;
}
type Write = { receipt: SessionReceipt } & (
  { action: "register"; mode: SessionMode; title?: string } | { action: "stamp" | "end" }
);
export type SessionOperation = (Target & ({ action: "notice" } | Write)) | { action: "register-board"; spec: null; generation: string; tip: string };
export type SessionScope = Omit<BoardScope, "operation" | "recovery"> & { operation: SessionOperation };
type Outcome = { actor: SessionActor; sha: string } & ({ kind: "notice"; receipt: SessionReceipt; notice?: string } | { kind: "registered" | "stamped" | "ended" });
const system: PairedBoardDeps = { runner: systemRunner, env: process.env, readers: managedReaders,
  readClaudeInitiator: () => managedClaude({ runner: systemRunner, claudeHome: defaultClaudeHome({}), startDirs: procStartDirs() }, true),
};
const changed = { ok: false, reason: "session or plan changed, refresh the current registration and plan before continuing" } as const;
const denied = { ok: false, reason: "exact session operation and current writer authority required" } as const;
function valid(operation: SessionOperation) {
  const { action, spec, generation } = operation;
  const keys = ["action", "spec", "generation"];
  if (action === "register-board") return spec === null && !!generation && typeof generation === "string"
    && fullCommit(operation.tip) && Object.keys(operation).every(k => keys.includes(k) || k === "tip");
  if (typeof spec !== "string" || !SPEC_NAME.test(spec) || typeof generation !== "string" || !generation
    || !["register", "notice", "end", "stamp"].includes(action)) return false;
  if (action !== "notice") {
    keys.push("receipt");
    if (!operation.receipt || operation.receipt.spec !== spec || operation.receipt.generation !== generation) return false;
    if (action === "register") {
      keys.push("mode", "title");
      if (!SESSION_MODES.includes(operation.mode) || (operation.title !== undefined
        && (!operation.title || operation.title.trim() !== operation.title || /[\r\n\0]/.test(operation.title)))) return false;
    } else if (!operation.receipt.sessionVersion || !operation.receipt.mode || !SESSION_MODES.includes(operation.receipt.mode)) return false;
  }
  return Object.keys(operation).every(key => keys.includes(key));
}
type StandaloneEnd = (view: RecordView) => Result<true>;
function compatible(scope: SessionScope, standaloneEnd?: StandaloneEnd) {
  const { operation, executionPath, codexRoot } = scope;
  if (operation.action === "register-board") return scope.runtime === "codex"
    && executionPath === join(codexRoot, "skills/spec/SKILL.md");
  if (scope.runtime === "claude" || operation.action === "notice") return true;
  const mode = operation.action === "register" ? operation.mode : operation.receipt.mode;
  const entries = ["spec", mode === "overseer" ? "spec-oversee-crew" : "spec-" + mode];
  if (operation.action === "end") entries.push("spec-handoff");
  if (operation.action === "end" && mode === "execute" && standaloneEnd) entries.push("spec-update");
  if (operation.action === "stamp" && mode === "execute") entries.push("spec-update");
  return entries.some(entry => executionPath === join(codexRoot, "skills", entry, "SKILL.md"));
}
function snapshot(view: RecordView, scope: VerifiedSession, facts: SessionFacts, now: Date) {
  const { cwd, common, selectionId, operation: { generation, spec } } = scope;
  if (spec === null) return;
  const plan = readWritablePlan(view, spec);
  const specVersion = view.version(specDocPath(spec));
  if (!facts.branch || !specVersion || !plan || recordLayout(view) !== RECORD_LAYOUT || plan.spec.layout !== RECORD_LAYOUT) return;
  const phaseVersions: string[] = [];
  for (const phase of plan.phases) {
    const version = view.version(phaseDocPath(spec, phase.id));
    if (!version) return;
    phaseVersions.push(version);
  }
  const path = sessionDocPath(facts.ref);
  const sessionVersion = view.version(path) ?? null;
  const prior = readSessionDoc(view.doc(path)).doc;
  if (!canStamp(view, facts, now) || (sessionVersion && (!prior || prior.spec !== spec || prior.tree !== facts.tree
    || prior.branch !== facts.branch || (prior.planVersion !== undefined && prior.planVersion > plan.spec.planVersion)))) return;
  const receipt: SessionReceipt = {
    spec, generation, cwd, common, selectionId, actor: { ref: facts.ref, host: facts.host }, who: facts.who, branch: facts.branch,
    planVersion: plan.spec.planVersion, specVersion, phaseVersions, sessionVersion, ...(prior && { mode: prior.mode }),
  };
  return { receipt, plan };
}
export async function exclusiveSession(scope: VerifiedSession, deps: ManagedBoardDeps, memoryDir: string) {
  const { operation } = scope;
  if (!deps.exclusive || operation.spec !== deps.exclusive.spec || (operation.action !== "notice"
    && (operation.action !== "register" || operation.mode !== "overseer" || operation.receipt.sessionVersion))) return denied;
  return performSession(scope, deps, memoryDir);
}
async function performSession(scope: VerifiedSession, deps: ManagedBoardDeps, memoryDir?: string, standaloneEnd?: StandaloneEnd): Promise<Result<Outcome>> {
  const { cwd, own, common, holder, operation } = scope;
  const { runner } = deps;
  const git = gitAt(cwd, runner);
  return withWorkspaceLease<Outcome>(cwd, runner, async verifyLease => {
    const writer = { ...deps, projectDir: cwd, own, verifyLease };
    const binding = sessionBinding(writer, operation.generation, deps);
    const initial = boardWriter({ boardSession: binding, env: deps.env });
    if (!initial.ref) return denied;
    const branch = defaultBranch(cwd, runner);
    if (!branch) return changed;
    const base = await boardBase(git, branch, "a session change");
    if (!base.ok) return base;
    const active = await deps.refreshSessions();
    if (!active.ok) return active;
    const reason = writerSessionRefusal(git, {
      projectDir: cwd, own, sources: binding.sources, snapshot: active.value, rollback: false,
    });
    if (reason) return { ok: false, reason };
    const actor = { ref: own, host: hostname() };
    const facts = sessionFactsOf(git, own, treeFolder(git, cwd), actor.host);
    const port = gitRecordPort(git);
    if (!facts?.branch || !port || facts.who !== holder.user || actor.host !== holder.host) return changed;
    const boardSession = { ...binding, verifyLease() {
      const dir = gitCommonDir(git);
      const current = git.out(["branch", "--show-current"]);
      if (!dir.ok || dir.value !== common || !current.ok || current.value !== facts.branch || authorName(git) !== facts.who) return changed;
      return binding.verifyLease();
    } };
    if (!boardSession.verifyLease().ok) return changed;
    const now = deps.now();
    const { action, spec } = operation;
    if (action === "notice") {
      const tip = port.fetchTip();
      if (tip.kind !== "at") return changed;
      const view = openRecordView(port, tip);
      const seen = view.ok && snapshot(view.value, scope, facts, now);
      if (!seen || !boardSession.verifyLease().ok) return changed;
      const memory = planMemoryForSession(own, memoryDir);
      const notice = noticePlanChange(memory, spec, planShapeOf(seen.plan));
      return { ok: true, value: { kind: "notice", actor, sha: tip.sha, receipt: seen.receipt, notice } };
    }
    let ending: RecordView | undefined;
    const session = action === "end" && standaloneEnd ? { ...boardSession, verifyLease() {
      if (!ending || !boardSession.verifyLease().ok) return changed;
      const guarded = standaloneEnd(ending);
      return guarded.ok ? boardSession.verifyLease() : guarded;
    } } : boardSession;
    const written = await writeRecord(action === "end" && standaloneEnd ? observedEnd(port) : port, view => {
      if (action === "register-board") {
        const ops = registerBoard(view, operation.tip, { own, holder, common }, { facts, now });
        return ops?.length ? { ops, message: "record: register board overseer" } : { refused: changed.reason };
      }
      const seen = snapshot(view, scope, facts, now);
      if (!seen || !isDeepStrictEqual(seen.receipt, operation.receipt)) return { refused: changed.reason };
      if (action === "register" && operation.mode === "overseer" && scope.runtime === "codex"
        && !availableController(view, spec, { own, holder, common })) return { refused: changed.reason };
      if (action === "end") {
        ending = view;
        const version = seen.receipt.sessionVersion;
        return version ? { ops: [{ op: "delete", path: sessionDocPath(own), ifVersion: version }], message: "record: session ended" }
          : { refused: changed.reason };
      }
      const change = action === "register" ? { mode: operation.mode, title: operation.title, spec } : { spec };
      const ops = stampSession(view, facts, now, change);
      return ops.length ? { ops, message: "record: " + action + " session on " + spec } : { refused: changed.reason };
    }, { validate: validateRecordDoc, boardSession: session });
    if (written.kind !== "landed" && written.kind !== "unchanged") {
      return { ok: false, reason: written.kind === "refused" ? written.reason : "session write unconfirmed, check origin before retrying" };
    }
    const tip = port.fetchTip();
    if (tip.kind !== "at" || !boardSession.verifyLease().ok) return changed;
    if (action === "end" && standaloneEnd && (written.kind !== "landed" || written.tip !== tip.sha)) return changed;
    const versions = port.blobIdsByPath(tip.sha);
    const path = sessionDocPath(own);
    if (action === "register-board" && written.kind !== "landed") return changed;
    const previous = "receipt" in operation ? operation.receipt.sessionVersion : null;
    const expected = action === "end" ? undefined : written.kind === "landed" ? written.versions[path] : previous;
    if ((action !== "end" && !expected) || !versions.ok || versions.value.get(path) !== expected) return changed;
    const kind = action === "end" ? "ended" : action === "stamp" ? "stamped" : "registered";
    return { ok: true, value: { actor, sha: tip.sha, kind } };
  });
}
export async function runPairedSession(input: InstalledSelection | ActiveFieldSelection, request: SessionOperation,
  authorize: (scope: SessionScope) => Promise<Result<true>>,
  deps: PairedBoardDeps & { memoryDir?: string; standaloneEnd?: StandaloneEnd } = system): Promise<Result<Outcome>> {
  try {
    const operation = structuredClone(request);
    if (!valid(operation) || typeof authorize !== "function") return denied;
    if ("kind" in input) {
      if (!deps.standaloneEnd || (operation.action !== "notice" && operation.action !== "end")) return denied;
      const writer = (await import("../claude/active-field")).selectedActiveField(input, operation);
      if (!writer) return denied;
      const intended = { ...writer.scope, operation };
      const copy = structuredClone(intended);
      const approved = await authorize(copy);
      if (!approved?.ok || approved.value !== true || !isDeepStrictEqual(copy, intended)) return denied;
      return await performSession(intended, writer.bound, deps.memoryDir, deps.standaloneEnd);
    }
    const { cwd, revision, executionPath } = input;
    const selection = { cwd, revision, executionPath, expectedOwn: structuredClone(input.expectedOwn), read: input.read.bind(input) };
    const discover = () => installedSelection(selection, undefined, deps.catalogs?.());
    const pair = await discover();
    if (!pair.ok) return pair;
    const native = await deps.readers(cwd, pair.value.runtime);
    if (!native.ok) return native;
    const { common, holder, own, initialClaudeProcesses } = native.value;
    const intended = { ...pair.value, common, holder, executionPath, operation };
    const { standaloneEnd } = deps;
    if (!sameSession(own, pair.value.own) || !compatible(intended, standaloneEnd)) return denied;
    const scope = structuredClone(intended);
    const approval = await authorize(scope);
    if (approval.ok !== true || approval.value !== true || !isDeepStrictEqual(scope, intended)) return denied;
    const installed = installedPair(pair.value);
    if (!installed.ok) return installed;
    return await performSession(intended, {
      own, holder, runner: deps.runner, env: deps.env, readClaudeInitiator: deps.readClaudeInitiator,
      installations: installed.value, inspectCandidate, now: () => new Date(),
      async refreshSessions() {
        const current = await native.value.refreshWorkspace();
        if (!current.ok || !isDeepStrictEqual(initialClaudeProcesses, current.value.claudeProcesses)) return changed;
        const fresh = await discover();
        return fresh.ok && isDeepStrictEqual(pair.value, fresh.value) ? { ok: true, value: current.value.snapshot } : changed;
      },
    }, deps.memoryDir, standaloneEnd);
  } catch { return changed; }
}
