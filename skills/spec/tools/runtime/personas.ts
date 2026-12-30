import { lstatSync, readFileSync, realpathSync, statSync } from "node:fs";
import { join } from "node:path";
import { isRecord, parseFrontmatter } from "../core/frontmatter";
import type { Result } from "../core/result";
import { PERSONAS, REVIEWERS } from "./package/contents";

export type PersonaHost = "codex" | "claude";
export interface PersonaPlace { project: string; root: string; host: PersonaHost }

const HOW_TO_CALL: Record<PersonaHost, string> = {
  codex: "Use independent read-only agents. Load only the named persona body or TOML developer_instructions. Inherit model and permissions.",
  claude: "Set `subagent_type` on each Agent call to the name given here.",
};

function selectedPersona({ project, root, host }: PersonaPlace, role: string) {
  const native = join(project, ".codex/agents", role + ".toml");
  const markdown = join(project, ".claude/agents", role + ".md");
  const overrides = host === "claude" ? [markdown] : [native, markdown];
  const override = overrides.find((path) => lstatSync(path, { throwIfNoEntry: false }));
  const file = override ?? join(root, "agents", role + ".md");
  // Claude itself follows a link to its agents. A Codex helper is handed the path.
  if (host === "codex" ? realpathSync(file) !== file || !lstatSync(file).isFile() : !statSync(file).isFile()) throw Error(file);
  const text = readFileSync(file, "utf8");
  if (file === native ? !isNativePersona(text, role) : !isMarkdownPersona(text, role, host)) throw Error(file);
  return { file, isOverride: override !== undefined };
}

function isNativePersona(text: string, role: string): boolean {
  const data = Bun.TOML.parse(text);
  return isRecord(data) && (data.name === undefined || data.name === role)
    && typeof data.developer_instructions === "string" && !!data.developer_instructions.trim();
}

function isMarkdownPersona(text: string, role: string, host: PersonaHost): boolean {
  const parsed = parseFrontmatter(text);
  if (parsed.kind === "invalid" || !parsed.body.trim()) return false;
  const name = parsed.kind === "ok" ? parsed.data.name : undefined;
  return name === role || (name === undefined && host === "codex");
}

function callOf(place: PersonaPlace, role: string): string {
  const { file, isOverride } = selectedPersona(place, role);
  if (place.host === "codex") return file;
  return isOverride ? `${role} (this project's own, ${file})` : `spec-driven:${role}`;
}

export function personaBindings(place: PersonaPlace, review: boolean): Result<string> {
  const rows = [review ? "### Reviewers" : "### Native delegates", HOW_TO_CALL[place.host]];
  for (const role of review ? REVIEWERS : PERSONAS) {
    try {
      rows.push(`- ${role} → ${callOf(place, role)}`);
    } catch {
      const reason = `Cannot verify ${role} instructions. Check the project override and candidate. No silent substitution.`;
      if (review) return { ok: false, reason };
      rows.push(`- ${reason}`);
    }
  }
  return { ok: true, value: rows.join("\n") };
}

// A registration can bring in the project's newest overrides, so its answer ends with the reviewers as they are now.
export function withCurrentReviewers(said: string, [name, action, mode]: readonly string[], place: PersonaPlace): string {
  if (name !== "session" || action !== "register" || mode !== "review" || said.startsWith("usage:")) return said;
  const reviewers = personaBindings(place, true);
  return `${said}\n\n${reviewers.ok ? reviewers.value : `Stop before delegating, without registering again. ${reviewers.reason}`}`;
}
