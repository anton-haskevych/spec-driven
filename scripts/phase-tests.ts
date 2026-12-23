import { availableParallelism } from "node:os";
import { $ } from "bun";
import { indexSources } from "../skills/spec/tools/tests/real-git/debt-scan-imports";

type TestIndex = Pick<ReturnType<typeof indexSources>, "tests" | "reverse">;

export function phaseTests(changed: string[], { tests, reverse }: TestIndex) {
  const unit = (path: string) => tests.has(path) && !path.endsWith(".git.test.ts");
  const edited = changed.filter(unit);
  if (edited.length) return edited;

  const direct = new Set<string>();
  for (const path of changed) {
    for (const importer of reverse.get(path) ?? []) if (unit(importer)) direct.add(importer);
  }
  return [...direct].sort();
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
