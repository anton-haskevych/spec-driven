import { lstatSync, readFileSync, realpathSync } from "node:fs";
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

// Keep startup independent of command execution. The package test cuts each lazy import
// derived from Bun's graph so a new dependency cannot silently escape this inventory.
const RECOVERY = [
  "backlog/idea-intent", "cards/idea", "context/managed-pack",
  "claims/release-recovery", "plan/export-source", "publish/managed-handoff", "publish/managed-sync", "runtime/claude/managed-entry",
  "runtime/claude/active-capture", "runtime/claude/file-bindings", "runtime/claude/interactive", "runtime/claude/interactive-witness",
  "runtime/claude/pickup-authority-transcript",
  "runtime/resume-choice",
  ...["interactive-request-approval", "managed-terminal", "terminal-reconcile", "managed", "interactive-adapter",
    "interactive-pr", "selected-attempt", "selected-choice", "numbered-choice", "routing"].map(name => `launch/${name}`),
  "sessions/fresh-workspace", "trees/managed-branch", "trees/managed-effects", "trees/managed-state",
  ...["handoff-intent", "handoff-recovery", "managed-board", "managed-cards", "managed-completion", "managed-export",
    "managed-handoff", "managed-plan-edit", "managed-plan", "managed-pr-sync", "managed-progress", "managed-questions",
    "managed-sync"].map(name => `commands/${name}`),
  ...["handoff-history", "managed-edit-checks", "managed-edit", "native-claim-archive", "writer-drained",
    "writer-participation"].map(name => `runtime/${name}`),
  ...["active-capture", "active-turn", "active-observation", "completed-claude-file", "completed-files", "completed-handoff", "cycle-entry", "cycle-readers", "drained-transition",
    "entry-recovery", "entry-success", "file-progress", "host-restart", "installed-cycle", "installed-restart",
    "installed-selection", "managed-edit", "managed-end", "managed-entry-claim", "managed-entry-intent", "managed-entry",
    "managed-target-native", "managed-target",
    "held-receiver", "interactive-receiver", "interactive-receiver-history", "launch-witness", "launch", "terminal-proof", "interactive-port", "interactive-terminal",
    "native-execute-entry", "native-rebind", "paired-operations-scope", "paired-operations", "peer-selection-proof",
    "peer-selection", "pre-send-recovery", "shared-cycle", "shared-handoff-scope", "shared-handoff", "shared-request", "sync-entry-intent",
    "sync-entry", "workspace-entry", "writer-host", "writer-instance", "writer-pair", "writer-selection"]
    .map(name => `runtime/codex/${name}`),
].map(name => `skills/spec/tools/${name}.ts`);

const REQUIRED = new Set([
  ...[...ALIASES].flatMap(([alias, mode]) => [alias, `skills/spec/${mode}.md`]),
  ...PERSONAS.map((role) => `agents/${role}.md`),
  "skills/spec/crew-brief.md", "skills/spec/legacy-layout.md", "skills/spec-support/SKILL.md",
  "skills/persona-council/references/design.md", "skills/persona-council/references/rank.md",
  "skills/spec/native-review.md", "skills/code-quality-review/SKILL.md", "skills/structural-principles/SKILL.md",
  "skills/spec/tools/runtime/codex/personas.ts", "skills/spec/tools/runtime/codex/review-commit.ts",
  "hooks/hooks.json", "codex-hooks/hooks.json",
  ...["spec-writes", "unsaved-work", "lesson-recall", "plan-changed", "spec-file-check", "context-budget",
    "codex", "codex-scope", "codex-patch"].map((name) => `skills/spec/tools/hooks/${name}.ts`),
  "skills/spec/principles.md", "skills/phase-preflight/SKILL.md", "skills/persona-council/SKILL.md", "skills/persona-council/references/code.md",
  "skills/explore-waves/SKILL.md", "skills/explore-waves/agents/openai.yaml",
  ".codex-plugin/plugin.json", ".claude-plugin/plugin.json", ".claude-plugin/marketplace.json", "scripts/version.ts",
  "skills/spec/SKILL.md", "skills/spec/native-entry.md", "skills/spec/installed-local-cycle.md", "skills/spec/capabilities.md", "skills/spec/taxonomy.md",
  "skills/spec/scripts/spec-bump.sh", "skills/spec/archetypes.md",
  "skills/spec/tools/runtime/planning.ts", "skills/spec/tools/context/planning.ts",
  "skills/spec/tools/codex.ts", "skills/spec/tools/spec.ts", "skills/spec/tools/dispatch.ts", "skills/spec/tools/runtime/pilot-workspace.ts", "skills/spec/tools/runtime/writer-protection.ts",
  "skills/spec/tools/runtime/legacy-writer.ts", "skills/spec/tools/runtime/codex/record-status.ts",
  "skills/spec/tools/runtime/codex/page-summary.ts",
  ...["invocation", "entry", "ordinary-planning", "ordinary-crew", "ordinary-context", "ordinary-work", "ordinary-review",
    "native-crew", "worker-start-native", "candidate", "probe", "probe-rpc", "transport", "scan", "decode", "pickup", "pickup-native", "pickup-state"].map((name) => `skills/spec/tools/runtime/codex/${name}.ts`),
]);

export function requiredCandidateFiles() {
  return new Set([...REQUIRED, ...RECOVERY]);
}

function fingerprint(root: string, version: string, paths: Set<string>): Result<CandidateAssets> {
  const hash = new Bun.CryptoHasher("sha256");
  for (const file of [...paths].sort()) {
    const path = join(root, file);
    const missing = { ok: false, reason: `candidate assets missing or unreadable: ${file}` } as const;
    if (REQUIRED.has(file)) {
      const info = lstatSync(path, { throwIfNoEntry: false });
      if (!info || (!info.isFile() && !info.isSymbolicLink())) return missing;
    }
    if (realpathSync(path) !== path) return { ok: false, reason: `candidate asset is linked outside its packaged path: ${file}` };
    const bytes = readFileSync(path);
    if (REQUIRED.has(file) && !bytes.toString().trim()) return missing;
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
    const paths = requiredCandidateFiles();
    for (const file of RECOVERY) {
      const path = join(root, file);
      const info = lstatSync(path, { throwIfNoEntry: false });
      if (!info?.isFile() || info.nlink !== 1 || !info.size || realpathSync(path) !== path) {
        return { ok: false, reason: `Missing or unsafe writer recovery asset ${file}. Start a fresh session with the complete candidate.` };
      }
    }
    for (const pattern of ["skills/**/*", "agents/*.md"]) {
      for (const file of new Bun.Glob(pattern).scanSync({ cwd: root })) {
        if (!file.startsWith("skills/spec/tools/tests/")) paths.add(file);
      }
    }
    return fingerprint(root, manifest.version, paths);
  } catch {
    return { ok: false, reason: "candidate assets missing or unreadable; start a fresh session with the complete candidate" };
  }
}
