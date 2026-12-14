import { mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect } from "bun:test";
import type { runInteractiveRequest } from "../launch/interactive-request";
import { inviteFile } from "../runtime/claude/interactive-witness";
import type { runInteractiveController } from "../runtime/codex/interactive-controller";
import { liveSession } from "./factories";
import { heldHeads, type HeldHeads } from "./held-status-flow";

export async function verifyClaudeWitness(home: string, cwd: string, id: string, answer: { text: string },
  reconcile: () => ReturnType<typeof runInteractiveRequest | typeof runInteractiveController>, competingSession: () => Promise<void>,
  target: HeldHeads | { spec: string; phase: string; numbered?: { common: string } } = { spec: "alpha", phase: "1" }) {
  const held = "pr" in target ? target : undefined;
  const bin = join(home, "bin");
  const root = join(home, "claude-package");
  const tools = join(root, "skills/spec/tools");
  const transcript = join(home, ".claude/projects/-fixture");
  mkdirSync(transcript, { recursive: true });
  const worker = Bun.spawn([process.execPath, "-e", "await Bun.stdin.text()"], { cwd, stdin: "pipe", env: { PWD: cwd } });
  const pid = worker.pid;
  const procStart = "Thu Oct  1 22:53:33 2026";
  const command = "pr" in target ? "babysit alpha A hold" : "execute " + target.spec + " " + target.phase;
  const name = "pr" in target ? "alpha babysit A" : target.spec + " execute " + target.phase;
  const live = liveSession({ pid, procStart, sessionId: id, cwd, status: "busy", name });
  const register = (start = procStart, name = live.name) => {
    writeFileSync(join(home, ".claude/sessions/current.json"), JSON.stringify({ ...live, name, procStart: start }));
    writeFileSync(join(bin, "ps"), `#!/bin/sh
if [ "$2" = "ppid=" ]; then echo "${pid}"; else echo "${pid} ${start}"; fi
`);
  };
  const promptId = crypto.randomUUID();
  const first = {
    type: "user", parentUuid: null, uuid: crypto.randomUUID(), isSidechain: false, cwd, sessionId: id,
    entrypoint: "cli", promptSource: "typed", turnOrigin: "human", userType: "external", promptId, turnPromptId: promptId,
    turnPosition: { promptIndex: 1, turnIndex: 1 }, message: { role: "user", content: "/spec-driven:spec " + command },
  };
  const prompt = (change: Partial<typeof first> = {}) =>
    writeFileSync(join(transcript, id + ".jsonl"), JSON.stringify({ ...first, ...change }) + "\n");
  async function receive(input = command, mode: "orientation" | "status" | "witness" = "witness", author = "spec-tests") {
    const files = { orientation: "numbered-orientation-entry.ts", status: "held-status-entry.ts", witness: "interactive-witness-entry.ts" };
    const entry = join(tools, "runtime/claude", files[mode]);
    const child = Bun.spawn([process.execPath, "--preload", entry, join(tools, "spec.ts"), "context", "-"], {
      cwd, stdin: new Blob([input + "\n"]), stdout: "pipe", stderr: "pipe", timeout: 40_000,
      env: { PWD: cwd, HOME: home, TMPDIR: home, PATH: bin + ":" + process.env.PATH, CLAUDE_CODE_SESSION_ID: id,
        GIT_AUTHOR_NAME: author, GIT_AUTHOR_EMAIL: "fixture@example.com",
        GIT_COMMITTER_NAME: "spec-tests", GIT_COMMITTER_EMAIL: "fixture@example.com",
        GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_ALLOW_PROTOCOL: "file" },
    });
    const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
    const result: { ok: boolean; value?: { pack?: string } } = JSON.parse(out);
    expect(code, err + out).toBe(result.ok ? 0 : 1);
    return result;
  }
  try {
    register();
    prompt({ message: { ...first.message, content: held ? "/spec-driven:spec babysit alpha A" : "/spec-driven:spec execute alpha 2" } });
    expect((await receive()).ok).toBeFalse();
    prompt({ turnPosition: { promptIndex: 2, turnIndex: 2 } });
    expect((await receive()).ok).toBeFalse();
    prompt({ sessionId: crypto.randomUUID() });
    expect((await receive()).ok).toBeFalse();
    prompt({ promptSource: "sdk" });
    expect((await receive()).ok).toBeFalse();
    prompt({ cwd: home });
    expect((await receive()).ok).toBeFalse();
    prompt();
    expect((await receive("execute alpha 1 --approve")).ok).toBeFalse();
    expect((await reconcile()).ok).toBeFalse();
    expect(await receive()).toMatchObject({ ok: true, value: { kind: "witnessed" } });
    const orientation = () => receive(command, "orientation");
    if ("numbered" in target) expect((await orientation()).ok).toBeFalse();
    expect((await receive()).ok).toBeFalse();
    prompt({ uuid: crypto.randomUUID() });
    expect((await reconcile()).ok).toBeFalse();
    prompt();
    answer.text = "wait";
    expect((await reconcile()).ok).toBeFalse();
    answer.text = "Yes, launch";
    register("Fri Oct  2 22:53:33 2026");
    expect((await reconcile()).ok).toBeFalse();
    register(procStart, "another launch");
    expect((await reconcile()).ok).toBeFalse();
    register();
    await competingSession();
    writeFileSync(join(cwd, "busy"), "work");
    expect((await reconcile()).ok).toBeFalse();
    rmSync(join(cwd, "busy"));
    expect(await reconcile()).toMatchObject({ ok: true, value: { kind: "observed", target: { cwd } } });
    expect((await reconcile()).ok).toBeFalse();
    if ("numbered" in target && target.numbered) {
      const answer = await orientation();
      expect(answer).toMatchObject({ ok: true, value: { kind: "orientation", spec: target.spec, phase: target.phase } });
      expect(Object.keys(answer.value ?? {}).sort()).toEqual(["kind", "pack", "phase", "spec"]);
      expect(answer.value?.pack).toContain("Stage A for Phase " + target.phase);
      expect(answer.value?.pack).toContain("No edits, claims or publication.");
      expect((await receive("execute alpha 1", "orientation")).ok).toBeFalse();
      expect((await receive(command, "orientation", "wrong-author")).ok).toBeFalse();
      const marker = inviteFile(target.numbered.common, id) + ".stage-a";
      const pin = await Bun.file(marker).text();
      writeFileSync(marker, "0".repeat(64));
      expect((await orientation()).ok).toBeFalse();
      writeFileSync(marker, pin);
      const local = join(cwd, "keep-this-work");
      writeFileSync(local, "busy");
      expect((await orientation()).ok).toBeFalse();
      expect(await Bun.file(local).text()).toBe("busy");
      rmSync(local);
      prompt({ uuid: crypto.randomUUID() });
      expect((await orientation()).ok).toBeFalse();
      prompt();
      register("Fri Oct  2 22:53:33 2026");
      expect((await orientation()).ok).toBeFalse();
      register();
      for (const file of [join(root, "skills/spec/execute.md"), join(tools, "runtime/claude/numbered-orientation.ts")]) {
        renameSync(file, file + ".missing");
        try { expect(await orientation()).toMatchObject({ ok: false, status: "pending" }); }
        finally { renameSync(file + ".missing", file); }
      }
      expect(await orientation()).toEqual(answer);
    } else expect((await orientation()).ok).toBeFalse();
    if (held) {
      const status = () => receive(command, "status");
      expect((await status()).ok).toBeFalse();
      const final = { type: "assistant", uuid: crypto.randomUUID(), parentUuid: first.uuid, sessionId: id, cwd, isSidechain: false,
        turnPromptId: promptId, message: { role: "assistant", stop_reason: "end_turn", content: [{ type: "text", text: "Witnessed." }] } };
      const next = crypto.randomUUID();
      const later = { ...first, uuid: crypto.randomUUID(), parentUuid: final.uuid, promptId: next, turnPromptId: next,
        turnPosition: { promptIndex: 2, turnIndex: 2 } };
      const write = (last = later, start = first) => writeFileSync(join(transcript, id + ".jsonl"),
        [start, final, last].map(row => JSON.stringify(row)).join("\n") + "\n");
      write({ ...later, message: { ...later.message, content: "/spec-driven:spec babysit alpha A" } });
      expect((await status()).ok).toBeFalse();
      write(later, { ...first, message: { ...first.message, content: "/spec-driven:spec babysit alpha B hold" } });
      expect((await status()).ok).toBeFalse();
      write();
      expect((await receive("babysit alpha B hold", "status")).ok).toBeFalse();
      expect((await receive(command, "status", "another-owner")).ok).toBeFalse();
      write({ ...later, promptSource: "sdk" });
      expect((await status()).ok).toBeFalse();
      write({ ...later, cwd: home });
      expect((await status()).ok).toBeFalse();
      write();
      register("Fri Oct  2 22:53:33 2026");
      expect((await status()).ok).toBeFalse();
      register();
      const witness = join(held.project, ".git/spec-driven-claude-invite-" + id + ".json.witness");
      const token = await Bun.file(witness).text();
      writeFileSync(witness, "a".repeat(64));
      expect((await status()).ok).toBeFalse();
      writeFileSync(witness, token);
      await heldHeads(held, status);
    }
  } finally {
    worker.stdin.end();
    await worker.exited;
  }
}
