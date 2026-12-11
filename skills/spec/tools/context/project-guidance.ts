import { join } from "node:path";

export function projectGuidance(specDir: string, exists: (path: string) => boolean): string {
  const scopes = ["."];
  for (const part of specDir.split("/").slice(0, -1)) scopes.push(join(scopes.at(-1)!, part));
  const guides = scopes.flatMap((dir) => {
    const agents = exists(join(dir, "AGENTS.override.md")) ? "AGENTS.override.md" : "AGENTS.md";
    return [agents, "CLAUDE.md", ".claude/CLAUDE.md", ".claude/rules"].map((file) => join(dir, file)).filter(exists);
  });
  return [
    "### Project guidance",
    ...(guides.length ? [`Read applicable guidance before work, from root to nearest scope: ${guides.map((file) => `\`${file}\``).join(", ")}.`] : []),
    `Spec: ${specDir}/CLAUDE.md · Ledger: ${specDir}/ledger/INDEX.md · Project lessons: docs/specs/_ledger/`,
    "Use project taxonomy and matching playbooks over plugin defaults. Keep project skills, ledgers and journals in place.",
  ].join("\n");
}
