import { expect } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isRecord } from "../core/frontmatter";
import { gitAt } from "../core/git";
import { parseJson } from "../core/json";
import type { Runner } from "../core/run";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { specDocPath, validateRecordDoc } from "../plan/kinds";
import { fieldPlan, type FieldIntent } from "../plan/ops/field";
import { RECORD_LAYOUT, RECORD_REF } from "../record/layout";
import { listOutbox, outboxDir } from "../record/outbox";
import { gitRecordPort } from "../record/ref";
import { writeRecord } from "../record/write";
import { nativeThread } from "./codex-fixture";
import type { TestRepo } from "./git-repo";
import { withBoardPilot } from "./installed-board-pilot";
import { ownerRecovery, focusRecovery } from "./installed-field-recovery";

export async function installedCodexFields(repo: TestRepo, runner: Runner, field: "focus" | "owner" | "online" | "self" = "focus") {
  const spec = "alpha";
  const remote = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
  const tip = () => remote("rev-parse", RECORD_REF);
  const board = () => parseJson(remote("show", RECORD_REF + ":" + specDocPath(spec)));
  const port = gitRecordPort(gitAt(repo.dir, runner));
  if (!port) throw Error("missing field origin");
  const write = async (intent: FieldIntent) => {
    const result = await writeRecord(port, fieldPlan(intent), { validate: validateRecordDoc });
    if (result.kind !== "landed") throw Error(result.kind);
    return result.tip;
  };
  const initial = await writeRecord(port, () => ({ ops: [{ op: "update", path: specDocPath(spec),
    patch: { layout: RECORD_LAYOUT, focus: "must", ...(field === "owner" && { owner: "Alex" }) } }] }), { validate: validateRecordDoc });
  if (initial.kind !== "landed") throw Error(initial.kind);
  const first = initial.tip;
  await withBoardPilot(repo, runner, async ({ cwd, pilot, args, env, sessionId, replies, codex, bin }) => {
    const script = join(codex, "skills/spec/tools/tests/installed-codex-field.ts");
    const own = { source: LOCAL_CODEX, id: sessionId };
    const dir = outboxDir(join(cwd, ".git"));
    const queue = () => listOutbox(dir, [LOCAL_CODEX]);
    const skill = { type: "skill", name: "spec-driven:spec", path: join(codex, "skills/spec/SKILL.md") };
    const turns: { id: string; status: string; items: unknown[] }[] = [];
    const message = (text: string, ask = true) => {
      const previous = turns.at(-1);
      if (previous) previous.status = "completed";
      const id = crypto.randomUUID();
      const answer = { type: "text", text };
      const content = ask ? [skill, answer] : [answer];
      turns.push({ id, status: "inProgress", items: [{ id: "in-" + id, type: "userMessage", content }] });
      return answer;
    };
    replies["thread/turns/list"] = ({ limit }: { limit: number }) => ({
      data: turns.toReversed().slice(0, limit).map(({ id, status }) => ({ id, status })), nextCursor: null,
    });
    async function invoke(command: string, denied = false, id = sessionId, author = env.GIT_AUTHOR_NAME) {
      replies["thread/loaded/list"] = { data: [id], nextCursor: null };
      replies["thread/read"] = { thread: { ...nativeThread(id, cwd).thread, turns,
        threadSource: null, ephemeral: false, status: { type: "active", activeFlags: [] } } };
      const proc = Bun.spawn([process.execPath, script, ...args, ...command.split(" ")], {
        cwd, stdout: "pipe", stderr: "pipe", timeout: 80_000, env: { ...env, CODEX_THREAD_ID: id, GIT_AUTHOR_NAME: author },
      });
      const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
      expect(code, command + err + out).toBe(denied ? 1 : 0);
      const result = parseJson(out);
      if (!isRecord(result) || result.ok !== !denied) throw Error(out);
      if (denied) return result;
      if (!isRecord(result.value)) throw Error(out);
      return result.value;
    }
    async function preview(command: string, approval: string) {
      message(command);
      const refs = remote("show-ref");
      const result = await invoke(command);
      expect(remote("show-ref")).toBe(refs);
      const question = result.finalAnswer;
      if (typeof question !== "string") throw Error("missing field question");
      expect(question).toContain(approval);
      expect(question).toContain(tip());
      const asked = { type: "agentMessage", phase: "final_answer", id: crypto.randomUUID(), text: question };
      turns.at(-1)!.items.push(asked);
      return { answer: message(approval, false), question, asked };
    }
    const context = { alternate: repo.dir, cwd, pilot, bin, sessionId, dir, own, spec, remote, queue, board, tip, first, write, message, invoke, preview };
    if (field === "online") return onlineFields(context);
    if (field === "self") return selfOwner(context, env.GIT_AUTHOR_NAME);
    return field === "owner" ? ownerRecovery(context) : focusRecovery(context);
  });
}

type Pilot = Parameters<Parameters<typeof withBoardPilot>[2]>[0];
export type FieldFixture = Pick<Pilot, "cwd" | "pilot" | "bin" | "sessionId"> & {
    alternate: string; dir: string; own: { source: typeof LOCAL_CODEX; id: string }; spec: string; first: string;
    remote(...args: string[]): string; queue(): ReturnType<typeof listOutbox>; board(): unknown; tip(): string;
    write(intent: FieldIntent): Promise<string>;
    message(text: string): void;
    invoke(command: string, denied?: boolean, id?: string, author?: string): Promise<Record<string, unknown>>;
    preview(command: string, approval: string): Promise<{ answer: { text: string }; question: string; asked: { text: string } }>;
};

async function onlineFields({ remote, tip, message, invoke, board, queue, pilot }: FieldFixture) {
  const main = remote("rev-parse", "main");
  const changes = [
    ["spec-status alpha paused", { status: "paused" }],
    ["ship alpha hold-for-review", { ship: "hold-for-review" }],
    ["focus drop alpha", null],
    ["focus add alpha could", { focus: "could" }],
    ["owner alpha Avery", { owner: "Avery" }],
  ] as const;
  for (const [command, patch] of changes) {
    const prior = tip();
    message(command);
    await invoke("reply field", true);
    expect(await invoke(command)).toMatchObject({ kind: "landed" });
    if (patch) expect(board()).toMatchObject(patch);
    else expect(board()).not.toHaveProperty("focus");
    expect(remote("rev-parse", RECORD_REF + "~2")).toBe(prior);
    expect(remote("ls-tree", "-r", "--name-only", RECORD_REF, "--", "sessions/")).toBe("");
    const sent = tip();
    await invoke(command, true);
    expect(tip()).toBe(sent);
    expect(queue()).toBeEmpty();
    expect(remote("rev-parse", "main")).toBe(main);
    expect(pilot.git("status", "--porcelain")).toBe("");
  }
}

async function selfOwner(f: FieldFixture, name?: string) {
  const { message, invoke, sessionId, tip, first, queue, own, spec, dir, board, remote } = f;
  if (!name) throw Error("missing configured test author");
  const command = "owner alpha me";
  message(command);
  await invoke(command, true, sessionId, "me");
  message(command);
  await invoke("owner alpha Pat", true);
  expect(tip()).toBe(first);
  expect(queue()).toBeEmpty();
  expect(await invoke(command + " --offline-send")).toMatchObject({ kind: "queued", owner: name, expected: null, pending: 1 });
  expect(queue()).toMatchObject([{ actor: { ref: own }, args: { key: "owner", spec, value: name, expected: null } }]);
  const [pending] = queue();
  if (!pending?.actor || !isRecord(pending.args)) throw Error("missing queued owner");
  const file = join(dir, pending.n + ".json");
  const original = readFileSync(file, "utf8");
  for (const patch of [{ args: { ...pending.args, value: "me" } }, { actor: { ...pending.actor, host: "wrong-machine" } }]) {
    const changed = JSON.stringify({ ...pending, ...patch });
    writeFileSync(file, changed);
    message("record sync");
    await invoke("record sync", true);
    expect(readFileSync(file, "utf8")).toBe(changed);
  }
  writeFileSync(file, original);
  message("record sync");
  await invoke("record sync", true, sessionId, "Other author");
  expect(tip()).toBe(first);
  expect(readFileSync(file, "utf8")).toBe(original);
  expect(await invoke("record sync")).toMatchObject({ kind: "synced", pending: 0, sha: tip() });
  expect(board()).toMatchObject({ owner: name, focus: "must" });
  expect(remote("rev-parse", RECORD_REF + "^")).toBe(first);
  expect(queue()).toBeEmpty();
  const landed = tip();
  await invoke("reply sync", true);
  expect(tip()).toBe(landed);
  message("owner alpha none");
  expect(await invoke("owner alpha none")).toMatchObject({ kind: "landed" });
  expect(board()).not.toHaveProperty("owner");
  const cleared = tip();
  message("owner alpha Me");
  expect(await invoke("owner alpha Me")).toMatchObject({ kind: "landed" });
  expect(board()).toMatchObject({ owner: name });
  expect(remote("rev-parse", RECORD_REF + "~2")).toBe(cleared);
  expect(remote("ls-tree", "-r", "--name-only", RECORD_REF, "--", "sessions/")).toBe("");
  const assigned = tip();
  await invoke("reply field", true);
  expect(tip()).toBe(assigned);
}
