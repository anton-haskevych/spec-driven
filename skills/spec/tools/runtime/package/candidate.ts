import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { isRecord } from "../../core/frontmatter";
import type { Result } from "../../core/result";
import { ALIASES, GUIDES, PERSONAS } from "./contents";
import { openingOf } from "../../context/overview";
import { importedFiles } from "./imports";

export interface CandidateAssets {
  root: string;
  version: string;
  revision: string;
}

// Only what no module imports. inspectCandidate finds the rest from the imports themselves.
const REQUIRED = [
  ...["spec", "codex", "commands/crew/coordinator-main", "sync/sender-main", "commands/document-main", "sync/look-main", "plan/upkeep-main",
    ...["spec-writes", "unsaved-work", "codex", "lesson-recall", "spec-file-check", "after-step", "hub-news"].map(name => `hooks/${name}`),
  ].map(name => `skills/spec/tools/${name}.ts`),
  ...ALIASES.keys(), ...GUIDES,
  ...PERSONAS.map(role => `agents/${role}.md`),
  ...["SKILL", "native-entry", "capabilities", "taxonomy", "principles", "archetypes", "crew-brief", "cloud-worker", "cloud-worker-code", "cloud-worker-without-code", "legacy-layout"].map(name => `skills/spec/${name}.md`),
  ...["crew/start", "crew/succession", "crew/rotation", "crew/one-spec", "crew/one-spec-start", "crew/one-spec-release", "crew/dead-ends", "crew/pr-moment", "crew/needs-you", "crew/notes", "crew/other-lines", "crew/cloud"].map(name => `skills/spec/references/${name}.md`),
  ...["worker", "start-phase", "without-code", "merge-back", "review-correction", "pr-gate", "specialists", "layout", "phases", "spin-off", "ledger", "writing", "templates", "send", "plan-changes"]
    .map(name => `skills/spec/references/${name}.md`),
  ...["board", "checks", "crew", "plans", "publication", "sessions", "worktrees"].map(name => `skills/spec/references/tools/${name}.md`),
  ...["spec-support", "phase-preflight", "persona-council", "explore-waves", "code-quality-review", "structural-principles", "proof-showcase", "widen-then-cut", "find-the-rot"].map(name => `skills/${name}/SKILL.md`),
  ...["code", "design", "rank"].map(name => `skills/persona-council/references/${name}.md`),
  "skills/proof-showcase/references/page-template.html", "skills/explore-waves/agents/openai.yaml", "skills/spec/scripts/spec-bump.sh",
  "hooks/hooks.json", "codex-hooks/hooks.json", ".codex-plugin/plugin.json", ".claude-plugin/plugin.json", ".claude-plugin/marketplace.json",
];

function packagedFiles(root: string): Set<string> {
  const files = new Set(REQUIRED);
  for (const pattern of ["skills/**/*", "agents/*.md"]) {
    for (const file of new Bun.Glob(pattern).scanSync({ cwd: root })) {
      if (!file.startsWith("skills/spec/tools/tests/")) files.add(file);
    }
  }
  return files;
}

function readPackaged(root: string, file: string): Buffer | undefined {
  const path = join(root, file);
  if (!lstatSync(path, { throwIfNoEntry: false })?.isFile() || realpathSync(path) !== path) return;
  const bytes = readFileSync(path);
  return bytes.toString().trim() ? bytes : undefined;
}

function fingerprint(root: string, version: string): Result<CandidateAssets> {
  const contents = new Map<string, Buffer>();
  const files = packagedFiles(root);
  for (const file of files) {
    const bytes = readPackaged(root, file);
    if (!bytes) return { ok: false, reason: `Missing or unsafe packaged file ${file}. Start a fresh session with the complete candidate.` };
    if (GUIDES.has(file) && !openingOf(bytes.toString())) return { ok: false, reason: `Invalid opening Overview in ${file}.` };
    contents.set(file, bytes);
    if (file.endsWith(".ts")) for (const imported of importedFiles(file, bytes.toString())) files.add(imported);
  }
  const hash = new Bun.CryptoHasher("sha256");
  for (const [file, bytes] of [...contents].sort(([a], [b]) => a < b ? -1 : 1)) {
    hash.update(`${file}\0${bytes.length}\0`);
    hash.update(bytes);
  }
  return { ok: true, value: { root, version, revision: `sha256:${hash.digest("hex")}` } };
}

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
    if (published[0].source !== "./" || ["hooks", "skills", "agents"].some(key => Object.hasOwn(plugin, key))) {
      return { ok: false, reason: "candidate discovery paths differ from the published layout" };
    }
    return fingerprint(root, manifest.version);
  } catch {
    return { ok: false, reason: "candidate assets missing or unreadable; start a fresh session with the complete candidate" };
  }
}
