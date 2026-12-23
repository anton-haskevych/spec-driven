import { readFileSync, realpathSync, statSync } from "node:fs";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { resolveSpec } from "../core/spec-folders";
import type { parseDoctorFiles } from "../doctor/file-selectors";
import { formatIssues, type Issue } from "../doctor/issue";
import type { Runner } from "../core/run";
import { createFileChecker } from "../doctor/file-check";

type Selection = NonNullable<ReturnType<typeof parseDoctorFiles>>;
type Result = { path: string; issues: Issue[]; refusal?: string };

const unavailable = "file/check evidence unavailable; validation refused";
const outside = "--file requires a path inside the named spec, relative to its directory";

function escaped(base: string, file: string) {
  const local = relative(base, file);
  return local === ".." || local.startsWith(`..${sep}`) || isAbsolute(local);
}

function inspect(dir: string, path: string, check: ReturnType<typeof createFileChecker>, batch: boolean): Result {
  const refuse = (refusal: string) => ({ path, issues: [], refusal });
  const target = resolve(dir, path);
  if (batch && (isAbsolute(path) || escaped(dir, target))) return refuse(outside);
  try {
    const file = realpathSync(target);
    if (isAbsolute(path) || escaped(realpathSync(dir), file)) return refuse(outside);
    if (!statSync(file).isFile()) return refuse("--file requires an existing file");
    return { path, issues: check(file, readFileSync(file, "utf8")) };
  } catch (cause) {
    if (batch && cause instanceof Error && "code" in cause) {
      if (cause.code === "ENOENT") return refuse("missing file or broken link");
      if (cause.code === "EACCES" || cause.code === "EPERM") return refuse("file is unreadable");
    }
    return refuse(unavailable);
  }
}

function summary(results: Result[], batch: boolean) {
  const unit = results.length === 1 ? "1 file" : results.length + " files";
  let errors = 0, warnings = 0;
  for (const { issues, refusal } of results) {
    if (refusal) errors++;
    for (const issue of issues) {
      if (issue.severity === "error") errors++;
      else warnings++;
    }
  }
  if (!errors && !warnings) return `doctor: clean (${unit})`;
  return `doctor: ${errors} errors, ${warnings} warnings` + (batch ? ` (${unit})` : "");
}

export function doctorFileReport(projectDir: string, selection: Selection, runner: Runner): string {
  const spec = resolveSpec(projectDir, selection.spec);
  if (typeof spec === "string") return `doctor: ${spec}`;
  const project = realpathSync(projectDir);
  const check = createFileChecker(project, runner);
  const results = selection.paths.map(path => inspect(spec.dir, path, check, selection.batch));
  const first = results[0];
  if (!selection.batch && first) {
    if (first.refusal) return "doctor: " + first.refusal;
    return [summary(results, false), formatIssues(first.issues, project)].filter(Boolean).join("\n");
  }
  const rows = results.map(({ path, issues, refusal }) => {
    if (refusal) return `${path}: error  ${refusal}`;
    return issues.length ? `${path}:\n${formatIssues(issues, project)}` : `${path}: clean`;
  });
  return [summary(results, true), ...rows].join("\n");
}
