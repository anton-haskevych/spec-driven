import { expect } from "bun:test";
import { mkdirSync, realpathSync, renameSync } from "node:fs";
import { join } from "node:path";
import type { TestRepo } from "./git-repo";
import { copyCandidateFiles } from "./packaged-entry-fixture";

export async function checkClaudePairedContext(repo: TestRepo, observations = false) {
  const home = realpathSync(repo.root);
  const root = join(home, "candidate");
  for (const dir of [root, join(home, "peer-package")]) {
    mkdirSync(dir);
    copyCandidateFiles(dir);
  }
  repo.write("docs/specs/checkout/in-flight/phase-4.md", "Continue the fourth phase.");
  repo.commitAll("plan");
  repo.git("push", "-q", "origin", "main");
  repo.addWorktree("peer", "feat/peer");
  repo.git("checkout", "-q", "-b", "feat/checkout");
  repo.write("src/checkout.ts", "export {};");
  repo.commitAll("work");
  repo.git("push", "-q", "origin", "feat/checkout");

  const main = join(root, "skills/spec/tools/spec.ts");
  const preload = join(root, "skills/spec/tools/tests/claude-paired-context-child.ts");
  async function invoke(paired = false) {
    const child = Bun.spawn([process.execPath, ...(paired ? ["--preload", preload] : []), main, "context", "-"], {
      cwd: realpathSync(repo.dir), stdin: Buffer.from(observations ? "status checkout\n" : "resume checkout phase 4\n"), stdout: "pipe", stderr: "pipe",
      timeout: 45_000, env: {
        HOME: home, TMPDIR: home, PATH: process.env.PATH, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1",
        GIT_AUTHOR_NAME: "spec-tests", GIT_AUTHOR_EMAIL: "fixture@example.com",
        GIT_COMMITTER_NAME: "spec-tests", GIT_COMMITTER_EMAIL: "fixture@example.com",
      },
    });
    const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
    return { code, output: out + err };
  }

  if (observations) {
    const result = await invoke(true);
    expect(result.code, result.output).toBe(0);
    expect(result.output).toContain("Workflow: paired-observation");
    expect(repo.git("status", "--porcelain")).toBe("");
    return;
  }
  const before = await invoke();
  expect(before.code, before.output).toBe(0);
  expect(before.output).toContain('<spec-pack spec="checkout" mode="resume">');
  expect(before.output).toContain("### Next chunk: Phase 2");
  expect(before.output).not.toContain("Stop after orientation");
  const paired = await invoke(true);
  expect(paired.code, paired.output).toBe(0);
  expect(paired.output).toContain("Stop after orientation");
  const after = await invoke();
  expect(after.code, after.output).toBe(1);
  expect(after.output).toContain("writer protection: repository requires a verified managed writer");
  expect(after.output).not.toContain("<spec-pack");
  const floor = join(repo.dir, ".git/spec-board/writer-floor.json");
  renameSync(floor, floor + ".saved");
  const missing = await invoke();
  expect(missing.code, missing.output).toBe(1);
  expect(missing.output).toContain("qualified claims remain");
  expect(missing.output).not.toContain("<spec-pack");
  expect(repo.git("status", "--porcelain")).toBe("");
}
