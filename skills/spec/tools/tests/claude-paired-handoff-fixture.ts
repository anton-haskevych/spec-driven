import { expect } from "bun:test";
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { claimRef } from "../claims/remote-payload";
import { SETTINGS_FILE } from "../playbook/settings";
import { RECORD_REF } from "../record/layout";
import type { TestRepo } from "./git-repo";
import { copyCandidateFiles } from "./packaged-entry-fixture";

export function pairedHandoffFixture(repo: TestRepo, scenario: string) {
  const home = realpathSync(repo.root);
  const root = join(home, "candidate");
  const bin = join(home, "bin");
  mkdirSync(bin);
  writeFileSync(join(bin, "gh"), "#!/bin/sh\necho 'no pull requests found' >&2\nexit 1\n", { mode: 0o755 });
  for (const dir of [root, join(home, "peer-package")]) {
    mkdirSync(dir);
    copyCandidateFiles(dir);
  }
  const generation = crypto.randomUUID();
  async function invoke(step: "resume" | "file-note" | "handoff" | "publish" | "reconcile") {
    const tools = join(root, "skills/spec/tools");
    const child = Bun.spawn([process.execPath, "--preload", join(tools, "tests/claude-paired-handoff-child.ts"),
      join(tools, "spec.ts"), "context", "-"], {
      cwd: realpathSync(repo.dir), stdin: Buffer.from((step === "resume" ? step : "handoff") + " checkout phase 4\n"),
      stdout: "pipe", stderr: "pipe", timeout: 140_000, env: {
        HOME: home, TMPDIR: home, PATH: bin + ":" + process.env.PATH, GIT_CONFIG_GLOBAL: "/dev/null",
        GIT_CONFIG_NOSYSTEM: "1", GIT_ALLOW_PROTOCOL: "file",
        GIT_AUTHOR_NAME: "spec-tests", GIT_AUTHOR_EMAIL: "fixture@example.com",
        GIT_COMMITTER_NAME: "spec-tests", GIT_COMMITTER_EMAIL: "fixture@example.com",
        FIXTURE_STEP: step, FIXTURE_GENERATION: generation, FIXTURE_SCENARIO: scenario,
      },
    });
    const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
    expect(code, out + err).toBe(0);
    expect(out).toContain(step + " verified");
  }

  return { bin, invoke };
}

export async function checkClaudePairedHandoff(repo: TestRepo, scenario: "main" | "branch" | "interrupt") {
  const { invoke } = pairedHandoffFixture(repo, scenario);
  const docs = scenario === "branch" ? "branch" : "main";
  const branch = "feat/checkout";
  const path = "docs/specs/checkout/in-flight/phase-4.md";
  const original = "Continue the fourth phase.";
  repo.write(SETTINGS_FILE, "---\ndocs: " + docs + "\nboard:\n  record: on\n---\n");
  repo.write(path, original);
  repo.commitAll("plan");
  repo.git("push", "-q", "origin", "main");
  repo.git("checkout", "-q", "-b", branch);
  repo.write("src/checkout.ts", "export {};");
  repo.commitAll("start");
  repo.git("push", "-q", "origin", branch);

  const refs = () => repo.git("ls-remote", "origin");
  const remote = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
  const mirror = join(repo.dir, ".git/spec-board/claims/checkout#4.json");
  const claim = claimRef("checkout", "4");
  await invoke("resume");
  const before = refs();
  const bytes = readFileSync(mirror, "utf8");
  expect(before).toContain(claim);
  repo.write("src/checkout.ts", "export const done = true;");
  repo.commitAll("finish checkout");
  await invoke("file-note");
  expect(repo.git("status", "--porcelain")).toBe("M " + path);
  expect(refs()).toBe(before);
  repo.commitAll("handoff note");
  const head = repo.git("rev-parse", "HEAD");
  if (scenario === "interrupt") {
    writeFileSync(join(repo.origin, "hooks/pre-receive"), "#!/bin/sh\ncat > rejected-refs\nexit 1\n", { mode: 0o755 });
  }
  await invoke("handoff");
  expect(repo.git("status", "--porcelain")).toBe("");
  expect(repo.git("rev-parse", "HEAD")).toBe(head);
  if (scenario === "interrupt") {
    const rejected = readFileSync(join(repo.origin, "rejected-refs"), "utf8");
    expect(rejected).toContain(head + " refs/heads/" + branch);
    expect(rejected).toContain("refs/heads/main");
    expect(refs()).toBe(before);
    expect(readFileSync(mirror, "utf8")).toBe(bytes);
    return;
  }
  expect(remote("rev-parse", branch)).toBe(head);
  expect(remote("show", branch + ":" + path)).toBe("Checkout complete. Verify the tests.");
  expect(remote("show", "main:" + path)).toBe(docs === "main" ? "Checkout complete. Verify the tests." : original);
  expect(remote("ls-tree", "main", "--", "src/checkout.ts")).toBe("");
  expect(refs()).not.toContain(claim);
  expect(existsSync(mirror)).toBeFalse();
  if (docs === "main") expect(remote("ls-tree", RECORD_REF, "--", "sessions/")).toBe("");
  const { checkClaudeFileRecovery } = await import("./claude-file-recovery");
  await checkClaudeFileRecovery(repo, docs);
}
