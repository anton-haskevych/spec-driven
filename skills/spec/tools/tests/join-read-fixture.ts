import { expect } from "bun:test";
import { unlinkSync } from "node:fs";
import { join } from "node:path";
import type { JoinDeps } from "../commands/join";
import { isolatedAsyncRunner, isolatedRunner, type WorkingCopy } from "./git-repo";
import { SPEC, specFiles, type PhaseSpec } from "./join-fixtures";
import { RECORD_REF } from "../record/layout";
import { SETTINGS_FILE } from "../playbook/settings";

export const BOARD_ON = "---\ndocs: main\nboard:\n  record: on\n---\n";
export const SPEC_DIR = `docs/specs/${SPEC}`;
export const PHASES: PhaseSpec[] = [
  { id: "1", done: true, tasks: [["One", true]] },
  { id: "2", tasks: ["Alpha", "Beta"] },
];

export function writeSpec(copy: WorkingCopy, settings: string, phases: readonly PhaseSpec[] = PHASES): void {
  copy.write(SETTINGS_FILE, settings);
  copy.write(`${SPEC_DIR}/CLAUDE.md`, "---\nstatus: active\n---\n# Spec\n");
  for (const [path, text] of specFiles(phases)) copy.write(`${SPEC_DIR}/${path}`, text);
}

export function mergedEdits(repo: WorkingCopy, tree: WorkingCopy) {
  const beforeSpec = repo.git("rev-parse", "HEAD^");
  writeSpec(tree, BOARD_ON, [PHASES[0]!, { id: "2", tasks: [["Alpha", true], "Beta"] }]);
  tree.commitAll("tick Alpha");
  repo.git("merge", "--ff-only", "feat/pr-a");
  writeSpec(repo, BOARD_ON);
  repo.commitAll("reopen Alpha");
  repo.git("push", "-q", "origin", "main");
  repo.git("switch", "--detach", beforeSpec);
  repo.write("docs/specs/other/CLAUDE.md", "unrelated");
  writeSpec(tree, BOARD_ON, [PHASES[0]!, { id: "2", tasks: [["Beta — 2026-11-11", true], ["Alpha", true]] }]);
  tree.write("nested/keep", "");
  tree.git("mv", "docs", join("nested", "docs"));
}

export async function checkAmbiguousCopies(repo: WorkingCopy, tree: WorkingCopy, run: () => Promise<string>) {
  const refs = () => repo.git("ls-remote", "origin", "main", RECORD_REF);
  const original = refs();
  const marker = SPEC_DIR + "/CLAUDE.md";
  tree.write(marker, "# Duplicate");
  expect(await run()).toContain("refused");
  expect(refs()).toBe(original);
  unlinkSync(join(tree.dir, marker));
  unlinkSync(join(tree.dir, "nested", marker));
  expect(await run()).toContain("refused");
  expect(refs()).toBe(original);
  tree.write("nested/" + marker, "# Moved");
}

export function traceJoinReads(deps: JoinDeps) {
  const calls: string[] = [];
  const wide: string[] = [];
  function observe(argv: readonly string[]) {
    calls.push(argv.join(" "));
    if (!argv.includes("status") && !argv.includes("diff")) return;
    const paths = argv.slice(argv.indexOf("--") + 1);
    if (paths.length && paths.every(p => [SPEC_DIR, "nested/" + SPEC_DIR].some(root => p === ":(top,literal)" + root))) return;
    wide.push(argv.join(" "));
    return { code: 1, stdout: "", stderr: "unrelated status or diff" };
  }
  const traced: JoinDeps = { ...deps,
    runner: { run: (argv, options) => observe(argv) ?? isolatedRunner.run(argv, options) },
    asyncRunner: { run: async (argv, options) => observe(argv) ?? isolatedAsyncRunner.run(argv, options) },
  };
  return { traced, calls, wide };
}
