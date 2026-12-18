import { join, relative } from "node:path";
import { applyEdits } from "../core/apply-edits";
import { readTextIfExists } from "../core/files";
import { gitAt } from "../core/git";
import { defaultBranch, type Runner } from "../core/run";
import type { Result } from "../core/result";
import { exportPointers, exportText } from "../plan/export-source";
import { resolveSpec } from "../core/spec-folders";
import { planBanner } from "../plan/banner";
import { hasPhaseLines, planExport, type ExportPlan } from "../plan/export";
import { frozenProgress } from "../plan/frozen-progress";
import type { RecordView } from "../record/view";
import { planWriteProblem, readPlansWith } from "../plan/read-plans";
import type { JoinedPlan } from "../plan/state-source";
import { recordPortsOf } from "../core/git-seams";
import { writeRecord, type RecordPlan, type StoreWrite } from "../record/write";
import type { RecordDeps } from "./record";

export const EXPORT_USAGE = "record export <spec> [--unjoin]";

export async function recordExport(projectDir: string, spec: string, unjoin: boolean, deps: RecordDeps): Promise<string> {
  const folder = resolveSpec(projectDir, spec);
  if (typeof folder === "string") return `export: ${folder}`;
  const git = gitAt(projectDir, deps.runner);
  const plans = readPlansWith(git, deps, { fetch: true, now: deps.now() });
  const problem = planWriteProblem(projectDir, plans, spec);
  if (problem) return `export: refused, nothing written. ${problem}`;
  const plan = plans.joined(spec);
  if (!plan || plans.record.kind !== "read") return `export: ${spec} is not on the board; its files already hold its plan`;
  const { view } = plans.record;
  if (plan.spec.preferredOrder?.length || plan.phases.some(p => p.retired || p.transferred || p.tasks.some(t => t.origin)))
    return "export: refused, nothing written. A file export would lose revision history.";
  if (unjoin) {
    if (!plans.record.live || plans.pending) return "export: refused, nothing written. Sync the board and pending changes before unjoining.";
    const invalid = specPaths(view, spec).find((path) => deps.validate(path, view.doc(path)).length > 0);
    if (invalid) return `export: refused, nothing written. Cannot safely unjoin ${invalid}.`;
  }
  const read = (pointer: string) => readTextIfExists(join(folder.dir, pointer));
  const exported = exportFiles(projectDir, folder.dir, plan, unjoin, deps.runner, read);
  if (exported.missing.length > 0) return `export: refused, nothing written. ${exported.missing.join(", ")} not in this tree; export from a tree that has every phase file.`;
  applyEdits({ kind: "ok", edits: exported.files.map(({ pointer, text }) => ({ file: join(folder.dir, pointer), text })) });
  const written = `export: ${spec} written to files (${countsOf(plan)})`;
  if (!unjoin) return `${written}; still on the board`;
  const port = recordPortsOf(git, deps)?.port;
  if (!port) return `${written}; still on the board: this repo has no origin`;
  const result = await writeRecord(port, unjoinPlan(spec, view), { validate: deps.validate, boardSession: deps.boardSession });
  if (result.kind !== "landed" && result.kind !== "unchanged") {
    const current = read("progress.md");
    const banner = current && planBanner(current, plan.spec.joinedAt.slice(0, 10));
    if (banner && banner.kind === "write") applyEdits({ kind: "ok", edits: [{ file: join(folder.dir, "progress.md"), text: banner.text }] });
  }
  return `${written}${unjoinPart(result)}`;
}

export type ExportTarget = { file: string; before: string; staged: string; after: string };

export function prepareExportFiles(dir: string, plan: JoinedPlan, unjoin: boolean, runner: Runner): Result<ExportTarget[]> {
  const folder = resolveSpec(dir, plan.spec.name);
  if (typeof folder === "string") return { ok: false, reason: folder };
  const source = new Map<string, string>();
  const pointers = exportPointers(plan);
  if (!pointers) return { ok: false, reason: "unsafe or duplicate export target" };
  for (const pointer of ["progress.md", ...pointers]) {
    const text = exportText(join(folder.dir, pointer));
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

export function exportFiles(projectDir: string, dir: string, plan: JoinedPlan, unjoin: boolean, runner: Runner, read: (pointer: string) => string | undefined): ExportPlan {
  const phases = plan.phases.flatMap((doc) => {
    const text = read(doc.file);
    return text === undefined ? [] : [{ pointer: doc.file, text }];
  });
  const progress = read("progress.md") ?? "";
  const frozen = hasPhaseLines(progress) ? undefined : frozenAtDefault(projectDir, join(dir, "progress.md"), runner);
  return planExport(plan, { progress, phases }, unjoin, frozen);
}

function frozenAtDefault(projectDir: string, file: string, runner: Runner): string | undefined {
  const branch = defaultBranch(projectDir, runner);
  return branch ? frozenProgress(gitAt(projectDir, runner), `origin/${branch}`, relative(projectDir, file)) : undefined;
}

export function specPaths(view: RecordView, spec: string): string[] {
  return view.paths().filter((path) => path.startsWith(`specs/${spec}/`));
}

export function unjoinPlan(spec: string, exported: RecordView): RecordPlan {
  const expected = specPaths(exported, spec);
  return (view) => {
    const paths = specPaths(view, spec);
    if (paths.length !== expected.length || expected.some((path) => view.version(path) !== exported.version(path))) {
      return { refused: `${spec} changed after export. Read the new plan and export again` };
    }
    return { ops: paths.map((path) => ({ op: "delete" as const, path })), message: `record: ${spec} off the board` };
  };
}

function unjoinPart(written: StoreWrite): string {
  if (written.kind === "landed" || written.kind === "unchanged") return "; off the board. Commit and publish these files: every tree reads them from now on";
  if (written.kind === "offline") return `; still on the board: can't reach origin (${written.reason}). Run it again when origin answers`;
  if (written.kind === "invalid") return `; still on the board: ${written.problems.join("; ")}`;
  if (written.kind === "conflict") return `; still on the board: ${written.path} changed meanwhile. Run it again`;
  return `; still on the board: ${written.reason}`;
}

function countsOf(plan: JoinedPlan): string {
  const tasks = plan.phases.reduce((sum, phase) => sum + phase.tasks.length, 0);
  return `${plan.phases.length} phases, ${tasks} tasks`;
}
