import { chmodSync, unlinkSync, lstatSync, mkdirSync, realpathSync } from "node:fs";
import { createConnection, createServer } from "node:net";
import { join } from "node:path";
import { acquireClaimLock, createExclusive, readIfPresent, removeIfUnchanged } from "../claims/atomic-file";
import type { Env } from "../core/env";
import { systemRunner } from "../core/run";
import { validStart, psProcStarts } from "../sessions/proc-starts";

interface Package { root: string; revision: string }
function accessScope(env: Env) {
  const keys = ["HOME", "PATH", "SSH_AUTH_SOCK", "CLAUDE_CONFIG_DIR", "GIT_CONFIG_GLOBAL", "GIT_CONFIG_NOSYSTEM",
    "GIT_ALLOW_PROTOCOL", "XDG_CONFIG_HOME", "NO_PROXY", "ALL_PROXY", "HTTP_PROXY", "HTTPS_PROXY"];
  return Bun.CryptoHasher.hash("sha256", JSON.stringify(keys.map(key => env[key] || "")), "hex");
}

interface Instance extends Package { access: string; pid: number; started: string; nonce: string; protocol: 1 }
const file = (dir: string) => join(dir, "coordinator.json");
const socket = (dir: string) => join(dir, "c.sock");
const startTime = (pid: number) => psProcStarts(systemRunner)([pid]).get(pid)?.[0];

function readInstance(text: string, pkg?: Package): Instance | undefined {
  const value = JSON.parse(text);
  if (value?.protocol === 1 && typeof value.root === "string" && /^sha256:[0-9a-f]{64}$/.test(value.revision)
    && (!pkg || (value.root === pkg.root && value.revision === pkg.revision))
    && Number.isSafeInteger(value.pid) && value.pid > 1 && typeof value.started === "string" && validStart(value.started)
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

function probe(dir: string, input = "", refused?: () => void): Promise<string> {
  return new Promise(resolve => {
    const client = createConnection(socket(dir));
    client.once("connect", () => client.end(input));
    let reply = "";
    client.setTimeout(1000, () => client.destroy());
    client.on("data", chunk => { reply += chunk; if (reply.length > 4096) client.destroy(); });
    client.once("end", () => resolve(reply));
    client.once("error", error => {
      if ("code" in error && error.code === "ECONNREFUSED") refused?.();
      resolve("");
    });
    client.once("close", () => resolve(""));
  });
}

export async function liveMonitor(dir: string, pkg: Package, grant: string) {
  const instance = await confirmedCoordinator(dir, pkg);
  if (!instance) return;
  const prefix = instance.nonce + " ";
  const response = await probe(dir, "status " + grant);
  if (response.startsWith(prefix) && readIfPresent(file(dir)) === JSON.stringify(instance)) return response.slice(prefix.length);
}

export async function confirmedCoordinator(dir: string, pkg: Package) {
  const saved = readIfPresent(file(dir));
  if (!saved) return;
  const instance = readInstance(saved, pkg);
  if (instance && startTime(instance.pid) === instance.started && await probe(dir) === saved
    && readIfPresent(file(dir)) === saved) return instance;
}

function departed(instance: Instance) {
  const start = startTime(instance.pid);
  if (start) return validStart(start) && Date.parse(start + " UTC") !== Date.parse(instance.started + " UTC");
  try { process.kill(instance.pid, 0); }
  catch (error) { return error instanceof Error && "code" in error && error.code === "ESRCH"; }
  return false;
}

async function clearSocket(dir: string, current: () => boolean) {
  const path = socket(dir);
  const old = lstatSync(path, { bigint: true, throwIfNoEntry: false });
  if (!old) return true;
  if (!old.isSocket() || old.uid !== BigInt(process.getuid!())) return false;
  let refused = false;
  await probe(dir, "", () => { refused = true; });
  const next = lstatSync(path, { bigint: true, throwIfNoEntry: false });
  if (!refused || !current() || !next?.isSocket() || next.ino !== old.ino || next.ctimeNs !== old.ctimeNs) return false;
  unlinkSync(path);
  return true;
}

export async function ensureCoordinator(dir: string, pkg: Package, env: Env, retry?: { saved: string; remaining: number }) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const info = lstatSync(dir);
  if (!info.isDirectory() || realpathSync(dir) !== dir || info.uid !== process.getuid?.() || (info.mode & 0o077)) return;
  const lock = acquireClaimLock(join(dir, "coordinator-start"));
  if (!lock) return;
  try {
    const saved = readIfPresent(file(dir));
    if (retry && retry.saved !== saved) return;
    if (saved !== undefined) {
      const prior = readInstance(saved);
      if (!prior || !departed(prior)) {
        const live = await confirmedCoordinator(dir, pkg);
        return live?.access === accessScope(env) ? live : undefined;
      }
    }
    if (!await clearSocket(dir, lock.current) || !lock.current()) return;
    if (saved !== undefined && !removeIfUnchanged(file(dir), saved)) return;
    const nonce = crypto.randomUUID();
    const child = Bun.spawn([process.execPath, join(pkg.root, "skills/spec/tools/commands/crew/coordinator-main.ts"), nonce, pkg.revision, "--serve", String(retry?.remaining ?? 3)],
      { cwd: pkg.root, env, detached: true, stdin: "ignore", stdout: "ignore", stderr: "ignore" });
    child.unref();
    const until = Date.now() + 5000;
    while (Date.now() < until && child.exitCode === null && lock.current()) {
      await Bun.sleep(40);
      const reply = await probe(dir);
      if (!reply) continue;
      const ready = readInstance(reply, pkg);
      if (ready?.access !== accessScope(env) || ready.pid !== child.pid || ready.nonce !== nonce || startTime(child.pid) !== ready.started || !lock.current()) return;
      if (!createExclusive(file(dir), reply, nonce)) return;
      const confirmed = await confirmedCoordinator(dir, pkg);
      return confirmed && saved !== undefined ? { ...confirmed, recovered: true } : confirmed;
    }
  } finally { lock.release(); }
}

// Only the confirmed parent can leave a restartable receipt. A clean drain removes it.
export async function supervise(dir: string, pkg: Package, nonce: string, pid: number, remaining: number) {
  if (!Number.isInteger(remaining) || remaining < 1 || remaining > 3) return;
  while (process.ppid === pid) await Bun.sleep(500);
  const saved = readIfPresent(file(dir));
  const parent = saved && readInstance(saved, pkg);
  if (!parent || parent.pid !== pid || parent.nonce !== nonce) return;
  await Bun.sleep(250 * 2 ** (3 - remaining));
  if (departed(parent)) await ensureCoordinator(dir, pkg, process.env, { saved, remaining: remaining - 1 });
}

export async function serveCoordinator(dir: string, pkg: Package, nonce: string,
  run: (current: () => boolean, listen: (receive: (hint: Hint) => void, report?: (grant: string) => string | undefined) => void, drain: (idle: () => boolean) => boolean) => Promise<void>) {
  const started = startTime(process.pid);
  if (!started || !/^[0-9a-f-]{36}$/.test(nonce)) return;
  const reply = JSON.stringify({ protocol: 1, access: accessScope(process.env), ...pkg, nonce, started, pid: process.pid });
  let status: ((grant: string) => string | undefined) | undefined;
  let receive = (_hint: Hint) => {};
  const current = () => readIfPresent(file(dir)) === reply;
  function drain(idle: () => boolean) {
    const lock = acquireClaimLock(join(dir, "coordinator-start"));
    if (!lock) return false;
    try {
      if (!idle() || !lock.current() || !removeIfUnchanged(file(dir), reply)) return false;
      server.close();
      return true;
    } finally { lock.release(); }
  }
  const server = createServer({ allowHalfOpen: true }, client => {
    let input = "";
    client.setTimeout(1000, () => client.destroy());
    client.on("error", () => client.destroy());
    client.on("data", chunk => { input += chunk; if (input.length > 256) client.destroy(); });
    client.on("end", () => {
      if (current() && input.startsWith("status ")) {
        client.end(nonce + " " + (status?.(input.slice(7)) ?? ""));
        return;
      }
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
    if (current()) {
      await run(current, (callback, report) => { receive = callback; status = report; }, drain);
      if (current()) removeIfUnchanged(file(dir), reply);
    }
  } finally {
    if (server.listening) server.close();
  }
}
