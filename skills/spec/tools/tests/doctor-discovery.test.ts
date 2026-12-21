import { expect, test } from "bun:test";
import { realpathSync } from "node:fs";
import { join } from "node:path";
import { ordinaryRequest } from "../runtime/codex/invocation";
import { ordinaryPlanning } from "../runtime/codex/ordinary-planning";
import { withWorkspaceLease } from "../workspaces/coordination";
import { fixtureObserver, nativeThread } from "./codex-fixture";
import { createContextFixture } from "./context-fixture";
import { gitStub } from "./stub-runner";

test("an author can inspect files under a competing lease but cannot apply a plan with missing peer evidence", async () => {
  const fixture = createContextFixture();
  const cwd = realpathSync(fixture.project);
  const runner = gitStub({ commonDir: join(cwd, ".git"), answers: [[["git", "remote"], { stdout: "" }]] });
  const assets = { root: cwd, version: "candidate", revision: "sha256:" + "a".repeat(64) };
  const calls: string[] = [];
  const author = { thread: { ...nativeThread("author", cwd).thread, status: { type: "active", activeFlags: [] } } };
  const observe = fixtureObserver({ author, peer: null }, calls);
  const invoke = (...args: string[]) => {
    calls.length = 0;
    const input = ordinaryRequest(["spec", "create checkout", assets.revision, "--", ...args], cwd);
    return ordinaryPlanning(input, "create", input.words, cwd, {
      assets, env: { CODEX_THREAD_ID: "author" }, runner, observe, now: () => "now",
    });
  };
  try {
    const held = await withWorkspaceLease(cwd, runner, async verify => {
      const result = await invoke("doctor", "checkout", "--file", "CLAUDE.md", "--file", "progress.md");
      if (!result.ok) throw Error(result.reason);
      expect(result.value).toContain("clean (2 files)");
      expect(calls.filter(method => method === "thread/read")).toHaveLength(1);
      expect(calls).not.toContain("thread/loaded/list");
      const write = await invoke("plan", "apply", "checkout", "--file", "draft.json");
      expect(!write.ok && write.reason).toContain("thread peer");
      expect(calls).toContain("thread/loaded/list");
      return verify();
    });
    expect(held.ok).toBeTrue();
    for (const args of [["checkout"], ["other", "--file", "CLAUDE.md"], ["checkout", "--file"]]) {
      await invoke("doctor", ...args);
      expect(calls).toContain("thread/loaded/list");
    }
  } finally { fixture.cleanup(); }
});
