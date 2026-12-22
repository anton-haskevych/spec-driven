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

if (import.meta.main) {
  const base = process.env.VERIFY_BASE || (await $`git merge-base HEAD origin/main`.quiet().nothrow()).text().trim() || "HEAD";
  const diff = await $`git diff --name-only -z ${base} -- skills`.quiet();
  const added = await $`git ls-files --others --exclude-standard -z -- skills`.quiet();
  const changed = (diff.text() + added.text()).split("\0").filter(Boolean);
  const files = phaseTests(changed, indexSources(process.cwd()));
  if (!files.length) {
    console.log("No matching unit tests. Running project gate and settings smoke tests.");
    files.push("skills/spec/tools/tests/playbook.test.ts", "skills/spec/tools/tests/settings.test.ts");
  }
  await $`bun test --parallel=6 --bail ${files.map(path => "./" + path)}`;
}
