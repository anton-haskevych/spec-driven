import { expect } from "bun:test";
import { mkdirSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { SETTINGS_FILE } from "../playbook/settings";
import { RECORD_REF } from "../record/layout";
import { claimRef } from "../claims/remote-payload";
import type { TestRepo } from "./git-repo";
import { copyCandidateFiles } from "./packaged-entry-fixture";

export async function checkClaudePairedConfirm(repo: TestRepo) {
  const home = realpathSync(repo.root);
  const root = join(home, "candidate");
  for (const dir of [root, join(home, "peer-package")]) {
    mkdirSync(dir);
    copyCandidateFiles(dir);
  }
  repo.write(SETTINGS_FILE, "---\ndocs: main\nboard:\n  record: on\n---\n");
  repo.write("docs/specs/checkout/in-flight/phase-4.md", "Continue the fourth phase.");
  repo.write(".gitignore", "docs/specs/checkout/in-flight.md\n");
  repo.commitAll("plan");
  repo.git("push", "-q", "origin", "main");
  repo.git("checkout", "-q", "-b", "feat/checkout");
  repo.write("src/checkout.ts", "export {};");
  repo.commitAll("work");
  repo.git("push", "-q", "origin", "feat/checkout");

  const main = join(root, "skills/spec/tools/spec.ts");
  const preload = join(root, "skills/spec/tools/tests/claude-paired-confirm-child.ts");
  const generation = crypto.randomUUID();
  async function invoke(step: "orient" | "confirm") {
    const child = Bun.spawn([process.execPath, "--preload", preload, main, "context", "-"], {
      cwd: realpathSync(repo.dir), stdin: Buffer.from("resume checkout phase 4\n"), stdout: "pipe", stderr: "pipe",
      timeout: 90_000, env: {
        HOME: home, TMPDIR: home, PATH: process.env.PATH, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1",
        GIT_AUTHOR_NAME: "spec-tests", GIT_AUTHOR_EMAIL: "fixture@example.com",
        GIT_COMMITTER_NAME: "spec-tests", GIT_COMMITTER_EMAIL: "fixture@example.com",
        FIXTURE_STEP: step, FIXTURE_GENERATION: generation,
      },
    });
    const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
    expect(code, out + err).toBe(0);
    expect(out).toContain(step + " verified");
  }

  const branches = () => repo.git("ls-remote", "--heads", "origin");
  const before = branches();
  const refs = () => repo.git("ls-remote", "--refs", "origin");
  const original = refs();
  await invoke("orient");
  expect(refs()).toBe(original);
  await invoke("confirm");
  expect(branches()).toBe(before);
  expect(refs().split("\n").map(row => row.split("\t")[1]).sort()).toEqual([
    "refs/heads/main", "refs/heads/feat/checkout", claimRef("checkout", "4"), RECORD_REF,
  ].sort());
  expect(repo.git("status", "--porcelain")).toBe("");
}
