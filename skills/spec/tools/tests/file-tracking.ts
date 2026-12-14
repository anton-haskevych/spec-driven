import { expect } from "bun:test";
import { existsSync, mkdirSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Runner } from "../core/run";
import type { TestRepo, WorkingCopy } from "./git-repo";
import { nativeThread } from "./codex-fixture";

export type Motion = "status" | "cwd" | "occupant";

export function trackingReads(cwd: string, home: string, replies: Record<string, unknown>, id: string, motion: Motion) {
  const state = join(cwd, ".git/spec-board");
  const sender = replies["thread/read"];
  const peer = nativeThread("unrelated", home).thread;
  const methods = new Set<string>();
  let reads = 0;
  const waiting = () => existsSync(state) && readdirSync(state).some(name => name.endsWith(".json.handoff"))
    && !existsSync(join(state, "handoff-intents"));
  replies["thread/loaded/list"] = { data: [id, peer.id], nextCursor: null };
  replies["thread/read"] = ({ threadId }: { threadId: string }) => {
    if (threadId === id) return sender;
    if (threadId !== peer.id) throw Error("unknown fixture thread");
    if (waiting()) reads++;
    const status = motion === "status" && reads % 2 === 1 ? { type: "active", activeFlags: [] } : peer.status;
    const path = reads <= 1 || motion === "status" ? home : motion === "cwd" ? join(home, "bin") : cwd;
    return { thread: { ...peer, cwd: path, status } };
  };
  return {
    observed(method: string) {
      if (waiting()) methods.add(method);
    },
    verify() {
      expect(reads).toBeGreaterThanOrEqual(2);
      if (motion === "occupant") {
        expect(waiting()).toBeTrue();
        expect(methods.size).toBe(0);
        expect(existsSync(join(state, "workspace.lock"))).toBeFalse();
      } else {
        expect([...methods].sort()).toEqual(["plugin/installed", "skills/list"]);
        expect(existsSync(join(home, "claude-after-marker"))).toBeTrue();
      }
    },
  };
}

export function trackingPilot(repo: TestRepo, motion: Motion, runner: Runner) {
  const qa = join(realpathSync(repo.dir), ".git/integration-checks/five-file-main-00000000/qa");
  const dir = join(qa, "pilot");
  const origin = join(qa, "origin.git");
  const branch = "feat/alpha";
  const email = "proof@example.invalid";
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const git = (...args: string[]) => {
    const result = runner.run(["/bin/sh", "-c", 'umask 077; exec git "$@"', "file-tracking", ...args], {
      cwd: dir, env: { GIT_ALLOW_PROTOCOL: "file", GIT_AUTHOR_EMAIL: email, GIT_COMMITTER_EMAIL: email },
    });
    if (result.code) throw Error(result.stderr);
    return result.stdout.trim();
  };
  const pilot: WorkingCopy = {
    dir, git,
    write(path, text) {
      const file = join(dir, path);
      mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
      writeFileSync(file, text, { mode: 0o600 });
    },
    commitAll(message) {
      git("add", "-A");
      git("commit", "-qm", message);
    },
  };
  git("init", "--bare", "-q", "-b", "main", origin);
  git("init", "-q", "-b", "main", dir);
  git("remote", "add", "origin", origin);
  git("config", "--local", "user.name", "spec-tests");
  git("config", "--local", "user.email", email);
  pilot.write("docs/specs/_playbook/settings.md", "---\ndocs: main\nboard:\n  record: on\n---\n");
  pilot.write("docs/specs/alpha/CLAUDE.md", "---\nowner: spec-tests\n---\n");
  pilot.write("docs/specs/alpha/progress.md", "- [ ] Phase 1 — Work (phases/phase-1.md)\n");
  pilot.write("docs/specs/alpha/phases/phase-1.md", "# Phase 1\n");
  pilot.write("docs/specs/alpha/in-flight/phase-1.md", "Continue here.\n");
  git("add", "docs");
  git("commit", "-qm", "plan");
  git("push", "-qu", "origin", "main");
  git("remote", "set-head", "origin", "main");
  git("switch", "-qc", branch);
  pilot.write("src/alpha.ts", "code\n");
  git("add", "src/alpha.ts");
  git("commit", "-qm", "work");
  git("push", "-qu", "origin", branch);
  expect(git("rev-list", "--count", "HEAD")).toBe("2");
  expect(git("rev-parse", "HEAD^")).toBe(git("rev-parse", "origin/main"));
  expect(git("symbolic-ref", "refs/remotes/origin/HEAD")).toBe("refs/remotes/origin/main");
  for (const ref of ["main", branch])
    expect(git("rev-parse", "--abbrev-ref", ref + "@{upstream}")).toBe("origin/" + ref);
  expect(git("status", "--porcelain")).toBe("");
  return { pilot, branch, qa, motion };
}
