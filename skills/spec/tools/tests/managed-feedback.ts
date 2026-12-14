import { expect } from "bun:test";
import { existsSync, readFileSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { claimRef } from "../claims/remote-payload";
import { hookDir } from "../hooks/codex-scope";
import { claimPath } from "./claims-managed-fixture";
import { nativeThread } from "./codex-fixture";
import type { TestRepo } from "./git-repo";
import type { nativeHandoffChecks } from "./native-handoff";

type Host = Parameters<typeof nativeHandoffChecks>[1];
const file = "docs/specs/alpha/ledger/feedback.md";
const lesson = "docs/specs/_ledger/feedback.md";

export function seedFeedback(repo: TestRepo) {
  repo.write(lesson, "---\nkind: gotcha\npaths: [src/**]\nseen-in: [alpha]\n---\n# Use the checkout tests\n");
}

async function invoke(host: Host, event: "PreToolUse" | "PostToolUse", detail: Record<string, unknown> = {}, phase = "1") {
  const { cwd, home, root, bin, sessionId } = host;
  const patch = event === "PreToolUse" ? "*** Update File: src/alpha.ts\n@@\n-old\n+new" : "*** Add File: " + file + "\n+body";
  const input = { session_id: sessionId, cwd, hook_event_name: event, tool_name: "apply_patch",
    tool_input: { command: "*** Begin Patch\n" + patch + "\n*** End Patch" }, ...detail };
  const script = "const api = await import(process.argv[1]);const value = await api.managedEditFeedback({spec:'alpha',phase:process.argv[2]},"
    + "JSON.parse(await Bun.stdin.text())); if (value) console.log(value)";
  const child = Bun.spawn([process.execPath, "-e", script, join(root, "skills/spec/tools/hooks/managed-feedback.ts"), phase], {
    cwd, stdin: Buffer.from(JSON.stringify(input)), stdout: "pipe", stderr: "pipe", timeout: 45_000, env: {
      HOME: home, TMPDIR: home, PATH: bin + ":" + process.env.PATH, CODEX_THREAD_ID: sessionId,
      GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_ALLOW_PROTOCOL: "file",
      GIT_AUTHOR_NAME: "spec-tests", GIT_AUTHOR_EMAIL: "spec-tests@example.com",
      GIT_COMMITTER_NAME: "spec-tests", GIT_COMMITTER_EMAIL: "spec-tests@example.com",
    },
  });
  const [out, errors, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  expect(code, errors + out).toBe(0);
  expect(existsSync(join(cwd, ".git/spec-board/workspace.lock"))).toBeFalse();
  expect(existsSync(join(hookDir(sessionId, home), "scope.json"))).toBeFalse();
  return out.trim();
}

export async function silentOrientation(host: Host) {
  expect(await invoke(host, "PreToolUse")).toBe("");
}

export async function managedFeedbackChecks(repo: TestRepo, host: Host, entry: string) {
  const { cwd, replies, sessionId } = host;
  const refs = () => repo.git("ls-remote", "origin");
  const receipts = () => [entry, entry + ".installed", entry + ".success", join(cwd, claimPath), join(cwd, ".git/spec-board/writer-floor.json")]
    .map(path => readFileSync(path, "utf8"));
  const published = refs();
  const state = receipts();
  const feedback = await invoke(host, "PreToolUse", { turn_id: host.current.id });
  expect(feedback).toContain("Use the checkout tests");
  expect(await invoke(host, "PreToolUse")).toBe("");
  repo.write(file, "No metadata.\n");
  try {
    const result = await invoke(host, "PostToolUse");
    expect(JSON.parse(result)).toEqual({ hookSpecificOutput: {
      hookEventName: "PostToolUse", additionalContext: expect.stringContaining("no frontmatter"),
    } });
    expect(readFileSync(join(cwd, file), "utf8")).toBe("No metadata.\n");
    expect(await invoke(host, "PostToolUse", { turn_id: "unrelated" })).toBe("");
    const remote = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
    const ref = claimRef("alpha", "1");
    const sha = remote("rev-parse", ref);
    remote("update-ref", "-d", ref, sha);
    expect(await invoke(host, "PostToolUse")).toBe("");
    remote("update-ref", ref, sha, "");
    const turn = { id: "chat", status: "inProgress",
      items: [{ type: "userMessage", id: "message", content: [{ type: "text", text: "Hello" }] }] };
    Object.defineProperty(replies, "thread/read", { configurable: true, value: {
      thread: { ...nativeThread(sessionId, cwd).thread, status: { type: "active", activeFlags: [] }, turns: [turn] },
    } });
    replies["thread/turns/list"] = { data: [turn], nextCursor: null };
    expect(await invoke(host, "PostToolUse")).toBe("");
  } finally { unlinkSync(join(cwd, file)); }
  expect(receipts()).toEqual(state);
  expect(refs()).toBe(published);
  expect(repo.git("status", "--porcelain")).toBe("");
}

export async function selectedFeedback(host: Host, phase: string) {
  const event = { turn_id: host.current.id };
  expect(await invoke(host, "PreToolUse", event, phase)).toContain("Use the checkout tests");
}
