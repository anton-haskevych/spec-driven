import { join } from "node:path";
import { readTextIfExists } from "../../core/files";
import { personaBindings } from "../personas";
import { deliverCrew } from "../../context/crew-delivery";
import { deliverExecution } from "../../context/execute-delivery";
import { withWorkflow, type Workflow } from "../../context/overview";

const SPEC_WRITING = new Set(["card", "idea", "prep", "create", "review", "update"]);
const CODE_SKILLS = ["explore-waves", "phase-preflight", "persona-council"];
const WITH_REVIEWERS = new Set(["prep", "review"]);
// The modes whose guide arrives here in Claude's words, with the skills each one calls.
const CALLED_SKILLS: Record<string, readonly string[]> = { prep: ["explore-waves"], create: [], review: ["persona-council"], };

// The answer to a bare request. Claude has just loaded the instructions, with the taxonomy filled in. Here they are named,
// and the reviewers with their files.
export function withInstructions(said: string, { mode, project, root, workflow }: { mode: string; project: string; root: string; workflow?: Workflow }): string {
  const skill = join(root, "skills/spec");
  const reviewers = WITH_REVIEWERS.has(mode) ? personaBindings({ project, root, host: "codex" }, mode === "review") : undefined;
  if (reviewers && !reviewers.ok) throw Error(reviewers.reason);
  const execution = workflow && procedureFor(skill, root, workflow);
  const called = CALLED_SKILLS[mode];
  return [
    mode === "route" ? `Follow ${skill}/SKILL.md → Routing.\n\n${said}` : withWorkflow(said, skill, mode, execution),
    SPEC_WRITING.has(mode) ? taxonomy(project, skill) : "",
    mode === "babysit" ? commandsHere(root, [], HELD_REQUEST) : called ? commandsHere(root, called) : "",
    reviewers?.value ?? "",
  ].filter(Boolean).join("\n\n");
}

function procedureFor(skill: string, root: string, workflow: Workflow): string {
  if ("crew" in workflow) return deliverCrew(skill, workflow, { host: commandsHere(root, ["persona-council"]) });
  return deliverExecution(skill, workflow, { host: commandsHere(root, workflow.job.work === "code" ? CODE_SKILLS : []) }).front;
}

// A merge sees the hold only in the request, so a babysitter types it with every command.
const HELD_REQUEST = 'spec "<your request, word for word>" [<revision>] -- ';

function commandsHere(root: string, skills: readonly string[], request = ""): string {
  return [
    "### The guide's commands in Codex",
    `- \`bun \${CLAUDE_SKILL_DIR}/tools/spec.ts X\` → \`bun ${root}/skills/spec/tools/codex.ts ${request}X\``,
    `- \`bash \${CLAUDE_SKILL_DIR}/scripts/X\` → \`bash ${root}/skills/spec/scripts/X\``,
    ...skills.map(name => `- \`spec-driven:${name}\` → read ${root}/skills/${name}/SKILL.md and follow it here`),
  ].join("\n");
}

function taxonomy(project: string, skill: string): string {
  return [
    "## Taxonomy", readTextIfExists(join(skill, "taxonomy.md")) ?? "",
    readTextIfExists(join(project, ".claude/taxonomy.md")) ?? "No project taxonomy found — use free-form area/domain values.",
  ].join("\n");
}
