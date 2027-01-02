import { availableParallelism } from "node:os";
import { $ } from "bun";
import { isInstruction, references } from "../skills/spec/tools/tests/instructions";
import { indexSources } from "../skills/spec/tools/tests/real-git/debt-scan-imports";

type TestIndex = Pick<ReturnType<typeof indexSources>, "tests" | "reverse">;

export function focusedTests(changed: string[], { tests, reverse }: TestIndex) {
  const unit = (path: string) => tests.has(path) && !path.endsWith(".git.test.ts");
  const edited = changed.filter(unit);
  const guides = changed.filter(isInstruction);
  if (edited.length && !guides.length) return edited;
  const selected = new Set(edited);
  if (!edited.length) {
    for (const path of changed) {
      for (const importer of reverse.get(path) ?? []) if (unit(importer)) selected.add(importer);
    }
  }
  for (const path of guides) {
    for (const check of instructionChecks(path)) selected.add(`skills/spec/tools/tests/${check}.test.ts`);
  }
  return [...selected].sort();
}

function instructionChecks(path: string) {
  const checks = ["commands-table", "skill-wiring", "workflow-parity"];
  if (references.match(path)) checks.push("codex-candidate");
  if (/\/(oversee-crew|execute|start-phase|merge-back|worker|handoff|babysit|pr-gate)\.md$|\/references\/crew\//.test(path)) checks.push("crew-one-spec-wiring");
  if (/\/oversee-crew\.md$|\/references\/crew\//.test(path)) checks.push("crew-delivery");
  if (/\/babysit\.md$/.test(path)) checks.push("babysit-delivery");
  if (/^skills\/spec\/[^/]+\.md$|\/(send|phases|specialists)\.md$/.test(path)) checks.push("procedure-coverage");
  if (/\/(cloud-worker[\w-]*|principles)\.md$/.test(path)) checks.push("cloud-brief");
  if (/\/(oversee-crew|rotation)\.md$/.test(path)) checks.push("crew-rotation-due");
  if (/\/(oversee-crew|cloud)\.md$/.test(path)) checks.push("cloud-arrivals");
  if (/\/(SKILL|review|prep|create|handoff|card|send)\.md$/.test(path)) checks.push("skill-send-wiring");
  if (/\/(SKILL|native-entry)\.md$/.test(path)) checks.push("native-guidance", "skill-hook-wiring");
  if (/\/(execute|start-phase|resume|native-entry)\.md$/.test(path)) checks.push("skill-startup");
  if (/\/(SKILL|prep|create|handoff|review|card|update|resume|babysit|ledger)\.md$/.test(path)) checks.push("skill-close-wiring");
  return checks;
}

const TESTS = "skills/spec/tools/tests/";
const ARCHITECTURE = ["runtime-boundaries", "module-boundaries", "lint-boundaries", "one-way-out", "who-asks-git", "host-decisions",
  "contributor-checks", "contributor-hooks", "phase-tests",
  "packaged-imports", "workflow-parity", "crew-one-spec-wiring", "revision-hosts", "revision-review", "close-board", "cloud-batch", "real-git-allowlist"];

// Tests that broke unseen: they don't import what changed, or another edited test took their place.
const ALSO: readonly (readonly [RegExp, readonly string[]])[] = [
  [/^knip\.jsonc$|\/runtime\/package\/candidate\.ts$/, ["codex-recovery-assets"]],
  [/\/commands\/context\.ts$/, ["context-inference", "context-pickup"]],
  [/\/core\/land-on-main\.ts$/, ["published-coverage"]],
];

export function phaseTests(changed: string[], index: TestIndex) {
  const selected = focusedTests(changed, index);
  if (!selected.length) selected.push(TESTS + "playbook.test.ts", TESTS + "settings.test.ts");
  const also = ALSO.filter(([path]) => changed.some(file => path.test(file))).flatMap(([, names]) => names);
  const mandatory = [...ARCHITECTURE, ...also].map(name => TESTS + name + ".test.ts");
  const simulator = [...index.tests].filter(path => path.startsWith(TESTS + "simulator/"));
  return [...new Set([...mandatory, ...simulator, ...selected])];
}

if (import.meta.main) {
  const base = process.env.VERIFY_BASE || (await $`git merge-base HEAD origin/main`.quiet().nothrow()).text().trim() || "HEAD";
  const diff = await $`git diff --name-only -z ${base} -- skills knip.jsonc`.quiet();
  const added = await $`git ls-files --others --exclude-standard -z -- skills`.quiet();
  const changed = (diff.text() + added.text()).split("\0").filter(Boolean);
  const all = phaseTests(changed, indexSources(process.cwd()));
  // More than the machine has cores only makes each test slower, up to its time limit.
  await $`bun test --parallel=${Math.min(6, availableParallelism())} --bail ${all.map(path => "./" + path)}`;
}
