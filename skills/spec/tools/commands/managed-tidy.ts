import { hostname } from "node:os";
import { basename } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { validClaimSha } from "../claims/remote-documents";
import { authorName, gitAt, type Git } from "../core/git";
import { leasePush, NETWORK } from "../core/remote-push";
import type { Result } from "../core/result";
import type { AsyncRunner, Runner } from "../core/run";
import { pinDefault } from "../publish/snapshot";
import { blobVersion } from "../record/document";
import { gitRecordPort, type RecordPort } from "../record/ref";
import { readRecordSnapshot, type RecordView } from "../record/view";
import type { WriterContext } from "../runtime/writer-contract";
import { writerSessionRefusal } from "../runtime/writer-state";
import { boardWriter } from "../sessions/board-writer";
import { readSessionDoc, sessionDocPath } from "../sessions/session-doc";
import { canStamp } from "../sessions/stamp";
import { withWorkspaceLease } from "../workspaces/coordination";
import { bindJoin, verifyJoinRefs, type JoinWriterDeps, type ManagedJoinRequest } from "./managed-join";
import { tidyFiles } from "./managed-tidy-files";
import { managedTidyHolders } from "./managed-tidy-holders";

export interface ManagedTidyRequest extends Omit<ManagedJoinRequest, "action"> {
  action: "join-tidy";
  banner: string;
  recordSha: string;
}

export type ManagedTidyDeps = JoinWriterDeps<ManagedTidyRequest> & {
  reviewed?: { selection: TidySelection; completed?: () => boolean };
};
export interface TidySelection {
  changes: { path: string; text: string }[];
  held: Tidied["held"];
}
type Tidied = { kind: "tidied" | "already" | "held"; main: string; files: string[]; held: { pointer: string; holders: readonly string[] }[] };
type Receipt = { attemptedSha?: string };
export type ManagedTidyResult = Result<Tidied> & Receipt;

const changed = { ok: false, reason: "tidy target changed, verify the join, origin and worktrees" } as const;

function validRequest(request: ManagedTidyRequest): boolean {
  const { action, spec, generation, originKey, defaultBranch, main, banner, recordSha } = request;
  return action === "join-tidy" && typeof spec === "string" && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(spec)
    && typeof defaultBranch === "string" && !!defaultBranch && !defaultBranch.startsWith("-")
    && [main, banner, recordSha].every((sha) => typeof sha === "string" && validClaimSha(sha))
    && isDeepStrictEqual(request, { action, spec, generation, originKey, defaultBranch, main, banner, recordSha });
}

function registered(git: Git, view: RecordView, writer: Pick<WriterContext, "own" | "projectDir">, spec: string, now: Date): boolean {
  const { own, projectDir } = writer;
  const doc = readSessionDoc(view.doc(sessionDocPath(own))).doc;
  const branch = git.out(["branch", "--show-current"]);
  const who = authorName(git);
  return !!who && !!doc && doc.spec === spec && doc.planVersion === 1 && doc.tree === basename(projectDir)
    && branch.ok && (doc.branch ?? "") === branch.value && canStamp(view, { ref: own, host: hostname(), who }, now);
}

export function tidyRegistration(git: Git, view: RecordView, writer: Pick<WriterContext, "own" | "projectDir">,
  target: { spec: string; now: Date; completed?: () => boolean }): boolean {
  const { spec, now, completed } = target;
  if (!completed) return registered(git, view, writer, spec, now);
  const path = sessionDocPath(writer.own);
  if (writer.own.source.runtime !== "codex" || view.tip.kind !== "at" || view.version(path) || !completed()) return false;
  const tip = view.tip.sha;
  const parent = git.out(["--no-replace-objects", "show", "-s", "--format=%P", tip]);
  if (!parent.ok || !validClaimSha(parent.value)) return false;
  const diff = git.run(["--no-replace-objects", "diff", "--no-renames", "--name-status", "-z", parent.value, tip, "--"]);
  if (diff.code || diff.stderr || diff.stdout !== "D\0" + path + "\0") return false;
  const port = gitRecordPort(git);
  const prior = port && readRecordSnapshot(port, parent.value);
  return !!prior?.ok && registered(git, prior.value, writer, spec, now);
}

export async function previewTidy(git: Git, request: ManagedTidyRequest, record: { port: RecordPort; view: RecordView }, runner: AsyncRunner) {
  const planned = tidyFiles(git, record.port, record.view, request);
  if (!planned.ok) return planned;
  const { dir, edits } = planned.value;
  const before = await managedTidyHolders(git, runner, dir, request);
  if (!before.ok) return before;
  const held: Tidied["held"] = [];
  const changes = edits.flatMap(({ pointer, text }) => {
    const path = dir + "/" + pointer;
    const holders = before.value.get(path);
    if (!holders) return [{ path, text }];
    held.push({ pointer, holders });
    return [];
  });
  return { ok: true, selection: { changes, held }, dir, holders: before.value } as const;
}

function exactCommit(git: Git, main: string, sha: string, changes: { path: string; text: string }[]): boolean {
  if (!validClaimSha(sha)) return false;
  const parents = git.out(["log", "-1", "--format=%P", sha, "--"]);
  if (!parents.ok || parents.value !== main) return false;
  const diff = git.run(["diff-tree", "-r", "-z", "--no-renames", "--no-abbrev", main, sha, "--"]);
  const rows = diff.stdout.split("\0");
  if (diff.code || diff.stderr || rows.pop() !== "" || rows.length !== 2 * changes.length) return false;
  const expected = new Map(changes.map(({ path, text }) => [path, blobVersion(text)]));
  for (let i = 0; i < rows.length; i += 2) {
    const path = rows[i + 1] ?? "";
    const id = /^:100644 100644 [0-9a-f]+ ([0-9a-f]+) M$/.exec(rows[i] ?? "")?.[1];
    if (!id || expected.get(path) !== id || !expected.delete(path)) return false;
  }
  return !expected.size;
}

async function execute(writer: WriterContext, request: ManagedTidyRequest, deps: ManagedTidyDeps, receipt: Receipt): Promise<Result<Tidied>> {
  const { projectDir, runner, own } = writer;
  const { main, recordSha, defaultBranch, spec } = request;
  const git = gitAt(projectDir, runner);
  const boardSession = bindJoin(writer, request, deps);
  const authority = () => boardWriter({ env: deps.env, boardSession }).problem;
  async function live(): Promise<Result<true>> {
    const snapshot = await deps.refreshSessions();
    if (!snapshot.ok) return snapshot;
    const reason = writerSessionRefusal(git, { projectDir, own, sources: boardSession.sources, snapshot: snapshot.value, rollback: false }) ?? authority();
    return reason ? { ok: false, reason } : { ok: true, value: true };
  }

  const denied = authority();
  if (denied) return { ok: false, reason: denied };
  const initial = await live();
  if (!initial.ok) return initial;
  const refs = verifyJoinRefs(git, request, main, recordSha);
  if (!refs.ok) return refs;
  const base = pinDefault(git, defaultBranch, NETWORK);
  if (!base.ok || base.value !== main) return changed;
  const port = gitRecordPort(git);
  const tip = port?.fetchTip();
  if (!port || tip?.kind !== "at" || tip.sha !== recordSha) return changed;
  const record = readRecordSnapshot(port, recordSha);
  if (!record.ok) return record;
  const registeredHere = () => tidyRegistration(git, record.value, writer, { spec, now: deps.now(), completed: deps.reviewed?.completed });
  if (!registeredHere()) return { ok: false, reason: "verify the joined spec's writer registration" };
  const planned = await previewTidy(git, request, { port, view: record.value }, deps.asyncRunner);
  if (!planned.ok) return planned;
  if (deps.reviewed && !isDeepStrictEqual(deps.reviewed.selection, planned.selection)) return changed;
  const { dir, selection: { changes, held } } = planned;
  const files = changes.map(({ path }) => path.slice(dir.length + 1));
  const prepared = changes.length ? port.commit({ kind: "at", sha: main }, changes, "[board] " + spec + ": the plan lives on the board") : undefined;
  if (prepared && !prepared.ok) return prepared;
  if (prepared && !exactCommit(git, main, prepared.value, changes)) return changed;
  const fresh = await live();
  if (!fresh.ok) return fresh;
  const after = await managedTidyHolders(git, deps.asyncRunner, dir, request);
  if (!after.ok || !isDeepStrictEqual(planned.holders, after.value)) return changed;
  if (!registeredHere() || !verifyJoinRefs(git, request, main, recordSha).ok || authority()) return changed;
  if (!prepared) return { ok: true, value: { kind: held.length ? "held" : "already", main, files, held } };

  const ref = "refs/heads/" + defaultBranch;
  receipt.attemptedSha = prepared.value;
  const pushed = leasePush(git, ref, main, prepared.value + ":" + ref);
  if (pushed.kind !== "pushed" || !verifyJoinRefs(git, request, prepared.value, recordSha).ok || authority()) {
    return { ok: false, reason: "tidy push unconfirmed, verify origin before retrying" };
  }
  return { ok: true, value: { kind: "tidied", main: prepared.value, files, held } };
}

export async function managedTidy(projectDir: string, input: ManagedTidyRequest, deps: ManagedTidyDeps): Promise<ManagedTidyResult> {
  const receipt: Receipt = {};
  try {
    const { request, own, installations } = structuredClone({ request: input, own: deps.own, installations: deps.installations });
    if (!validRequest(request)) return changed;
    const { runner: raw, inspectCandidate } = deps;
    const runner: Runner = { run: (argv, opts) => raw.run(argv, { ...opts, env: { ...opts?.env, GIT_NO_REPLACE_OBJECTS: "1" } }) };
    const result = await withWorkspaceLease(projectDir, runner, (verifyLease) =>
      execute({ projectDir, runner, own, installations, inspectCandidate, verifyLease }, request, deps, receipt));
    return { ...result, ...receipt };
  } catch {
    return { ok: false, reason: "tidy interrupted, verify origin before retrying", ...receipt };
  }
}
