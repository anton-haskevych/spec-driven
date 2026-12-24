import { systemRunner, type Runner } from "../core/run";
import { checkSpecs, type CheckOptions } from "../doctor/check";
import { parseDoctorFiles } from "../doctor/file-selectors";
import { formatIssues } from "../doctor/issue";
import { doctorFileReport } from "./doctor-file";

export const DOCTOR_USAGE = "doctor [<spec-name>] | doctor <spec-name> --file <path-relative-to-spec> [--file <path> …]";

export function doctorCommand(projectDir: string, args: readonly string[], runner: Runner = systemRunner): string {
  if (args.length <= 1) return doctorReport(projectDir, args[0], runner);
  const files = parseDoctorFiles(args);
  if (files) return doctorFileReport(projectDir, files, runner);
  return `usage: ${DOCTOR_USAGE}`;
}

export function doctorReport(projectDir: string, specName?: string, runner: Runner = systemRunner, options: CheckOptions = {}): string {
  const found = checkSpecs(projectDir, specName, runner, options);
  if (!found) return `doctor: no spec named ${specName} under docs/specs/ or */docs/specs/`;
  const { specs, inSpecs, inRepo, inProject } = found;
  const issues = specName ? [...inSpecs, ...inRepo] : [...inProject, ...inRepo, ...inSpecs];
  if (issues.length === 0) return `doctor: clean (${specs} spec${specs === 1 ? "" : "s"})`;

  const errors = issues.filter((issue) => issue.severity === "error").length;
  return `doctor: ${errors} errors, ${issues.length - errors} warnings\n${formatIssues(issues, projectDir)}`;
}
