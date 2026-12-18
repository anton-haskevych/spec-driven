import { lstatSync, readdirSync, realpathSync } from "node:fs";
import { hostname } from "node:os";
import { join, relative } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { applyEdits } from "../core/apply-edits";
import type { Env } from "../core/env";
import { gitAt, runnerName, stateDir, type Git } from "../core/git";
import { recordPortsOf, type RecordPorts, type Seamed } from "../core/git-seams";
import { isOffered, UNKNOWN } from "../core/people";
import type { Result } from "../core/result";
import type { Runner } from "../core/run";
import { resolveSpec } from "../core/spec-folders";
import { exportText } from "../plan/export-source";
import type { Task } from "../plan/docs/phase-doc";
import { specPlanProblems } from "../plan/docs/spec-plan";
import { phaseDocPath, prDocPath, questionDocPath, specDocPath, validateRecordDoc } from "../plan/kinds";
import { readSpecPrDocs } from "../plan/pr-sync";
import { readWritablePlan, type JoinedPlan } from "../plan/state-source";
import { blobVersion } from "../record/document";
import { RECORD_LAYOUT } from "../record/layout";
import { readRecord } from "../record/read";
import { recordLayout, type RecordView } from "../record/view";
import { writeRecord } from "../record/write";
import { boardWriter, type BoardSession } from "../sessions/board-writer";
import { sessionFactsOf, treeFolder } from "../sessions/facts";
import { readActor, sessionDocPath, SESSIONS_FOLDER, type SessionActor } from "../sessions/session-doc";
import { canStamp, withStamp } from "../sessions/stamp";
import { prepareExportFiles, specPaths, unjoinPlan, type ExportTarget } from "./record-export";

export interface ExportRequest {
  action: "export" | "unjoin";
  generation: string;
  spec: string;
  tip: string;
  head: string;
  branch: string;
}

export interface ExportScope extends ExportRequest {
  projectDir: string;
  actor: SessionActor;
  who: string;
  files: { path: string; before: string; staged: string; after: string }[];
  remove: string[];
}

export interface ExportDeps extends Seamed {
  boardSession: BoardSession;
  env: Env;
  runner: Runner;
  now(): Date;
  authorizeExport?(scope: ExportScope): Result<true>;
  snapshotGuard?: ((scope: ExportScope) => Result<true>) | { unjoin(scope: ExportScope, tip: string): Result<true> };
}

export type ExportWritten = { kind: "exported" | "unjoined"; sha: string; line: string; cleanup?: "pending" | "complete" };
const changed = { ok: false, reason: "export scope changed, reconcile files and board before retrying" } as const;

const taskFields: Record<keyof Task, true> = {
  id: true, text: true, done: true, evidence: true, gate: true, unpushed: true,
  doneAt: true, doneBy: true, doneBySession: true, doneIn: true, origin: true,
};

function knownTask(task: Task): boolean {
  return !task.origin && !task.unpushed && Object.keys(task).every((key) => Object.hasOwn(taskFields, key)) &&
    isDeepStrictEqual(task.doneBySession, readActor(task.doneBySession));
}

function knownDocuments(view: RecordView, plan: JoinedPlan): boolean {
  if (plan.spec.preferredOrder?.length) return false;
  const spec = plan.spec.name;
  const docs = new Map<string, unknown>([[specDocPath(spec), plan.spec]]);
  for (const phase of plan.phases) {
    if (phase.retired || phase.transferred || phase.parks?.length || !phase.tasks.every(knownTask)) return false;
    docs.set(phaseDocPath(spec, phase.id), phase);
  }
  for (const pr of readSpecPrDocs(view, spec)) docs.set(prDocPath(spec, pr.group), pr);
  for (const q of plan.questions ?? []) docs.set(questionDocPath(spec, q.id), q);
  const paths = specPaths(view, spec);
  return paths.length === docs.size && paths.every((path) => {
    const raw = view.doc(path);
    return !validateRecordDoc(path, raw).length && isDeepStrictEqual(raw, docs.get(path));
  });
}

interface Check { git: Git; scope: ExportScope; deps: ExportDeps; files: ExportTarget[] }

function guard({ git, scope, deps, files }: Check, stage: "before" | "staged", tip = scope.tip): Result<true> {
  if (typeof deps.snapshotGuard === "function") {
    if (scope.action !== "export" || stage !== "before") return changed;
    const checked = deps.snapshotGuard(structuredClone(scope));
    if (!checked.ok) return checked;
  } else if (deps.snapshotGuard) {
    if (scope.action !== "unjoin" || files.some(file => file.before !== file.staged)) return changed;
    const checked = deps.snapshotGuard.unjoin(structuredClone(scope), tip);
    if (!checked.ok || checked.value !== true) return changed;
  }
  const queue = stateDir(git, "outbox");
  if (!queue.ok) return queue;
  const pending = lstatSync(queue.value, { throwIfNoEntry: false });
  if (pending && (!pending.isDirectory() || readdirSync(queue.value).length)) return { ok: false, reason: "reconcile pending board work before export" };
  const branch = git.out(["branch", "--show-current"]);
  const head = git.out(["rev-parse", "HEAD"]);
  const who = runnerName(git);
  const writer = boardWriter(deps);
  const folder = resolveSpec(scope.projectDir, scope.spec);
  if (!writer.ref || !isDeepStrictEqual(writer.ref, scope.actor.ref) || !who.ok || who.value !== scope.who ||
    typeof folder === "string" || join(folder.dir, "progress.md") !== files[0]?.file ||
    !branch.ok || branch.value !== scope.branch || !head.ok || head.value !== scope.head ||
    files.some((entry) => exportText(entry.file) !== entry[stage])) return changed;
  return { ok: true, value: true };
}

function apply(files: ExportTarget[], from: "before" | "staged", to: "staged" | "after"): void {
  applyEdits({ kind: "ok", edits: files.filter((entry) => entry[from] !== entry[to]).map((entry) => ({ file: entry.file, text: entry[to] })) });
}

export function previewExport(request: ExportRequest, view: RecordView,
  context: Pick<ExportScope, "projectDir" | "actor" | "who">, runner: Runner, now: Date): Result<{ scope: ExportScope; files: ExportTarget[] }> {
  const { spec, tip } = request;
  const { projectDir, actor, who } = context;
  const unjoin = request.action === "unjoin";
  if (view.tip.kind !== "at" || view.tip.sha !== tip || recordLayout(view) !== RECORD_LAYOUT) return changed;
  const plan = readWritablePlan(view, spec);
  if (!plan || plan.spec.layout !== RECORD_LAYOUT || specPlanProblems(plan.spec, plan.phases).length ||
    !isOffered(plan.spec.owner, who) || !canStamp(view, { ...actor, who }, now) ||
    (unjoin && !knownDocuments(view, plan))) return { ok: false, reason: "cannot safely export this plan for this writer" };
  const prepared = prepareExportFiles(projectDir, plan, unjoin, runner);
  if (!prepared.ok) return prepared;
  const files = prepared.value;
  const scope: ExportScope = {
    ...request, projectDir, actor, who, remove: unjoin ? specPaths(view, spec) : [],
    files: files.map(({ file, before, staged, after }) => ({
      path: relative(projectDir, file), before: blobVersion(before), staged: blobVersion(staged), after: blobVersion(after),
    })),
  };
  return { ok: true, value: { scope, files } };
}

async function finishStandalone(check: Check, ports: RecordPorts, landed: { tip: string; versions: Record<string, string> },
  now: Date): Promise<Result<ExportWritten>> {
  const { scope, files, deps } = check;
  const path = sessionDocPath(scope.actor.ref);
  const version = landed.versions[path];
  let sha = landed.tip;
  let pending = "Check the temporary stamp " + path + " at version " + version + " and end only that unchanged registration.";
  const held = () => ({ ok: true, value: { kind: "unjoined", sha, cleanup: "pending",
    line: scope.spec + " was removed at " + landed.tip + ". Do not repeat unjoin. Verify the board on origin. "
      + pending + " Check " + scope.files[0]?.path + " against " + scope.head + " before removing the banner and publishing the file." } } as const);
  try {
    const verifyLease = () => guard(check, "staged", sha);
    if (!version || !verifyLease().ok) return held();
    const ended = await writeRecord(ports.port, view => {
      if (view.tip.kind !== "at" || view.tip.sha !== landed.tip || view.version(path) !== version
        || specPaths(view, scope.spec).length) return { refused: changed.reason };
      return { ops: [{ op: "delete", path, ifVersion: version }], message: "record: session ended after unjoin" };
    }, { validate: validateRecordDoc, boardSession: { ...deps.boardSession, verifyLease } });
    if (ended.kind !== "landed") return held();
    sha = ended.tip;
    const fresh = readRecord(ports.read, { fetch: true, now });
    if (fresh.kind !== "read" || !fresh.live || fresh.view.tip.kind !== "at" || fresh.view.tip.sha !== sha
      || fresh.view.version(path) || specPaths(fresh.view, scope.spec).length) return held();
    pending = "The temporary registration ended at " + sha + ".";
    if (!verifyLease().ok) return held();
    apply(files, "staged", "after");
    if (files.some(entry => exportText(entry.file) !== entry.after)) return held();
    return { ok: true, value: { kind: "unjoined", sha, cleanup: "complete",
      line: scope.spec + " off the board. The temporary session ended. Commit and publish the banner removal." } };
  } catch { return held(); }
}

export async function writeManagedExport(projectDir: string, input: ExportRequest, deps: ExportDeps): Promise<Result<ExportWritten>> {
  try {
    const request = structuredClone(input);
    const { action, spec, generation, tip, branch, head } = request;
    const unjoin = action === "unjoin";
    if (!deps.boardSession || !deps.authorizeExport || typeof generation !== "string" || !generation.trim() ||
      !branch || !head || !tip || typeof spec !== "string" ||
      (!unjoin && action !== "export") || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(spec) ||
      !isDeepStrictEqual(request, { action, spec, generation, tip, branch, head })) {
      return { ok: false, reason: "explicit export authority and exact board and checkout required" };
    }
    const dir = realpathSync(projectDir);
    const git = gitAt(dir, deps.runner);
    const { ref, problem } = boardWriter(deps);
    if (!ref) return { ok: false, reason: problem ?? "missing board writer" };
    const actor = { ref: structuredClone(ref), host: hostname() };
    const who = runnerName(git);
    if (!who.ok || who.value.toLowerCase() === UNKNOWN) return { ok: false, reason: "configured export user required" };
    const ports = recordPortsOf(git, deps);
    if (!ports) return { ok: false, reason: "export requires origin" };
    const now = deps.now();
    const record = readRecord(ports.read, { fetch: true, now });
    if (record.kind !== "read" || !record.live) return changed;
    const { view } = record;
    const prepared = previewExport(request, view, { projectDir: dir, actor, who: who.value }, deps.runner, now);
    if (!prepared.ok) return prepared;
    const { scope, files } = prepared.value;
    const standalone = unjoin && typeof deps.snapshotGuard === "object";
    const check = { git, scope, deps, files, standalone };
    if (standalone && view.paths().some(path => path.startsWith(SESSIONS_FOLDER))) return changed;
    const initial = guard(check, "before");
    if (!initial.ok) return initial;
    const allowed = deps.authorizeExport(structuredClone(scope));
    if (!allowed.ok || allowed.value !== true) return { ok: false, reason: "export not authorized" };
    const current = ports.port.fetchTip();
    if (current.kind !== "at" || current.sha !== tip) return changed;
    const verified = guard(check, "before");
    if (!verified.ok) return verified;
    apply(files, "before", "staged");
    if (!unjoin) return { ok: true, value: { kind: "exported", sha: tip, line: spec + " written to files, still on the board" } };

    return await removeExportedPlan(check, view, ports, now);
  } catch {
    return { ok: false, reason: "export interrupted, reconcile local files and origin before retrying" };
  }
}

async function removeExportedPlan(check: Check & { standalone: boolean }, view: RecordView, ports: RecordPorts, now: Date): Promise<Result<ExportWritten>> {
  const { git, scope, deps, files, standalone } = check;
  const { projectDir: dir, actor, branch, spec, tip } = scope;
  const verifyLease = () => guard(check, "staged");
  const facts = sessionFactsOf(git, actor.ref, treeFolder(git, dir), actor.host);
  if (!facts || facts.who !== scope.who || facts.branch !== branch) return changed;
  const remove = withStamp(unjoinPlan(spec, view), () => facts, now);
  const result = await writeRecord(ports.port, (fresh) =>
    fresh.tip.kind === "at" && fresh.tip.sha === tip ? remove(fresh) : { refused: changed.reason },
  { validate: validateRecordDoc, boardSession: { ...deps.boardSession, verifyLease } });
  if (result.kind !== "landed") return { ok: false, reason: standalone
    ? "Unjoin not confirmed. Keep the banner and check origin for this plan and its session stamp before any further action."
    : "files exported with banner, verify origin before retrying unjoin" };
  if (standalone) return await finishStandalone(check, ports, result, now);
  const confirmed = readRecord(ports.read, { fetch: true, now });
  if (confirmed.kind !== "read" || !confirmed.live || confirmed.view.tip.kind !== "at" || confirmed.view.tip.sha !== result.tip ||
    specPaths(confirmed.view, spec).length || !verifyLease().ok) {
    return { ok: false, reason: "unjoin reported at " + result.tip + ", reconcile files and origin before removing the banner" };
  }
  apply(files, "staged", "after");
  return { ok: true, value: { kind: "unjoined", sha: result.tip, line: spec + " off the board. Commit and publish the exported files." } };
}
