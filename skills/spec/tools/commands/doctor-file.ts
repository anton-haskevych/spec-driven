import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { resolveSpec } from "../core/spec-folders";
import type { parseDoctorFiles } from "../doctor/file-selectors";
import { formatIssues, type Issue } from "../doctor/issue";
import type { Runner } from "../core/run";
import { createFileChecker } from "../doctor/file-check";

type Selection = NonNullable<ReturnType<typeof parseDoctorFiles>>;
type Result = { path: string; issues: Issue[]; refusal?: string };

function outsideOf(base: string, file: string) {
  const local = relative(base, file);
  return local === ".." || local.startsWith(`..${sep}`) || isAbsolute(local);
}

// A path starts at the spec's folder. One from the project's root or a full one is read too: that is how editors and Git name files.
function locate(project: string, dir: string, path: string) {
  const inSpec = resolve(dir, path);
  return existsSync(inSpec) ? inSpec : resolve(project, path);
}

function inspect(project: string, dir: string, path: string, check: ReturnType<typeof createFileChecker>): Result {
  const refuse = (refusal: string) => ({ path, issues: [], refusal });
  const folder = relative(project, dir);
  try {
    const file = realpathSync(locate(project, dir, path));
    if (outsideOf(realpathSync(dir), file)) return refuse(`${path} is not inside ${folder}/`);
    if (!statSync(file).isFile()) return refuse(`${path} is not a file. Name an existing file in ${folder}/`);
    return { path, issues: check(file, readFileSync(file, "utf8")) };
  } catch (cause) {
    const code = cause instanceof Error && "code" in cause ? cause.code : undefined;
    if (code === "ENOENT" || code === "ENOTDIR") return refuse(`${path} is missing or a broken link. Paths start at ${folder}/, like phases/phase-1.md. Correct it and run this again`);
    if (code === "EACCES" || code === "EPERM") return refuse(`${path} is unreadable`);
    return refuse(`${path} could not be checked: ${cause instanceof Error ? cause.message : String(cause)}`);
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
  const results = selection.paths.map(path => inspect(project, realpathSync(spec.dir), path, check));
  const first = results[0];
  if (!selection.batch && first) {
    if (first.refusal) return "doctor: " + first.refusal;
    return [summary(results, false), formatIssues(first.issues, project)].filter(Boolean).join("\n");
  }
  const rows = results.map(({ path, issues, refusal }) => {
    if (refusal) return `error  ${refusal}`;
    return issues.length ? `${path}:\n${formatIssues(issues, project)}` : `${path}: clean`;
  });
  return [summary(results, true), ...rows].join("\n");
}
