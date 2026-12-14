import { existsSync, readdirSync } from "node:fs";
import { hostname } from "node:os";
import { isDeepStrictEqual } from "node:util";
import { claimOriginKey } from "../claims/managed-store";
import { validClaimSha } from "../claims/remote-documents";
import { gitAt, stateDir, type Git } from "../core/git";
import { recordPortsOf } from "../core/git-seams";
import { NETWORK } from "../core/remote-push";
import type { Result } from "../core/result";
import type { AsyncRunner } from "../core/run";
import { resolveSpec } from "../core/spec-folders";
import { diskReader, specStateFrom } from "../core/spec-state";
import { bannerLine, hasBoardBanner } from "../plan/banner";
import { boardBase } from "../plan/board-base";
import { finishUnjoin, unchangedSnapshot, restoreProgress } from "../plan/phase-writer";
import { readWritablePlan } from "../plan/state-source";
import { RECORD_LAYOUT, RECORD_REF } from "../record/layout";
import type { RecordPort } from "../record/ref";
import { openRecordView, recordLayout } from "../record/view";
import { sameSession } from "../runtime/identity";
import { resolveIdentity } from "../runtime/resolve-identity";
import type { SessionRef } from "../runtime/sessions";
import { verifyWriter, type WriterContext } from "../runtime/writer-contract";
import { writerSessionRefusal } from "../runtime/writer-state";
import { boardRefusal, boardWriter, type BoardSession } from "../sessions/board-writer";
import { withWorkspaceLease } from "../workspaces/coordination";
import { joinCommand } from "./join";
import { previewExport, type ExportScope } from "./managed-export";
import type { ManagedBoardDeps } from "./managed-board";

export interface ManagedJoinRequest {
  action: "join";
  spec: string;
  generation: string;
  originKey: string;
  defaultBranch: string;
  main: string;
}

interface JoinAuthority<Request> extends ManagedBoardDeps {
  authorize(scope: Request & { projectDir: string; own: SessionRef }): Result<true>;
}

export type JoinWriterDeps<Request> = JoinAuthority<Request> & { asyncRunner: AsyncRunner };
export type ManagedJoinDeps = JoinWriterDeps<ManagedJoinRequest>;

type Joined = { kind: "joined" | "already"; sha: string; main: string; line: string };
type Receipt = { recordSha?: string; attemptedSha?: string };
export type ManagedJoinResult = Result<Joined> & Receipt;

const changed = { ok: false, reason: "join target changed, verify the default branch and board on origin" } as const;

export function verifyJoinRefs(git: Git, request: Pick<ManagedJoinRequest, "originKey" | "defaultBranch">, main: string, sha?: string): Result<true> {
  const origin = claimOriginKey(git);
  if (!origin.ok || !origin.value || origin.value !== request.originKey) return changed;
  const branch = git.out(["symbolic-ref", "--short", "refs/remotes/origin/HEAD"]);
  if (!branch.ok || branch.value !== "origin/" + request.defaultBranch) return changed;
  const listed = git.run(["ls-remote", "--symref", "origin", "HEAD", ...(sha ? [RECORD_REF] : [])], NETWORK);
  const expected = ["ref: refs/heads/" + request.defaultBranch + "\tHEAD", main + "\tHEAD"];
  if (sha) expected.push(sha + "\t" + RECORD_REF);
  if (listed.code || listed.stderr || !isDeepStrictEqual(listed.stdout.trimEnd().split("\n").sort(), expected.sort())) return changed;
  return { ok: true, value: true };
}

export function bindJoin<Request extends { generation: string }>(writer: WriterContext, request: Request, deps: JoinAuthority<Request>): BoardSession {
  const { own, installations, projectDir } = writer;
  const sources = installations.map(({ source }) => source);
  return {
    own, sources,
    readClaudeInitiator: own.source.runtime === "claude" ? deps.readClaudeInitiator : undefined,
    verifyLease() {
      const allowed = deps.authorize(structuredClone({ ...request, projectDir, own }));
      if (!allowed.ok || allowed.value !== true) return { ok: false, reason: "join not authorized for this session and revision" };
      const identity = resolveIdentity({ env: deps.env, binding: own, sources });
      if (!identity.ok) return identity;
      if (!sameSession(deps.own, own) || (own.source.runtime === "claude" ? !deps.readClaudeInitiator : !deps.env.CODEX_THREAD_ID)) {
        return { ok: false, reason: "cannot verify initiating join session" };
      }
      const verified = verifyWriter(writer, request.generation);
      if (!verified.ok) return verified;
      const git = gitAt(projectDir, writer.runner);
      const pending = stateDir(git, "outbox");
      if (!pending.ok || (existsSync(pending.value) && readdirSync(pending.value).length)) {
        return { ok: false, reason: "reconcile pending board changes before joining" };
      }
      return writer.verifyLease();
    },
  };
}

function observedPort(port: RecordPort, git: Git, request: ManagedJoinRequest, receipt: Receipt, boardSession: BoardSession): RecordPort {
  const { spec, main } = request;
  return {
    ...port,
    fetchTip() {
      const tip = port.fetchTip();
      if (tip.kind !== "at") return tip;
      const view = openRecordView(port, tip);
      if (!view.ok) return { kind: "failed", reason: view.reason };
      if (view.value.paths().some((path) => path.startsWith("specs/" + spec + "/"))) {
        const plan = readWritablePlan(view.value, spec);
        if (!plan || plan.spec.joinedFrom !== main || recordLayout(view.value) !== RECORD_LAYOUT) {
          return { kind: "failed", reason: "reconcile the existing board plan before joining" };
        }
        receipt.recordSha = tip.sha;
      }
      return tip;
    },
    push(commit, lease) {
      const prepared = openRecordView(port, { kind: "at", sha: commit });
      if (!prepared.ok || readWritablePlan(prepared.value, spec)?.spec.joinedFrom !== main) {
        return { kind: "failed", reason: "join was prepared from a different revision" };
      }
      const current = verifyJoinRefs(git, request, main);
      if (!current.ok) return { kind: "failed", reason: current.reason };
      const problem = boardRefusal({ boardSession });
      if (problem) return { kind: "failed", reason: problem };
      receipt.attemptedSha = commit;
      const result = port.push(commit, lease);
      if (result.kind === "pushed") receipt.recordSha = commit;
      return result;
    },
  };
}

async function execute(writer: WriterContext, request: ManagedJoinRequest, deps: ManagedJoinDeps, receipt: Receipt): Promise<Result<Joined>> {
  const { projectDir, runner, own } = writer;
  const { spec, main, defaultBranch } = request;
  const git = gitAt(projectDir, runner);
  const session = bindJoin(writer, request, deps);
  const initial = boardWriter({ env: deps.env, boardSession: session });
  if (initial.problem) return { ok: false, reason: initial.problem };
  const snapshot = await deps.refreshSessions();
  if (!snapshot.ok) return snapshot;
  const reason = writerSessionRefusal(git, { projectDir, sources: session.sources, own, snapshot: snapshot.value, rollback: false });
  if (reason) return { ok: false, reason };
  const refs = verifyJoinRefs(git, request, main);
  if (!refs.ok) return refs;
  const base = await boardBase(git, defaultBranch, "a join");
  if (!base.ok) return base;
  if (base.value.tip !== main) return changed;
  const folder = resolveSpec(base.value.projectDir, spec);
  if (typeof folder === "string") return { ok: false, reason: folder };
  const read = diskReader(folder.dir);
  const state = specStateFrom(folder, read);
  if (!state.phases.length || state.phases.some((p) => p.entry === undefined) || hasBoardBanner(read("progress.md") ?? "")) {
    return { ok: false, reason: "join requires a complete file-backed spec on the default branch" };
  }
  const ports = recordPortsOf(git, deps);
  if (!ports) return changed;
  const port = observedPort(ports.port, git, request, receipt, session);
  const boardSession: BoardSession = { ...session, verifyLease() {
    if (receipt.recordSha) {
      const live = verifyJoinRefs(git, request, main, receipt.recordSha);
      if (!live.ok) return live;
    }
    return session.verifyLease();
  } };
  const line = await joinCommand(projectDir, [spec], {
    runner, asyncRunner: deps.asyncRunner, now: () => deps.now(), env: deps.env, boardSession,
    seams: { recordPorts: () => ({ ...ports, port }) },
  });
  const sha = receipt.recordSha;
  if (!sha) return { ok: false, reason: receipt.attemptedSha ? "join push unconfirmed, inspect origin before retrying" : line };
  const held = boardRefusal({ boardSession: session });
  if (held) return { ok: false, reason: held };
  const after = await boardBase(git, defaultBranch, "a join");
  if (!after.ok) return after;
  const tip = after.value.tip;
  const target = resolveSpec(after.value.projectDir, spec);
  const view = openRecordView(port, { kind: "at", sha });
  const plan = view.ok && readWritablePlan(view.value, spec);
  const parent = git.out(["rev-parse", tip + "^"]);
  if (!parent.ok || parent.value !== main || !plan || typeof target === "string"
    || !diskReader(target.dir)("progress.md")?.split("\n").includes(bannerLine(plan.spec.joinedAt.slice(0, 10)))) {
    return { ok: false, reason: "board plan present, verify the banner before continuing. " + line };
  }
  const confirmed = verifyJoinRefs(git, request, tip, sha);
  if (!confirmed.ok) return confirmed;
  const final = boardWriter({ env: deps.env, boardSession: session });
  if (final.problem) return { ok: false, reason: final.problem };
  return { ok: true, value: { kind: sha === receipt.attemptedSha ? "joined" : "already", sha, main: tip, line } };
}

export async function managedJoin(projectDir: string, input: ManagedJoinRequest, deps: ManagedJoinDeps): Promise<ManagedJoinResult> {
  const receipt: Receipt = {};
  try {
    const { request, own, installations } = structuredClone({ request: input, own: deps.own, installations: deps.installations });
    const { runner, inspectCandidate } = deps;
    const { action, spec, generation, originKey, defaultBranch, main } = request;
    if (action !== "join" || typeof spec !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(spec)
      || !validClaimSha(main) || !isDeepStrictEqual(request, { action, spec, generation, originKey, defaultBranch, main })) return changed;
    const result = await withWorkspaceLease(projectDir, runner, async (verifyLease) =>
      execute({ projectDir, runner, own, installations, inspectCandidate, verifyLease }, request, deps, receipt));
    return { ...result, ...receipt };
  } catch {
    return { ok: false, reason: "join interrupted, verify origin and board before retrying", ...receipt };
  }
}

export type UnjoinRecovery = Pick<ManagedJoinRequest, "generation" | "originKey"> & {
  action: "recover-unjoin";
  scope: ExportScope;
  planVersion: number;
  removed: string;
  ended?: string;
};

const held = { ok: false, reason: "Keep the banner. Verify the published snapshot and temporary stamp before recovery." } as const;

export async function recoverUnjoin(projectDir: string, input: UnjoinRecovery, deps: JoinAuthority<UnjoinRecovery>): Promise<Result<string>> {
  try {
    const { request, own, installations } = structuredClone({ request: input, own: deps.own, installations: deps.installations });
    const { scope, generation, originKey, removed, ended } = request;
    const { action, tip, spec, head, branch, who } = scope;
    const { runner, inspectCandidate, snapshotGuard } = deps;
    if (request.action !== "recover-unjoin" || action !== "unjoin" || generation !== scope.generation
      || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(spec) || !snapshotGuard || typeof snapshotGuard !== "object"
      || ![head, tip, removed, ended ?? removed].every(sha => typeof sha === "string" && validClaimSha(sha))) return held;
    return await withWorkspaceLease<string>(projectDir, runner, async verifyLease => {
      const session = bindJoin({ projectDir, runner, own, installations, inspectCandidate, verifyLease }, request, deps);
      const git = gitAt(projectDir, runner);
      const port = recordPortsOf(git, deps)?.port;
      if (!port || boardRefusal({ boardSession: session })) return held;
      const fresh = port.fetchTip();
      if (fresh.kind !== "at" || fresh.sha !== (ended ?? removed)) return held;
      const before = openRecordView(port, { kind: "at", sha: tip });
      if (!before.ok) return held;
      const actor = { ref: own, host: hostname() };
      const current = (sha: string) => {
        if (boardRefusal({ boardSession: session }) || !verifyJoinRefs(git, { originKey, defaultBranch: branch }, head, sha).ok
          || !isDeepStrictEqual(snapshotGuard.unjoin(structuredClone(scope), sha), { ok: true, value: true })) return;
        const preview = previewExport({ action, tip, spec, head, branch, generation }, before.value, { projectDir, actor, who }, runner, deps.now());
        if (preview.ok && isDeepStrictEqual(preview.value.scope, scope) && unchangedSnapshot(git, scope)) return preview.value.files[0];
      };
      const live = async () => {
        const snapshot = await deps.refreshSessions();
        return snapshot.ok && !writerSessionRefusal(git, { projectDir, own, sources: session.sources, snapshot: snapshot.value, rollback: true });
      };
      if (!await live() || !current(fresh.sha)) return held;
      const boardSession = { ...session, verifyLease: () => current(removed) ? { ok: true, value: true } as const : held };
      const sha = await finishUnjoin({ git, port, boardSession, now: deps.now() }, request, before.value);
      if (!sha || !await live()) return held;
      const file = current(sha);
      return file && restoreProgress(file) ? { ok: true, value: sha } : held;
    });
  } catch { return held; }
}
