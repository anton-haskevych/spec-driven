import { expect } from "bun:test";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Result } from "../core/result";
import type { liveSession } from "./factories";
import { cachedInstalledPath } from "./installed-commands";

interface HostFixture {
  cwd: string;
  home: string;
  bin: string;
  sessionId: string;
  sessionPath: string;
  session: ReturnType<typeof liveSession>;
  replies: Record<string, unknown>;
  alias: string;
  codexRoot: string;
}

export async function checkHostRestart({ cwd, home, bin, sessionId, sessionPath, session, replies, alias, codexRoot }: HostFixture, mode: "host" | "activate" = "host") {
  const path = cachedInstalledPath(bin);
  const floor = join(cwd, ".git/spec-board/writer-floor.json");
  const lock = join(cwd, ".git/spec-board/workspace.lock");
  const module = join(codexRoot, "skills/spec/tools/runtime/codex/host-restart.ts");
  const skill = { type: "skill", name: "spec-driven:spec-execute", path: alias };
  const request = { type: "text", text: "Enable both writers after a restart." };
  const first = { type: "userMessage", id: "request", content: [skill, request] };
  const question = { type: "agentMessage", id: "question", phase: "final_answer", text: "" };
  const answer = { type: "text", text: "Yes, activate", textElements: [] };
  const message = { type: "userMessage", id: "answer", content: [answer] };
  const original = { id: "skill", status: "completed", items: [first, question] };
  const current = { id: "answer", status: "inProgress", items: [message] };
  const thread = {
    id: sessionId, cwd, updatedAt: 1794225600, status: { type: "active", activeFlags: [] },
    threadSource: "user", parentThreadId: null, forkedFromId: null, source: "vscode",
  };
  let changeUnderLock = false;
  let changed = false;

  async function invoke(stage: "prepare" | "confirm") {
    const turns = stage === "prepare" ? [{ ...original, status: "inProgress", items: [first] }] : [original, current];
    Object.defineProperty(replies, "thread/read", { configurable: true, get() {
      if (changeUnderLock && existsSync(lock)) {
        changed = true;
        answer.text = "Wait";
      }
      return { thread: { ...thread, turns } };
    } });
    replies["thread/turns/list"] = { data: turns.map(({ id, status }) => ({ id, status })).reverse(), nextCursor: null };
    const script = "const host = await import(process.argv[1]); console.log(JSON.stringify(await host." + stage + "HostRestart()));";
    const child = Bun.spawn([process.execPath, "-e", script, module], {
      cwd, stdout: "pipe", stderr: "pipe", timeout: 25_000, env: {
        HOME: home, TMPDIR: home, PATH: path, CODEX_THREAD_ID: sessionId,
        GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_NAME: "fixture", GIT_AUTHOR_EMAIL: "fixture@example.com",
      },
    });
    const [out, error, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
    expect(code, error + out).toBe(0);
    expect(existsSync(lock)).toBeFalse();
    const result: Result<string> = JSON.parse(out);
    return result;
  }

  const proposal = await invoke("prepare");
  if (!proposal.ok) throw Error(proposal.reason);
  expect(proposal.value).toContain(cwd);
  expect(proposal.value).toContain("Yes, activate");
  expect(existsSync(floor)).toBeFalse();
  question.text = proposal.value;

  async function refused() {
    const result = await invoke("confirm");
    expect(result.ok).toBeFalse();
    expect(existsSync(floor)).toBeFalse();
    if (!result.ok) return result.reason;
  }
  // Recovery needs a real two-turn activation. The dedicated host case owns
  // the refused replies, concurrent change and replay after activation.
  if (mode === "host") {
    answer.text = "Yes, activate only after I check";
    expect(await refused()).toContain("No exact confirmation");
    answer.text = "Yes, activate";
    message.content.push(answer);
    await refused();
    message.content.pop();
    original.id = "another-skill";
    expect(await refused()).toContain("evidence changed");
    original.id = "skill";
    question.text = "May I do something else?";
    expect(await refused()).toContain("evidence changed");
    question.text = proposal.value;
    writeFileSync(sessionPath, JSON.stringify(session));
    await refused();
    rmSync(sessionPath);
    changeUnderLock = true;
    await refused();
    expect(changed).toBeTrue();
    changeUnderLock = false;
    answer.text = "Yes, activate";
  }

  const approved = await invoke("confirm");
  if (!approved.ok) throw Error(approved.reason);
  const saved = readFileSync(floor, "utf8");
  expect(JSON.parse(saved).generation).toBe(approved.value);
  expect(saved).not.toContain(answer.text);
  expect(saved).not.toContain(request.text);
  if (mode === "host") {
    expect((await invoke("confirm")).ok).toBeFalse();
    expect(readFileSync(floor, "utf8")).toBe(saved);
  }
}
