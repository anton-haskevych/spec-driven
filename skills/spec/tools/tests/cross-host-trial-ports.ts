import { checkQuestion } from "./pickup-question";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { CandidateAssets } from "../runtime/codex/candidate";
import type { ManagedInvocation, runManagedInvocation } from "../runtime/codex/managed-invocation";
import { nativeThread } from "./codex-fixture";
import type { ClaudeResult, ClaudeStep } from "./cross-host-trial-claude";
import type { checkHostRestart } from "./host-restart-fixture";

type Host = Parameters<typeof checkHostRestart>[0];
type Turn = { id: string; status: "inProgress" | "completed"; items: unknown[] };

async function child({ cwd, home, bin }: Host, args: string[], env: Record<string, string>, request?: string) {
  const proc = Bun.spawn([process.execPath, ...args], {
    cwd, stdin: request ? Buffer.from(request) : "ignore", stdout: "pipe", stderr: "pipe", timeout: 120_000,
    env: {
      HOME: home, TMPDIR: home, PATH: bin + ":" + process.env.PATH,
      GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_ALLOW_PROTOCOL: "file",
      GIT_AUTHOR_NAME: "spec-tests", GIT_AUTHOR_EMAIL: "fixture@example.com",
      GIT_COMMITTER_NAME: "spec-tests", GIT_COMMITTER_EMAIL: "fixture@example.com", ...env,
    },
  });
  const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
  assert.equal(code, 0, err + out);
  return out;
}

export function claudePort(host: Host, session: string, generation: string, assets: CandidateAssets) {
  const tools = join(assets.root, "skills/spec/tools");
  writeFileSync(host.sessionPath, JSON.stringify({ ...host.session, sessionId: session, status: "busy" }));
  host.replies["thread/loaded/list"] = { data: [], nextCursor: null };
  async function invoke(action: ClaudeStep["action"], note?: string): Promise<ClaudeResult> {
    const step: ClaudeStep = { action, session, generation, assets, note };
    const driver = join(tools, "tests/cross-host-trial-claude.ts");
    // installed-cycle imports spec.ts. Keep sync in its own process so the CLI cannot consume stdin.
    const args = action.startsWith("sync") ? [driver] : ["--preload", driver, join(tools, "spec.ts"), "context", "-"];
    const request = (note ? "handoff" : "resume") + " alpha phase 1\n";
    return JSON.parse(await child(host, args, { TRIAL_STEP: JSON.stringify(step) }, request));
  }
  return {
    async orient(sync: boolean): Promise<string> {
      const result = await invoke(sync ? "sync-preview" : "resume");
      assert(result !== true && result.kind === "orientation");
      return result.pack;
    },
    async confirm(sync: boolean): Promise<string | undefined> {
      const result = await invoke(sync ? "sync" : "confirm");
      if (sync) { assert(result !== true && result.kind === "reorient"); return; }
      assert(result !== true && result.kind === "ready");
      return result.pack;
    },
    async write(note: string) { await invoke("file-note", note); },
    async publish(note: string, joined: boolean) { await invoke(joined ? "publish" : "handoff", note); },
  };
}

export function codexPort(host: Host, session: string) {
  const { cwd, replies, codexRoot } = host;
  const turns: Turn[] = [];
  const target = { spec: "alpha", phase: "1" };
  replies["thread/loaded/list"] = { data: [session], nextCursor: null };
  replies["thread/read"] = { thread: { ...nativeThread(session, cwd).thread, status: { type: "active", activeFlags: [] },
    threadSource: null, ephemeral: false, turns } };
  replies["thread/turns/list"] = ({ limit }: { limit: number }) => ({
    data: turns.toReversed().slice(0, limit).map(({ id, status }) => ({ id, status })),
    nextCursor: null,
  });
  function turn(content: unknown[]) {
    const last = turns.at(-1);
    if (last) last.status = "completed";
    const id = "turn-" + turns.length;
    turns.push({ id, status: "inProgress", items: [{ type: "userMessage", id: "user-" + id, content }] });
  }
  function select(mode: "resume" | "handoff") {
    const name = "spec-" + mode;
    turn([{ type: "skill", name: "spec-driven:" + name, path: join(codexRoot, "skills", name, "SKILL.md") },
      { type: "text", text: "alpha 1" }]);
  }
  function reply(question: string, text: string) {
    checkQuestion(question, text, "1");
    turns.at(-1)!.items.push({ type: "agentMessage", id: "question-" + turns.length, phase: "final_answer", text: question });
    turn([{ type: "text", text, textElements: [] }]);
  }
  async function invoke(input: ManagedInvocation) {
    const script = "const host = await import(process.argv[1]);console.log(JSON.stringify(await host.runManagedInvocation(JSON.parse(process.argv[2]))));";
    const module = join(codexRoot, "skills/spec/tools/runtime/codex/managed-invocation.ts");
    const out = await child(host, ["-e", script, module, JSON.stringify(input)], { CODEX_THREAD_ID: session });
    const result: Awaited<ReturnType<typeof runManagedInvocation>> = JSON.parse(out);
    if (!result.ok) throw Error(input.action + ": " + result.reason);
    return result.value;
  }
  let question: string;
  return {
    async orient(sync: boolean) {
      select("resume");
      const result = await invoke({ ...target, action: "resume" });
      assert(result.kind === "orientation");
      question = result.question;
      assert(question.includes(sync ? "Yes, sync" : "start shared execution"));
      return result.pack;
    },
    async confirm(sync: boolean) {
      reply(question, sync ? "Yes, sync" : "Yes, resume");
      const result = await invoke({ ...target, action: "confirm-resume" });
      if (sync) { assert(result.kind === "reorient"); return; }
      assert(result.kind === "working");
      return result.pack;
    },
    async write(note: string) {
      select("handoff");
      assert.equal((await invoke({ ...target, action: "note", note })).kind, "note-saved");
    },
    async publish(note: string, joined: boolean) {
      if (joined) select("handoff");
      const op = { ...target, ...(joined && { note }) };
      const preview = await invoke({ ...op, action: "handoff" });
      assert(preview.kind === "publication" && preview.plan === (joined ? "joined" : "files"));
      assert(preview.question.includes(JSON.stringify(note)));
      reply(preview.question, "Yes, publish and hand off");
      const result = await invoke({ ...op, action: "confirm-handoff" });
      assert(result.kind === "closed" && result.verdict.kind === "unopened" && result.verdict.branch === "feat/alpha");
    },
  };
}
