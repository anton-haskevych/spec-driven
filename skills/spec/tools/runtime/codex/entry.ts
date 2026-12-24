import { join } from "node:path";
import { readTextIfExists } from "../../core/files";
import { personaBindings } from "./personas";

const SPEC_WRITING = new Set(["idea", "prep", "create", "review", "update"]);
const WITH_REVIEWERS = new Set(["prep", "review"]);
// Their answer is the whole report.
const REPORTS = new Set(["status", "list"]);

// The answer to a bare request. Claude has just loaded the instructions, with the taxonomy filled in. Here they are named,
// and the reviewers with their files.
export function withInstructions(said: string, { mode, asked, project, root }: { mode: string; asked: string; project: string; root: string }): string {
  if (said && (REPORTS.has(mode) || asked.startsWith("--"))) return said;
  const skill = join(root, "skills/spec");
  const reviewers = WITH_REVIEWERS.has(mode) ? personaBindings(project, root, mode === "review") : undefined;
  if (reviewers && !reviewers.ok) throw Error(reviewers.reason);
  return [
    mode === "route" ? `Follow ${skill}/SKILL.md → Routing.` : `Workflow: ${mode}. Follow ${skill}/${mode}.md.`,
    said,
    SPEC_WRITING.has(mode) ? taxonomy(project, skill) : "",
    reviewers?.value ?? "",
  ].filter(Boolean).join("\n\n");
}

function taxonomy(project: string, skill: string): string {
  return [
    "## Taxonomy", readTextIfExists(join(skill, "taxonomy.md")) ?? "",
    readTextIfExists(join(project, ".claude/taxonomy.md")) ?? "No project taxonomy found — use free-form area/domain values.",
  ].join("\n");
}
