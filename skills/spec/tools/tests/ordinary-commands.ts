import { expect } from "bun:test";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { WorkingCopy } from "./git-repo";
import type { packagedFixture } from "./packaged-entry-fixture";

export async function ordinaryCommands(repo: WorkingCopy, f: ReturnType<typeof packagedFixture>) {
  const { cli, root, revision } = f;
  const own = "01ab1234-1234-7123-a123-123456789abc";
  const { bin, env, methods } = f.fixtureDaemon(own, undefined, "active");
  const block = join(bin, "unexpected-claude");
  writeFileSync(join(bin, "claude"), '#!/bin/sh\ntouch "' + block + '"\nexit 99\n', { mode: 0o755 });
  const before = repo.git("status", "--porcelain");
  const invoke = (name: string, text: string, ...args: string[]) => cli([
    "--skill", join(root, "skills", name, "SKILL.md"), "--request", text,
    ...(args.length ? ["--revision", revision, "--", ...args] : []),
  ], env);
  async function call(name: string, text: string, ...tail: string[]) {
    const result = await invoke(name, text, ...tail);
    expect(result.code, result.stdout + result.stderr).toBe(0);
    return result.stdout;
  }

  const first = await call("spec-resume", "checkout");
  expect(first).toContain('mode="resume"');
  expect(first).toContain("Next chunk: Phase 2");
  expect(first).not.toContain("Picked: Phase");
  expect(await call("spec", "resume checkout")).toContain("Next chunk: Phase 2");
  expect(await call("spec-status", "checkout")).toContain("1 of 2 done");
  expect(await call("spec-list", "")).toContain("checkout");
  expect(methods).toEqual([]);
  expect(repo.git("status", "--porcelain")).toBe(before);
  expect((await invoke("spec-resume", "checkout", "claim", "take", "checkout", "2")).code).toBe(1);
  expect((await invoke("spec-resume", "checkout", "context", "execute", "checkout", "2")).code).toBe(1);
  expect(existsSync(join(repo.dir, ".git/spec-board/claims"))).toBeFalse();

  expect(await call("spec-execute", "checkout")).toContain("Picked: Phase 2");
  expect(await call("spec", "execute checkout 2")).toContain("Picked: Phase 2");
  for (const mode of ["update", "handoff", "review", "babysit"]) {
    const result = await call("spec-" + mode, mode === "babysit" ? "checkout default hold" : "checkout");
    expect(result).toContain("mode=\"" + mode + "\"");
    if (mode === "review") expect(result).toContain("principal-engineer");
  }
  expect((await invoke("spec-update", "checkout", "phase", "tick", "another", "2", "2.1")).code).toBe(1);
  expect((await invoke("spec-babysit", "checkout default hold", "pr", "merge", "12")).code).toBe(1);
  expect((await invoke("spec-execute", "checkout 2", "launch", "review", "checkout")).code).toBe(1);
  expect(repo.git("status", "--porcelain")).toBe(before);
  repo.commitAll("Original plan");
  repo.git("push", "origin", "HEAD:main");
  const execute = (...args: string[]) => call("spec-execute", "checkout 2", ...args);
  expect(await execute("claim", "take", "checkout", "2")).toContain("claim: took");
  const note = join(bin, "note.md");
  writeFileSync(note, "Check receipt totals next.");
  expect(await call("spec-update", "checkout", "phase", "tick", "checkout", "2", "#1")).toContain("ticked");
  await call("spec-handoff", "checkout", "phase", "note", "checkout", "2", "--file", note);
  expect(await call("spec-handoff", "checkout", "claim", "release", "checkout", "2")).toContain("claim: released");
  expect(await call("spec-resume", "checkout")).toContain("Check receipt totals next.");
  expect(existsSync(block)).toBeFalse();
}
