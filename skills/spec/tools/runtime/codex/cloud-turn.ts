import { existsSync } from "node:fs";
import { backgroundEnv } from "../../core/background-env";
import { isRecord } from "../../core/frontmatter";
import { parseJson } from "../../core/json";
import type { Approval, Receipt } from "../worker-host";

interface Client {
  stdout: AsyncIterable<Uint8Array>;
  stderr: AsyncIterable<Uint8Array>;
  exited: Promise<number>;
  interrupt(): void;
  disconnect(): void;
}

export type OpenCloud = (argv: string[], input: string, cwd?: string, home?: string) => Client;

export const openCloud: OpenCloud = (argv, input, cwd, home) => {
  if (home !== undefined && !existsSync(home)) throw Error("Codex home unavailable");
  const child = Bun.spawn(argv, { cwd, env: { ...backgroundEnv(), CODEX_HOME: home ?? process.env.CODEX_HOME },
    stdin: new Blob([input]), stdout: "pipe", stderr: "pipe" });
  return { stdout: child.stdout, stderr: child.stderr, exited: child.exited,
    interrupt: () => child.kill("SIGINT"), disconnect: () => child.kill("SIGTERM") };
};

export const threadId = (raw: string) => /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(raw) ? raw : undefined;

async function lines(bytes: AsyncIterable<Uint8Array>, read: (line: string) => void) {
  const decoder = new TextDecoder();
  let tail = "", skip = false;
  for await (const chunk of bytes) {
    const rows = (tail + decoder.decode(chunk, { stream: true })).split("\n");
    tail = rows.pop()!;
    for (const row of rows) {
      if (!skip && row.length <= 8192) read(row.trim());
      skip = false;
    }
    if (skip || tail.length > 8192) { skip = true; tail = ""; }
  }
  if (!skip && tail) read((tail + decoder.decode()).trim());
}

interface Turn {
  home?: string;
  key: string;
  expected?: string;
  receipt?: Receipt;
  approval?: Approval;
}

type Submission = { kind: "accepted"; id: string } | { kind: "busy" | "uncertain" | "refused"; reason: string };
const lost = (reason: string): Submission => ({ kind: "uncertain", reason });

export function cloudTurns(open: OpenCloud) {
  const owned = new Map<string, { id: string; client: Client }>();
  function interrupt(id: string, key?: string) {
    if (!key) return false;
    const active = owned.get(key);
    if (!active || active.id !== id) return false;
    owned.delete(key);
    active.client.interrupt();
    return true;
  }
  function submit(turn: Turn, argv: string[], text: string, cwd?: string): Promise<Submission> {
    let client: Client;
    try { client = open(argv, text, cwd, turn.home); }
    catch { return Promise.resolve({ kind: "refused", reason: "Codex Cloud client could not start" }); }
    const answer = Promise.withResolvers<Submission>();
    const timer = setTimeout(() => {
      answer.resolve(lost("Codex Cloud submission timed out"));
      client.disconnect();
    }, 60_000);
    const accept = (id: string) => {
      clearTimeout(timer);
      owned.set(turn.key, { client, id });
      answer.resolve({ kind: "accepted", id });
    };
    void observe(client, turn, accept).catch(() => lost("Codex Cloud stream disconnected"))
      .then(result => { clearTimeout(timer); owned.delete(turn.key); answer.resolve(result); });
    return answer.promise;
  }
  return { submit, interrupt };
}

async function observe(client: Client, turn: Turn, accept: (id: string) => void): Promise<Submission> {
  let id: string | undefined, invalid = false, accepted = false, waiting = false, busy = false;
  let approvalId: string | undefined, ended = false;
  const approval = () => {
    if (!invalid && !ended && id && id === approvalId && !waiting) {
      waiting = true;
      turn.approval?.(id, turn.key, true);
    }
  };
  function diagnostic(line: string) {
    if (/^(?:Error: )?remote thread already has an active turn$/.test(line)) busy = true;
    const match = /^(?:Error: )?Cloud thread (\S+) is waiting for approval or user input\./.exec(line);
    if (match) { approvalId = match[1]; approval(); }
  }
  function event(line: string) {
    const data = parseJson(line);
    if (!isRecord(data) || invalid || ended) return;
    if (data.type === "thread.started") {
      const seen = typeof data.thread_id === "string" && threadId(data.thread_id);
      if (!seen || (turn.expected && seen !== turn.expected) || (id && id !== seen)) { invalid = true; return; }
      if (!id && turn.receipt?.(seen, turn.key)) { invalid = true; return; }
      id = seen;
      approval();
    } else if (data.type === "turn.started" && id && !accepted) {
      accepted = true;
      accept(id);
    } else if (id && (data.type === "turn.completed" || data.type === "turn.failed")) {
      ended = true;
      if (waiting) turn.approval?.(id, turn.key, false);
    }
  }
  const [code] = await Promise.all([client.exited, lines(client.stdout, event), lines(client.stderr, diagnostic)]);
  if (invalid) return lost("Codex Cloud thread identity or ownership changed");
  if (!id && code !== 0 && busy && turn.expected) return { kind: "busy", reason: "Codex Cloud thread is busy" };
  return lost(waiting ? "Codex Cloud requires approval or user input" : "Codex Cloud did not confirm submission");
}
