import { chmodSync, lstatSync, mkdirSync, realpathSync } from "node:fs";
import { createConnection, createServer } from "node:net";
import { join } from "node:path";
import { acquireClaimLock, createExclusive, readIfPresent, removeIfUnchanged } from "../claims/atomic-file";
import type { Env } from "../core/env";
import { systemRunner } from "../core/run";
import { psProcStarts } from "../sessions/proc-starts";

interface Package { root: string; revision: string }
interface Instance extends Package { pid: number; started: string; nonce: string; protocol: 1 }
const file = (dir: string) => join(dir, "coordinator.json");
const socket = (dir: string) => join(dir, "c.sock");
const startTime = (pid: number) => psProcStarts(systemRunner)([pid]).get(pid)?.[0];

function readInstance(text: string, pkg: Package): Instance | undefined {
  const value = JSON.parse(text);
  if (value?.protocol === 1 && value.root === pkg.root && value.revision === pkg.revision
    && Number.isSafeInteger(value.pid) && value.pid > 1 && typeof value.started === "string" && value.started
    && typeof value.nonce === "string" && /^[0-9a-f-]{36}$/.test(value.nonce)) return value;
}

export type Recheck = "worker" | "project" | "capacity";
export interface Hint { grant: string; kind: Recheck }

export function sendRecheck(directory: string, hint: Hint) {
  return probe(directory, JSON.stringify(hint));
}

function acceptHint(input: string, receive: (hint: Hint) => void) {
  if (!input) return;
  try {
    const hint = JSON.parse(input);
    if (Object.keys(hint).length === 2 && typeof hint.grant === "string" && /^[0-9a-f-]{36}$/.test(hint.grant)
      && ["worker", "project", "capacity"].includes(hint.kind)) receive(hint);
  } catch { /* An invalid hint grants no operation. */ }
}

function probe(dir: string, input = ""): Promise<string> {
  return new Promise(resolve => {
    const client = createConnection(socket(dir));
    client.once("connect", () => client.end(input));
    let reply = "";
    client.setTimeout(1000, () => client.destroy());
    client.on("data", chunk => { reply += chunk; if (reply.length > 4096) client.destroy(); });
    client.once("end", () => resolve(reply));
    client.once("error", () => resolve(""));
    client.once("close", () => resolve(""));
  });
}

export async function confirmedCoordinator(dir: string, pkg: Package) {
  const saved = readIfPresent(file(dir));
  if (!saved) return;
  const instance = readInstance(saved, pkg);
  if (instance && startTime(instance.pid) === instance.started && await probe(dir) === saved
    && readIfPresent(file(dir)) === saved) return instance;
}

export async function ensureCoordinator(dir: string, pkg: Package, env: Env) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const info = lstatSync(dir);
  if (!info.isDirectory() || realpathSync(dir) !== dir || info.uid !== process.getuid?.() || (info.mode & 0o077)) return;
  const lock = acquireClaimLock(join(dir, "coordinator-start"));
  if (!lock) return;
  try {
    const saved = readIfPresent(file(dir));
    if (saved) return await confirmedCoordinator(dir, pkg);
    const nonce = crypto.randomUUID();
    const child = Bun.spawn([process.execPath, join(pkg.root, "skills/spec/tools/commands/crew/coordinator-main.ts"), nonce, pkg.revision],
      { cwd: pkg.root, env, detached: true, stdin: "ignore", stdout: "ignore", stderr: "ignore" });
    child.unref();
    const until = Date.now() + 5000;
    while (Date.now() < until && child.exitCode === null && lock.current()) {
      await Bun.sleep(40);
      const reply = await probe(dir);
      if (!reply) continue;
      const ready = readInstance(reply, pkg);
      if (ready?.pid !== child.pid || ready.nonce !== nonce || startTime(child.pid) !== ready.started || !lock.current()) return;
      if (createExclusive(file(dir), reply, nonce)) return await confirmedCoordinator(dir, pkg);
      return;
    }
  } finally { lock.release(); }
}

export async function serveCoordinator(dir: string, pkg: Package, nonce: string,
  run: (current: () => boolean, listen: (receive: (hint: Hint) => void) => void) => Promise<void>) {
  const started = startTime(process.pid);
  if (!started || !/^[0-9a-f-]{36}$/.test(nonce)) return;
  const reply = JSON.stringify({ protocol: 1, ...pkg, nonce, started, pid: process.pid });
  let receive = (_hint: Hint) => {};
  const current = () => readIfPresent(file(dir)) === reply;
  const server = createServer({ allowHalfOpen: true }, client => {
    let input = "";
    client.setTimeout(1000, () => client.destroy());
    client.on("error", () => client.destroy());
    client.on("data", chunk => { input += chunk; if (input.length > 256) client.destroy(); });
    client.on("end", () => {
      if (current()) acceptHint(input, receive);
      client.end(reply);
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(socket(dir), resolve);
  });
  try {
    chmodSync(socket(dir), 0o600);
    const deadline = Date.now() + 5500;
    while (!current() && Date.now() < deadline) await Bun.sleep(40);
    if (current()) await run(current, callback => { receive = callback; });
  } finally {
    server.close();
    if (current()) removeIfUnchanged(file(dir), reply);
  }
}
