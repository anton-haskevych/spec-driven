import { expect } from "bun:test";
import { cpSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { WorkingCopy } from "./git-repo";
import { cachedInstalledPath } from "./installed-commands";

interface Pair extends Pick<WorkingCopy, "git"> {
  cwd: string;
  home: string;
  bin: string;
  codexRoot: string;
  revision: string;
  version: string;
}

export async function checkPairedOperations({ home, bin, git, ...pair }: Pair) {
  const { cwd, codexRoot } = pair;
  const claudeRoot = join(home, "claude-candidate");
  cpSync(codexRoot, claudeRoot, { recursive: true });
  mkdirSync(join(home, ".claude/sessions"), { recursive: true });
  const trees = join(home, "trees");
  mkdirSync(trees);
  mkdirSync(join(cwd, ".git/spec-driven"), { recursive: true });
  writeFileSync(join(cwd, ".git/spec-driven/local.md"), "---\nworktrees:\n  root: " + JSON.stringify(trees) + "\n---\n");
  writeFileSync(join(bin, "gh"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  writeFileSync(join(bin, "ps"), '#!/bin/sh\necho "$4 Thu Oct  1 22:53:33 2026"\n', { mode: 0o755 });
  const path = join(trees, "checkout");
  const base = { url: git("remote", "get-url", "origin"), branch: "main", head: git("rev-parse", "HEAD") };
  const input = { ...pair, claudeRoot, path, base };
  const script = "const fixture = await import(process.argv[1]); await fixture.check(JSON.parse(process.argv[2]));";
  const child = Bun.spawn([process.execPath, "-e", script, join(codexRoot, "skills/spec/tools/tests/paired-operations-child.ts"), JSON.stringify(input)], {
    cwd, stdout: "pipe", stderr: "pipe", timeout: 90_000, env: {
      HOME: home, TMPDIR: home, PATH: cachedInstalledPath(bin), CODEX_THREAD_ID: "namesake",
      GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_NAME: "fixture", GIT_AUTHOR_EMAIL: "fixture@example.com",
      GIT_COMMITTER_NAME: "fixture", GIT_COMMITTER_EMAIL: "fixture@example.com",
    },
  });
  const [output, errors, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  expect(code, errors + output).toBe(0);
  expect(existsSync(path)).toBeFalse();
  expect(existsSync(join(cwd, ".git/spec-board/writer-floor.json"))).toBeFalse();
  expect(git("branch", "--list", "feat/checkout")).toBe("");
  expect(git("ls-remote", "--refs", "origin", "refs/spec-claims/*")).toBe("");
}
