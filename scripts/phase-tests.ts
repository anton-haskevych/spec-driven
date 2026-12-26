import { availableParallelism } from "node:os";
import { $ } from "bun";
import { isInstruction, references } from "../skills/spec/tools/tests/instructions";
import { indexSources } from "../skills/spec/tools/tests/real-git/debt-scan-imports";

type TestIndex = Pick<ReturnType<typeof indexSources>, "tests" | "reverse">;

export function phaseTests(changed: string[], { tests, reverse }: TestIndex) {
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
  if (/\/(oversee-crew|execute|worker|handoff|babysit|pr-gate)\.md$|\/references\/crew\//.test(path)) checks.push("crew-one-spec-wiring");
  if (/\/(oversee-crew|rotation)\.md$/.test(path)) checks.push("crew-rotation-due");
  if (/\/(oversee-crew|cloud)\.md$/.test(path)) checks.push("cloud-arrivals");
  if (/\/(SKILL|review|prep|create|handoff|card|send)\.md$/.test(path)) checks.push("skill-send-wiring");
  if (/\/(SKILL|native-entry)\.md$/.test(path)) checks.push("native-guidance", "skill-hook-wiring");
  if (/\/(execute|resume|native-entry)\.md$/.test(path)) checks.push("skill-startup");
  if (/\/(SKILL|prep|create|handoff|review|card|update|resume|babysit|ledger)\.md$/.test(path)) checks.push("skill-close-wiring");
  return checks;
}

// A change anywhere can break a crew's rules, so these always run. Together they stay within 3 seconds.
const SIMULATOR = "skills/spec/tools/tests/simulator/";

if (import.meta.main) {
  const base = process.env.VERIFY_BASE || (await $`git merge-base HEAD origin/main`.quiet().nothrow()).text().trim() || "HEAD";
  const diff = await $`git diff --name-only -z ${base} -- skills`.quiet();
  const added = await $`git ls-files --others --exclude-standard -z -- skills`.quiet();
  const changed = (diff.text() + added.text()).split("\0").filter(Boolean);
  const index = indexSources(process.cwd());
  const files = phaseTests(changed, index);
  if (!files.length) {
    console.log("No matching unit tests. Running project gate and settings smoke tests.");
    files.push("skills/spec/tools/tests/playbook.test.ts", "skills/spec/tools/tests/settings.test.ts");
  }
  const all = new Set([...files, ...[...index.tests].filter((path) => path.startsWith(SIMULATOR))]);
  // More than the machine has cores only makes each test slower, up to its time limit.
  await $`bun test --parallel=${Math.min(6, availableParallelism())} --bail ${[...all].map(path => "./" + path)}`;
}
