import { lstatSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { hostname } from "node:os";
import { join, relative } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { applyEdits } from "../core/apply-edits";
import type { Env } from "../core/env";
import { gitAt, runnerName, stateDir, type Git } from "../core/git";
import { recordPortsOf, type Seamed } from "../core/git-seams";
import { isOffered, UNKNOWN } from "../core/people";
import type { Result } from "../core/result";
import type { Runner } from "../core/run";
import { resolveSpec } from "../core/spec-folders";
import { planBanner } from "../plan/banner";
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
import { readActor, type SessionActor } from "../sessions/session-doc";
import { canStamp, withStamp } from "../sessions/stamp";
import { exportFiles, specPaths, unjoinPlan } from "./record-export";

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
}

type Written = { kind: "exported" | "unjoined"; sha: string; line: string };
type File = { file: string; before: string; staged: string; after: string };
const changed = { ok: false, reason: "export scope changed, reconcile files and board before retrying" } as const;

function safeText(file: string): string | undefined {
  const stat = lstatSync(file, { throwIfNoEntry: false });
  if (!stat?.isFile() || stat.nlink !== 1 || realpathSync(file) !== file) return;
  return readFileSync(file, "utf8");
}

function prepareExportFiles(dir: string, plan: JoinedPlan, unjoin: boolean, runner: Runner): Result<File[]> {
  const folder = resolveSpec(dir, plan.spec.name);
  if (typeof folder === "string") return { ok: false, reason: folder };
  const source = new Map<string, string>();
  for (const pointer of ["progress.md", ...plan.phases.map((p) => p.file)]) {
    if (source.has(pointer) || (pointer !== "progress.md" && !/^phases\/[A-Za-z0-9][A-Za-z0-9._-]*\.md$/.test(pointer))) {
      return { ok: false, reason: "unsafe or duplicate export target" };
    }
    const text = safeText(join(folder.dir, pointer));
    if (text === undefined) return { ok: false, reason: "missing or unsafe export target " + pointer };
    source.set(pointer, text);
  }
  const exported = exportFiles(dir, folder.dir, plan, unjoin, runner, (pointer) => source.get(pointer));
  const edits = new Map(exported.files.map(({ pointer, text }) => [pointer, text]));
  const files = [...source].map(([pointer, before]) => {
    const final = edits.get(pointer) ?? before;
    const banner = pointer === "progress.md" && planBanner(final, plan.spec.joinedAt.slice(0, 10));
    const staged = banner && banner.kind === "write" ? banner.text : final;
    return { file: join(folder.dir, pointer), before, staged, after: unjoin ? final : staged };
  });
  return { ok: true, value: files };
}

const taskFields: Record<keyof Task, true> = {
  id: true, text: true, done: true, evidence: true, gate: true, unpushed: true,
  doneAt: true, doneBy: true, doneBySession: true, doneIn: true,
};

function knownTask(task: Task): boolean {
  return !task.unpushed && Object.keys(task).every((key) => Object.hasOwn(taskFields, key)) &&
    isDeepStrictEqual(task.doneBySession, readActor(task.doneBySession));
}

function knownDocuments(view: RecordView, plan: JoinedPlan): boolean {
  const spec = plan.spec.name;
  const docs = new Map<string, unknown>([[specDocPath(spec), plan.spec]]);
  for (const phase of plan.phases) {
    if (phase.parks?.length || !phase.tasks.every(knownTask)) return false;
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

function guard(git: Git, scope: ExportScope, deps: ExportDeps, files: File[], stage: "before" | "staged"): Result<true> {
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
    files.some((entry) => safeText(entry.file) !== entry[stage])) return changed;
  return { ok: true, value: true };
}

function apply(files: File[], from: "before" | "staged", to: "staged" | "after"): void {
  applyEdits({ kind: "ok", edits: files.filter((entry) => entry[from] !== entry[to]).map((entry) => ({ file: entry.file, text: entry[to] })) });
}

export function previewExport(request: ExportRequest, view: RecordView,
  context: Pick<ExportScope, "projectDir" | "actor" | "who">, runner: Runner, now: Date): Result<{ scope: ExportScope; files: File[] }> {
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

export async function writeManagedExport(projectDir: string, input: ExportRequest, deps: ExportDeps): Promise<Result<Written>> {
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
    const initial = guard(git, scope, deps, files, "before");
    if (!initial.ok) return initial;
    const allowed = deps.authorizeExport(structuredClone(scope));
    if (!allowed.ok || allowed.value !== true) return { ok: false, reason: "export not authorized" };
    const current = ports.port.fetchTip();
    if (current.kind !== "at" || current.sha !== tip) return changed;
    const verified = guard(git, scope, deps, files, "before");
    if (!verified.ok) return verified;
    apply(files, "before", "staged");
    if (!unjoin) return { ok: true, value: { kind: "exported", sha: tip, line: spec + " written to files, still on the board" } };

    const verifyLease = () => guard(git, scope, deps, files, "staged");
    const facts = sessionFactsOf(git, actor.ref, treeFolder(git, dir), actor.host);
    if (!facts || facts.who !== scope.who || facts.branch !== branch) return changed;
    const remove = withStamp(unjoinPlan(spec, view), () => facts, now);
    const result = await writeRecord(ports.port, (fresh) =>
      fresh.tip.kind === "at" && fresh.tip.sha === tip ? remove(fresh) : { refused: changed.reason },
    { validate: validateRecordDoc, boardSession: { ...deps.boardSession, verifyLease } });
    if (result.kind !== "landed") return { ok: false, reason: "files exported with banner, verify origin before retrying unjoin" };
    const confirmed = readRecord(ports.read, { fetch: true, now });
    if (confirmed.kind !== "read" || !confirmed.live || confirmed.view.tip.kind !== "at" || confirmed.view.tip.sha !== result.tip ||
      specPaths(confirmed.view, spec).length || !verifyLease().ok) {
      return { ok: false, reason: "unjoin reported at " + result.tip + ", reconcile files and origin before removing the banner" };
    }
    apply(files, "staged", "after");
    return { ok: true, value: { kind: "unjoined", sha: result.tip, line: spec + " off the board. Commit and publish the exported files." } };
  } catch {
    return { ok: false, reason: "export interrupted, reconcile local files and origin before retrying" };
  }
}
