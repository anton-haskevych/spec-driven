import { expect } from "bun:test";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { claimOriginKey } from "../claims/managed-store";
import { gitAt } from "../core/git";
import type { Result } from "../core/result";
import type { Runner } from "../core/run";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { legacyWriterRefusal } from "../runtime/legacy-writer";
import { CLAUDE_CODE_SOURCE } from "../sessions/own";
import type { WorkingCopy } from "./git-repo";
import type { checkHostRestart } from "./host-restart-fixture";

export async function checkNativeRebind(pilot: WorkingCopy, runner: Runner, host: Parameters<typeof checkHostRestart>[0]) {
  const { cwd, home, codexRoot, bin, sessionId, replies } = host;
  const state = join(cwd, ".git/spec-board");
  const floor = join(state, "writer-floor.json");
  const lock = join(state, "workspace.lock");
  const commandPath = join(codexRoot, "skills/spec/tools/codex.ts");
  pilot.commitAll("published baseline");
  pilot.git("push", "-q", "origin", "main");
  const remote = () => pilot.git("ls-remote", "--refs", "origin");
  const before = remote();
  const origin = claimOriginKey(gitAt(cwd, runner));
  if (!origin.ok || !origin.value) throw Error("missing fixture origin");
  const originKey = origin.value;
  const installations = [CLAUDE_CODE_SOURCE, LOCAL_CODEX].map(source => ({
    source, candidate: { root: join(home, "old-" + source.runtime), version: "2.70.0", revision: "sha256:" + "a".repeat(64) },
  }));
  const generation = crypto.randomUUID();
  const marker = JSON.stringify({ schemaVersion: 1, generation, originKey, installations });
  const original = JSON.stringify({ schemaVersion: 1, generation, installations, originKey });
  pilot.write(".git/spec-board/writer-floor.json", original);
  const skill = { type: "skill", name: "spec-driven:spec", path: join(codexRoot, "skills/spec/SKILL.md") };
  const request = { type: "text", text: "rebind writers" };
  const input = { id: "input", type: "userMessage", content: [request, skill] };
  const question = { id: "question", type: "agentMessage", phase: "final_answer", text: "" };
  const answer = { type: "text", text: "Yes, rebind", textElements: [] };
  const reply = { id: "response", type: "userMessage", content: [answer] };
  const previous = { id: "first", status: "completed", items: [input, question] };
  const active = { id: "next", status: "inProgress", items: [reply] };
  const thread = { id: sessionId, cwd, updatedAt: 1794225600, status: { type: "active", activeFlags: [] },
    threadSource: null, parentThreadId: null, forkedFromId: null, source: "vscode", ephemeral: false };
  let steer = false;
  let changed = false;
  async function invoke(stage: "question" | "reply", action = "rebind") {
    const turns = stage === "question" ? [{ ...previous, status: "inProgress", items: [input] }] : [previous, active];
    Object.defineProperty(replies, "thread/read", { configurable: true, get() {
      if (steer && existsSync(lock)) {
        answer.text = "Hold on";
        changed = true;
      }
      return { thread: { ...thread, turns } };
    } });
    replies["thread/turns/list"] = { data: turns.map(({ id, status }) => ({ id, status })).reverse(), nextCursor: null };
    const useCatalogFixture = action === "rollback" && existsSync(join(home, "wrong-version"));
    const command = useCatalogFixture
      ? [process.execPath, join(codexRoot, "skills/spec/tools/tests/native-rebind-child.ts"), stage, action]
      : [process.execPath, commandPath, "--recover-writers", action, ...(stage === "reply" ? ["--reply"] : [])];
    const child = Bun.spawn(command, {
      cwd, stdout: "pipe", stderr: "pipe", timeout: 45_000, env: {
        HOME: home, TMPDIR: home, PATH: bin + ":" + process.env.PATH, CODEX_THREAD_ID: sessionId,
        GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_NAME: "fixture", GIT_AUTHOR_EMAIL: "fixture@example.com",
      },
    });
    const [out, error, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
    expect(existsSync(lock)).toBeFalse();
    if (!useCatalogFixture) {
      if (code === 1 && out.startsWith("native entry: ")) return { ok: false, reason: out.trim() } as const;
      expect(code, error + out).toBe(0);
      if (stage === "question") return { ok: true, value: out.trimEnd() } as const;
      expect(out.trim()).toBe(action === "rebind" ? "Current installations verified. The local writer record was updated."
        : "Claude-only writing restored in this checkout.");
      return { ok: true, value: true } as const;
    }
    expect(code, error + out).toBe(0);
    const result: Result<string | true> = JSON.parse(out);
    return result;
  }
  const saved = () => readFileSync(floor, "utf8");
  async function reject(action = "rebind") {
    const baseline = saved();
    expect((await invoke("reply", action)).ok).toBeFalse();
    expect(saved()).toBe(baseline);
  }
  async function prepare(action: "rebind" | "rollback") {
    const baseline = saved();
    const result = await invoke("question", action);
    if (!result.ok || typeof result.value !== "string") throw Error(result.ok ? "missing question" : result.reason);
    expect(saved()).toBe(baseline);
    expect(result.value).toContain(cwd);
    expect(result.value).toContain("Nothing is published and no permissions change.");
    expect(result.value).not.toContain(generation);
    expect(result.value).not.toContain(originKey);
    return result.value;
  }
  const mainSkill = { ...skill };
  Object.assign(skill, { name: "spec-driven:spec-execute", path: join(codexRoot, "skills/spec-execute/SKILL.md") });
  expect((await invoke("question")).ok).toBeFalse();
  expect(saved()).toBe(original);
  Object.assign(skill, mainSkill);
  question.text = await prepare("rebind");
  expect(question.text).toContain("Yes, rebind");
  await reject("rollback");
  answer.text = "Yes, activate";
  await reject();
  answer.text = "Yes, rebind";
  writeFileSync(floor, marker);
  await reject();
  writeFileSync(floor, original.replace(generation, crypto.randomUUID()));
  await reject();
  writeFileSync(floor, original);
  previous.id = "substitute";
  await reject();
  previous.id = "first";
  steer = true;
  await reject();
  expect(changed).toBeTrue();
  steer = false;
  answer.text = "Yes, rebind";
  const rebound = await invoke("reply");
  if (!rebound.ok) throw Error(rebound.reason);
  expect(rebound.value).toBeTrue();
  expect(JSON.parse(saved()).generation).not.toBe(generation);
  expect(JSON.parse(saved()).installations).toHaveLength(2);
  expect(legacyWriterRefusal(cwd, runner)).toBeDefined();

  request.text = "rollback writers";
  writeFileSync(join(home, "wrong-version"), "");
  previous.id = "rollback";
  active.id = "restore";
  answer.text = "Yes, roll back";
  await reject("rollback");
  question.text = await prepare("rollback");
  expect(question.text).toContain("Yes, roll back");
  pilot.write(".git/spec-board/outbox/1.json", "pending");
  await reject("rollback");
  expect(readFileSync(join(state, "outbox/1.json"), "utf8")).toBe("pending");
  rmSync(join(state, "outbox/1.json"));
  rmSync(join(home, "wrong-version"));
  expect(await invoke("reply", "rollback")).toEqual({ ok: true, value: true });
  expect(legacyWriterRefusal(cwd, runner)).toBeUndefined();
  expect((await invoke("reply", "rollback")).ok).toBeFalse();
  expect(remote()).toBe(before);
  expect(pilot.git("status", "--porcelain")).toBe("");
}
