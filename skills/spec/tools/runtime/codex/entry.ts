import { join } from "node:path";
import { readTextIfExists } from "../../core/files";
import { personaBindings } from "../personas";
import { withWorkflow } from "../../context/overview";

const SPEC_WRITING = new Set(["card", "idea", "prep", "create", "review", "update"]);
const WITH_REVIEWERS = new Set(["prep", "review"]);
// The modes whose guide arrives here in Claude's words, with the skill each one calls.
const CALLED_SKILL: Record<string, string | undefined> = { prep: "explore-waves", create: undefined, review: "persona-council" };

// The answer to a bare request. Claude has just loaded the instructions, with the taxonomy filled in. Here they are named,
// and the reviewers with their files.
export function withInstructions(said: string, { mode, project, root }: { mode: string; project: string; root: string }): string {
  const skill = join(root, "skills/spec");
  const reviewers = WITH_REVIEWERS.has(mode) ? personaBindings({ project, root, host: "codex" }, mode === "review") : undefined;
  if (reviewers && !reviewers.ok) throw Error(reviewers.reason);
  return [
    mode === "route" ? `Follow ${skill}/SKILL.md → Routing.\n\n${said}` : withWorkflow(said, skill, mode),
    SPEC_WRITING.has(mode) ? taxonomy(project, skill) : "",
    mode in CALLED_SKILL ? commandsHere(root, CALLED_SKILL[mode]) : "",
    reviewers?.value ?? "",
  ].filter(Boolean).join("\n\n");
}

function commandsHere(root: string, skill: string | undefined): string {
  return [
    "### The guide's commands in Codex",
    `- \`bun \${CLAUDE_SKILL_DIR}/tools/spec.ts X\` → \`bun ${root}/skills/spec/tools/codex.ts X\``,
    `- \`bash \${CLAUDE_SKILL_DIR}/scripts/X\` → \`bash ${root}/skills/spec/scripts/X\``,
    ...(skill ? [`- \`spec-driven:${skill}\` → read ${root}/skills/${skill}/SKILL.md and follow it here`] : []),
  ].join("\n");
}

function taxonomy(project: string, skill: string): string {
  return [
    "## Taxonomy", readTextIfExists(join(skill, "taxonomy.md")) ?? "",
    readTextIfExists(join(project, ".claude/taxonomy.md")) ?? "No project taxonomy found — use free-form area/domain values.",
  ].join("\n");
}
