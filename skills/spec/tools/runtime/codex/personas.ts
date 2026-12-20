import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { join, relative } from "node:path";
import { isRecord, parseFrontmatter } from "../../core/frontmatter";
import type { Result } from "../../core/result";

export const REVIEWERS = ["principal-engineer", "integration-architect", "adversarial-tester", "code-quality-reviewer", "prior-art-reviewer"] as const;
export const PERSONAS = [...REVIEWERS, "debugger", "deep-research-analyst"] as const;

export function selectedPersona(project: string, root: string, role: string, host: "codex" | "claude" = "codex") {
  const native = join(project, ".codex/agents", role + ".toml");
  const markdown = join(project, ".claude/agents", role + ".md");
  const overrides = host === "claude" ? [markdown] : [native, markdown];
  const file = overrides.find((path) => lstatSync(path, { throwIfNoEntry: false })) ?? join(root, "agents", role + ".md");
  if (realpathSync(file) !== file || !lstatSync(file).isFile()) throw Error(file);
  const text = readFileSync(file, "utf8");
  if (file === native) {
    const data = Bun.TOML.parse(text);
    if (!isRecord(data) || (data.name !== undefined && data.name !== role)
      || typeof data.developer_instructions !== "string" || !data.developer_instructions.trim()) throw Error(file);
  } else {
    const parsed = parseFrontmatter(text);
    if (parsed.kind === "invalid" || !parsed.body.trim() || (parsed.kind === "ok" && parsed.data.name !== undefined && parsed.data.name !== role)) throw Error(file);
  }
  return { file, local: relative(file === native || file === markdown ? project : root, file) };
}

export function matchesPersonaPath(project: string, root: string, role: string, declared: string, host: "codex" | "claude" = "codex"): boolean {
  try {
    const { file, local } = selectedPersona(project, root, role, host);
    return declared === file || declared === local;
  } catch {
    return false;
  }
}

export function personaBindings(project: string, root: string, review: boolean): Result<string> {
  const rows = ["### Native delegates", "Use independent read-only agents. Load only the named persona body or TOML developer_instructions. Inherit model and permissions."];
  if (review) rows.push("Run the whole-spec persona council first. Verify, resolve forks and apply its changes before launching the following five independent reviewers. Use available slots in parallel and fill each freed slot until all five have reported. Pass applicable user guidance and relevant context to each.");
  for (const role of review ? REVIEWERS : PERSONAS) {
    try {
      rows.push(`- ${role} → ${selectedPersona(project, root, role).file}`);
    } catch {
      const reason = `Cannot verify ${role} instructions. Check the project override and candidate. No silent substitution.`;
      if (review) return { ok: false, reason };
      rows.push(`- ${reason}`);
    }
  }
  if (review) rows.push("Report each missing result or concurrency limit. Never infer a clean verdict from silence.");
  return { ok: true, value: rows.join("\n") };
}
