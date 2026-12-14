import { expect } from "bun:test";
import { join } from "node:path";
import { isRecord } from "../core/frontmatter";
import { parseJson } from "../core/json";
import { nativeThread } from "./codex-fixture";
import type { withBoardPilot } from "./installed-board-pilot";
import { installedPath } from "./installed-commands";

type Pilot = Parameters<Parameters<typeof withBoardPilot>[2]>[0];

type Turn = { id: string; status: string; items: { type: string; id: string; content?: unknown[]; phase?: string; text?: string }[] };

export function questionTurns(host: Pilot, remote: (...args: string[]) => string) {
  const { cwd, bin, args, env, sessionId, replies, codex } = host;
  const childPath = installedPath(bin);
  const skill = { type: "skill", name: "spec-driven:spec", path: join(codex, "skills/spec/SKILL.md") };
  const turns: Turn[] = [];
  const message = (text: string, selected = true) => {
    const previous = turns.at(-1);
    if (previous) previous.status = "completed";
    const id = crypto.randomUUID();
    const answer = { type: "text", text };
    turns.push({ id, status: "inProgress", items: [{ id: "in-" + id, type: "userMessage", content: selected ? [skill, answer] : [answer] }] });
    return answer;
  };
  const history = recordHistory(turns, replies);
  async function invoke(argv: string[], denied = false, id = sessionId) {
    const script = join(codex, "skills/spec/tools/tests", argv[0] === "--joined" ? "installed-file-proof.ts" : "installed-codex-question.ts");
    replies["thread/loaded/list"] = { data: [id], nextCursor: null };
    replies["thread/read"] = { thread: { ...nativeThread(id, cwd).thread, turns,
      threadSource: null, ephemeral: false, status: { type: "active", activeFlags: [] } } };
    const proc = Bun.spawn([process.execPath, script, ...args, ...argv], {
      cwd, stdout: "pipe", stderr: "pipe", timeout: 90_000, env: { ...env, PATH: childPath, CODEX_THREAD_ID: id },
    });
    const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
    expect(code, argv.join(" ") + err + out).toBe(denied ? 1 : 0);
    const result = parseJson(out);
    if (!isRecord(result) || result.ok !== !denied) throw Error(out);
    if (denied) return result;
    if (!isRecord(result.value)) throw Error(out);
    return result.value;
  }
  async function preview(command: string[]) {
    const before = remote("show-ref");
    message(command.join(" "));
    const draft = await invoke(command);
    expect(remote("show-ref")).toBe(before);
    if (typeof draft.finalAnswer !== "string") throw Error("missing native preview");
    const question = { type: "agentMessage", phase: "final_answer", text: draft.finalAnswer, id: crypto.randomUUID() };
    turns.at(-1)!.items.push(question);
    return question;
  }
  return { history, turns, message, invoke, preview };
}

function recordHistory(turns: Turn[], replies: Pilot["replies"]) {
  replies["thread/turns/list"] = ({ limit }: { limit: number }) => ({
    data: turns.toReversed().slice(0, limit).map(({ id, status }) => ({ id, status })), nextCursor: null,
  });
  const history = { mismatch: false, checks: 0 };
  replies["thread/items/list"] = ({ turnId }: { turnId: string }) => {
    history.checks++;
    const items = turns.find(t => t.id === turnId)!.items;
    const data = items.map(item => ({ turnId, item: history.mismatch && item.type === "agentMessage" ? { ...item, id: "replacement" } : item }));
    return { data, nextCursor: null };
  };
  return history;
}
