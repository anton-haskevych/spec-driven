import { readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { isRecord } from "../../core/frontmatter";
import type { Result } from "../../core/result";
import { ALIASES } from "./invocation";
import { PERSONAS } from "./personas";

export interface CandidateAssets {
  root: string;
  version: string;
  revision: string;
}

const REQUIRED = [
  ...ALIASES.keys(),
  ...PERSONAS.map((role) => `agents/${role}.md`),
  "skills/spec/review.md", "skills/spec/native-review.md", "skills/code-quality-review/SKILL.md",
  "skills/spec/tools/runtime/codex/personas.ts", "skills/spec/tools/runtime/codex/review-commit.ts",
  "hooks/hooks.json", "codex-hooks/hooks.json",
  ...["spec-writes", "unsaved-work", "lesson-recall", "plan-changed", "spec-file-check", "context-budget",
    "codex", "codex-scope", "codex-patch"].map((name) => `skills/spec/tools/hooks/${name}.ts`),
  "skills/spec/principles.md", "skills/phase-preflight/SKILL.md", "skills/persona-council/SKILL.md", "skills/persona-council/references/code.md",
  "skills/explore-waves/SKILL.md", "skills/explore-waves/agents/openai.yaml",
  ".codex-plugin/plugin.json", ".claude-plugin/plugin.json", ".claude-plugin/marketplace.json", "scripts/version.py",
  "skills/spec/SKILL.md", "skills/spec/native-entry.md", "skills/spec/installed-local-cycle.md", "skills/spec/capabilities.md", "skills/spec/taxonomy.md",
  "skills/spec/execute.md", "skills/spec/resume.md", "skills/spec/update.md", "skills/spec/handoff.md", "skills/spec/status.md",
  "skills/spec/scripts/spec-bump.sh",
  "skills/spec/idea.md", "skills/spec/prep.md", "skills/spec/create.md", "skills/spec/archetypes.md",
  "skills/spec/tools/runtime/planning.ts", "skills/spec/tools/context/planning.ts",
  "skills/spec/tools/codex.ts", "skills/spec/tools/spec.ts", "skills/spec/tools/runtime/pilot-workspace.ts", "skills/spec/tools/runtime/writer-protection.ts",
  "skills/spec/tools/runtime/legacy-writer.ts",
  ...["invocation", "entry", "candidate", "probe", "probe-rpc", "transport", "scan", "decode", "pickup", "pickup-native", "pickup-state"].map((name) => `skills/spec/tools/runtime/codex/${name}.ts`),
];

export function inspectCandidate(path: string): Result<CandidateAssets> {
  try {
    const root = realpathSync(path);
    const manifest: unknown = JSON.parse(readFileSync(join(root, ".codex-plugin/plugin.json"), "utf8"));
    if (!isRecord(manifest) || manifest.name !== "spec-driven" || manifest.skills !== "./skills/"
      || manifest.hooks !== "./codex-hooks/hooks.json" || typeof manifest.version !== "string" || !manifest.version) {
      return { ok: false, reason: "invalid native candidate manifest" };
    }
    const plugin: unknown = JSON.parse(readFileSync(join(root, ".claude-plugin/plugin.json"), "utf8"));
    const marketplace: unknown = JSON.parse(readFileSync(join(root, ".claude-plugin/marketplace.json"), "utf8"));
    const published = isRecord(marketplace) && Array.isArray(marketplace.plugins)
      ? marketplace.plugins.filter((item) => isRecord(item) && item.name === manifest.name) : [];
    if (!isRecord(plugin) || plugin.name !== manifest.name || plugin.version !== manifest.version
      || published.length !== 1 || published[0].version !== manifest.version) {
      return { ok: false, reason: "candidate plugin and marketplace versions disagree" };
    }
    const paths = new Set(REQUIRED);
    for (const pattern of ["skills/**/*", "agents/*.md"]) {
      for (const file of new Bun.Glob(pattern).scanSync({ cwd: root })) {
        if (!file.startsWith("skills/spec/tools/tests/")) paths.add(file);
      }
    }
    const hash = new Bun.CryptoHasher("sha256");
    for (const file of [...paths].sort()) {
      const path = join(root, file);
      if (realpathSync(path) !== path) return { ok: false, reason: `candidate asset is linked outside its packaged path: ${file}` };
      const bytes = readFileSync(path);
      hash.update(`${file}\0${bytes.length}\0`);
      hash.update(bytes);
    }
    return { ok: true, value: { root, version: manifest.version, revision: `sha256:${hash.digest("hex")}` } };
  } catch {
    return { ok: false, reason: "candidate assets missing or unreadable; start a fresh session with the complete candidate" };
  }
}
