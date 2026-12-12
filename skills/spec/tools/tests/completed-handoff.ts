import { expect } from "bun:test";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Result } from "../core/result";
import { RECORD_REF } from "../record/layout";
import { nativeThread } from "./codex-fixture";
import { liveSession } from "./factories";
import type { TestRepo } from "./git-repo";
import type { handoffHost } from "./native-handoff";

type Host = Pick<Parameters<typeof handoffHost>[0], "cwd" | "bin" | "home" | "root" | "replies">;

export async function completedHandoffChecks(repo: TestRepo, host: Host,
  kind: "joined" | "main" | "branch" | "progress" = "joined", claudeSender?: string) {
  const { cwd, bin, replies } = host;
  const state = join(cwd, ".git/spec-board");
  const home = join(host.home, "replacement");
  const root = join(home, "codex-package");
  mkdirSync(join(home, ".claude/sessions"), { recursive: true });
  renameSync(host.root, root);
  renameSync(join(host.home, "claude-package"), join(home, "claude-package"));
  const active = "recovery-session";
  replies.initialize = { codexHome: join(home, ".codex") };
  replies["thread/loaded/list"] = { data: [active], nextCursor: null };
  const skill = { type: "skill", name: "spec-driven:spec", path: join(root, "skills/spec/SKILL.md") };
  const user = { type: "userMessage", id: "request", content: [skill, { type: "text", text: "rollback writers" }] };
  const prompt = { id: "first", status: "inProgress", items: [user] };
  const question = { type: "agentMessage", id: "question", phase: "final_answer", text: "" };
  const answer = { type: "text", text: "Yes, roll back" };
  const reply = { id: "approval", status: "inProgress", items: [{ id: "second", type: "userMessage", content: [answer] }] };
  const thread = { ...nativeThread(active, cwd).thread, status: { type: "active", activeFlags: [] }, threadSource: null, ephemeral: false };
  const lock = join(state, "workspace.lock");
  let race = false;
  const extra = join(state, "entry-unresolved.json");
  async function invoke(stage: "question" | "reply") {
    const turns = stage === "question" ? [prompt] : [{ ...prompt, status: "completed", items: [user, question] }, reply];
    Object.defineProperty(replies, "thread/read", { configurable: true, get() {
      if (race && existsSync(lock)) writeFileSync(extra, "concurrent arrival");
      return { thread: { ...thread, turns } };
    } });
    replies["thread/turns/list"] = { data: turns.map(({ id, status }) => ({ id, status })).reverse(), nextCursor: null };
    const child = Bun.spawn([process.execPath, join(root, "skills/spec/tools/tests/native-rebind-child.ts"), stage, "rollback"], {
      cwd, stdout: "pipe", stderr: "pipe", timeout: 45_000, env: {
        HOME: home, TMPDIR: home, PATH: bin + ":" + process.env.PATH, CODEX_THREAD_ID: active,
        GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_ALLOW_PROTOCOL: "file",
        GIT_AUTHOR_NAME: "spec-tests", GIT_AUTHOR_EMAIL: "spec-tests@example.com",
        GIT_COMMITTER_NAME: "spec-tests", GIT_COMMITTER_EMAIL: "spec-tests@example.com",
      },
    });
    const [out, errors, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
    expect(code, out + errors).toBe(0);
    expect(existsSync(lock)).toBeFalse();
    const result: Result<string | true> = JSON.parse(out);
    return result;
  }
  const intents = join(state, "handoff-intents");
  const files = readdirSync(state).filter(name => /^(entry-|release-)/.test(name));
  files.push(...readdirSync(intents).map(name => join("handoff-intents", name)));
  expect(files).toHaveLength(kind === "progress" ? 7 : 6);
  const snapshot = () => files.map(name => readFileSync(join(state, name), "utf8"));
  const originals = snapshot();
  const floor = join(state, "writer-floor.json");
  const previous = readFileSync(floor, "utf8");
  const refs = () => repo.git("ls-remote", "origin");
  const published = refs();
  const before = await invoke("question");
  if (!before.ok || typeof before.value !== "string") throw Error(before.ok ? "missing question" : before.reason);
  question.text = before.value;
  expect(snapshot()).toEqual(originals);
  const reject = async () => {
    expect((await invoke("reply")).ok).toBeFalse();
    expect(readFileSync(floor, "utf8")).toBe(previous);
  };
  if (claudeSender) {
    const name = files.find(name => name.endsWith(".claude"));
    if (!name) throw Error("missing Claude orientation");
    const marker = join(state, name);
    const orientation = readFileSync(marker, "utf8");
    writeFileSync(marker, "f".repeat(64));
    await reject();
    writeFileSync(marker, orientation);
    const installed = marker.slice(0, -".claude".length) + ".installed";
    renameSync(marker, installed);
    await reject();
    renameSync(installed, marker);
    writeFileSync(installed, "extra");
    await reject();
    unlinkSync(installed);
    const caller = join(home, ".claude/sessions/caller.json");
    const session = liveSession({ sessionId: claudeSender, cwd, status: "busy", pid: process.pid, procStart: "Thu Oct  1 22:53:33 2026" });
    writeFileSync(caller, JSON.stringify(session));
    await reject();
    unlinkSync(caller);
    const remote = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
    const tip = remote("rev-parse", RECORD_REF);
    const prior = remote("rev-parse", tip + "^");
    remote("update-ref", RECORD_REF, prior, tip);
    await reject();
    remote("update-ref", RECORD_REF, tip, prior);
  }
  if (kind === "joined") {
    answer.text = "Yes, activate";
    await reject();
    answer.text = "Yes, roll back";
  } else {
    const remote = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
    const branch = kind === "branch" ? "refs/heads/feat/alpha" : "refs/heads/main";
    const tip = remote("rev-parse", branch);
    const prior = remote("rev-parse", branch + "^");
    remote("update-ref", branch, prior, tip);
    await reject();
    remote("update-ref", branch, tip, prior);
  }
  for (const [i, name] of files.entries()) {
    if (kind !== "joined" && !name.endsWith(".ticks")) continue;
    const file = join(state, name);
    writeFileSync(file, originals[i]! + " ");
    await reject();
    expect(readFileSync(file, "utf8")).toBe(originals[i]! + " ");
    writeFileSync(file, originals[i]!);
  }
  if (kind === "joined") {
    race = true;
    await reject();
    race = false;
    expect(readFileSync(extra, "utf8")).toBe("concurrent arrival");
    unlinkSync(extra);
  }
  expect(snapshot()).toEqual(originals);
  expect(await invoke("reply")).toEqual({ ok: true, value: true });
  expect(existsSync(floor)).toBeFalse();
  const history = join(cwd, ".git/spec-driven-handoff-history");
  const archives = readdirSync(history);
  expect(archives).toHaveLength(1);
  const archive = readFileSync(join(history, archives[0]!), "utf8");
  expect(archives[0]).toBe(Bun.CryptoHasher.hash("sha256", archive, "hex") + ".json");
  const receipts = files.map((name, i) => ({ name, text: originals[i] }));
  expect(JSON.parse(archive)).toEqual({ schema: 1, receipts: expect.arrayContaining(receipts) });
  expect(JSON.parse(archive).receipts).toHaveLength(files.length);
  for (const file of files) expect(existsSync(join(state, file))).toBeFalse();
  expect((await invoke("reply")).ok).toBeFalse();
  expect(refs()).toBe(published);
}
