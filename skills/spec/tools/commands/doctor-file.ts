import { realpathSync, statSync } from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { BACKLOG_DIR, CLOSED_DIR } from "../backlog/items";
import { readTextIfExists } from "../core/files";
import { checkBacklogItem } from "../doctor/backlog-item";
import { resolveSpec } from "../core/spec-folders";
import { formatIssues } from "../doctor/issue";
import type { Runner } from "../core/run";
import { issuesForWrittenFile } from "../hooks/spec-file-check";

export function ideaDoctor(root: string, slug: string): string {
  const files = ["", CLOSED_DIR].flatMap((folder) => {
    const file = join(root, BACKLOG_DIR, folder, slug + ".md");
    const text = readTextIfExists(file);
    return text === undefined ? [] : [{ file, text, closed: !!folder }];
  });
  const [item] = files;
  if (!item || files.length !== 1) return "doctor: expected one open or closed idea file";
  const issues = checkBacklogItem(item.file, item.text, item.closed);
  return issues.length ? formatIssues(issues, root) : "doctor: clean (1 idea)";
}

export function doctorFileReport(projectDir: string, specName: string, path: string, options: { runner?: Runner; readOnlyBoard?: boolean } = {}): string {
  const spec = resolveSpec(projectDir, specName);
  if (typeof spec === "string") return `doctor: ${spec}`;
  try {
    const file = realpathSync(resolve(spec.dir, path));
    const local = relative(realpathSync(spec.dir), file);
    if (isAbsolute(path) || local === ".." || local.startsWith(`..${sep}`) || isAbsolute(local)) {
      return "doctor: --file requires a path inside the named spec, relative to its directory";
    }
    if (!statSync(file).isFile()) return "doctor: --file requires an existing file";
    const project = realpathSync(projectDir);
    const issues = issuesForWrittenFile(file, project, options.runner, options.readOnlyBoard);
    if (issues.length === 0) return "doctor: clean (1 file)";
    const errors = issues.filter(({ severity }) => severity === "error").length;
    return `doctor: ${errors} errors, ${issues.length - errors} warnings\n${formatIssues(issues, project)}`;
  } catch {
    return "doctor: file/check evidence unavailable; validation refused";
  }
}
