import { lstatSync, mkdirSync, readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { createExclusive, removeIfUnchanged } from "../claims/atomic-file";
import { isRecord } from "../core/frontmatter";
import { parseJson } from "../core/json";
import { probeProcess } from "../core/pid-file";
import type { Spawner } from "../trees/prune-background";

export interface PageState {
  pid: number;
  port: number;
  version: string;
  token?: string;
}

export type Health = Omit<PageState, "port">;

export interface ProcessDeps {
  spawner: Spawner;
  health(port: number): Promise<Health | undefined>;
  stop(pid: number): void;
  pause(ms: number): Promise<void>;
}

export interface StartRequest {
  stateDir: string;
  // Where the server runs: the main checkout, which no prune removes from under it.
  cwd: string;
  version: string;
  argv: readonly string[];
}

export type Started = { kind: "reused" | "started" | "replaced"; state: PageState } | { kind: "failed"; reason: string };

export const PORT_BASE = 41_700;
const PORT_SPAN = 200;
const START_WAIT_MS = 15_000;
const POLL_MS = 150;

// The same clone gets the same port, so a link Claude handed out still opens after a restart.
export function pagePort(commonDir: string): number {
  let hash = 2_166_136_261;
  for (const char of commonDir) hash = Math.imul(hash ^ char.charCodeAt(0), 16_777_619) >>> 0;
  return PORT_BASE + (hash % PORT_SPAN);
}

export function mainCheckoutOf(commonDir: string, fallback: string): string {
  return basename(commonDir) === ".git" ? dirname(commonDir) : fallback;
}

export function pluginVersion(toolsDir: string): string {
  try {
    const manifest: unknown = JSON.parse(readFileSync(join(toolsDir, "..", "..", "..", ".claude-plugin", "plugin.json"), "utf8"));
    return typeof manifest === "object" && manifest !== null && "version" in manifest && typeof manifest.version === "string" ? manifest.version : "unknown";
  } catch {
    return "unknown";
  }
}

const stateFile = (dir: string) => join(dir, "running.json");
const readyFile = (dir: string, token: string) => join(dir, `starting-${token}.json`);
const CHANGED = "page server state changed or cannot be verified; reopen the board";
const TOKEN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function readState(path: string): PageState | undefined {
  const file = lstatSync(path, { throwIfNoEntry: false });
  if (!file) return;
  if (!file.isFile()) throw Error(CHANGED);
  const raw = readFileSync(path, "utf8");
  const value = parseJson(raw);
  if (!isRecord(value)) throw Error(CHANGED);
  const { pid, port, version, token } = value;
  if (typeof pid !== "number" || !Number.isInteger(pid) || pid < 1 || pid > 2_147_483_647 ||
      typeof port !== "number" || !Number.isInteger(port) || port < 1 || port > 65_535 ||
      typeof version !== "string" || !version ||
      (token !== undefined && (typeof token !== "string" || !TOKEN.test(token)))) throw Error(CHANGED);
  const state = { pid, port, version, token };
  if (raw !== JSON.stringify(state)) throw Error(CHANGED);
  return state;
}

export function currentPage(dir: string, state: PageState): boolean {
  try { return JSON.stringify(readState(stateFile(dir))) === JSON.stringify(state); }
  catch { return false; }
}

export function clearPageState(dir: string, state: PageState): void {
  if (currentPage(dir, state)) removeIfUnchanged(stateFile(dir), JSON.stringify(state));
}

// A detached child can bind after its launcher has timed out, so only the launcher may admit it.
export async function admitPage(dir: string, state: PageState, managed: boolean): Promise<boolean> {
  if (!state.token || !TOKEN.test(state.token)) return false;
  mkdirSync(dir, { recursive: true });
  const text = JSON.stringify(state);
  if (!managed) return createExclusive(stateFile(dir), text, state.token);
  const ready = readyFile(dir, state.token);
  if (!createExclusive(ready, text, state.token)) return false;
  try {
    return !!await waitFor(async () => currentPage(dir, state) || undefined, { pause: (ms) => Bun.sleep(ms) });
  } finally { removeIfUnchanged(ready, text); }
}

const exited = (pid: number) => probeProcess(pid) === "gone";

function matches(state: PageState, health: Health | undefined): boolean {
  return health?.pid === state.pid && health.version === state.version && health.token === state.token;
}

export async function ensurePageServer(request: StartRequest, deps: ProcessDeps): Promise<Started> {
  const { stateDir, version } = request;
  try {
    const running = readState(stateFile(stateDir));
    const live = running && !exited(running.pid);
    if (running && live) {
      const health = await deps.health(running.port);
      if (!matches(running, health) || !currentPage(stateDir, running)) {
        return { kind: "failed", reason: CHANGED };
      }
      if (running.version === version) return { kind: "reused", state: running };
      deps.stop(running.pid);
      if (!await waitFor(async () => exited(running.pid) || undefined, deps)) {
        return { kind: "failed", reason: "the previous page server did not exit" };
      }
    }
    if (running) clearPageState(stateDir, running);
    if (readState(stateFile(stateDir))) return { kind: "failed", reason: CHANGED };
    return await launchPage(request, deps, live ? "replaced" : "started");
  } catch { return { kind: "failed", reason: CHANGED }; }
}

// It outlives the session that opened it and works for none, so it carries no session's id.
const NOBODY = { CLAUDE_CODE_SESSION_ID: undefined, CODEX_THREAD_ID: undefined };

async function launchPage(request: StartRequest, deps: ProcessDeps, kind: "started" | "replaced"): Promise<Started> {
  const { stateDir, cwd, version } = request;
  mkdirSync(stateDir, { recursive: true });
  const token = crypto.randomUUID();
  const log = join(stateDir, "server.log");
  const pid = deps.spawner([...request.argv, "--launch", token], { cwd, logFile: log, env: NOBODY });
  if (pid === undefined) return { kind: "failed", reason: "could not start the page server" };
  const ready = readyFile(stateDir, token);
  const state = await waitFor(async () => {
    const written = readState(ready);
    if (!written || written.pid !== pid || written.version !== version || written.token !== token) return;
    return matches(written, await deps.health(written.port)) ? written : undefined;
  }, deps);
  if (!state) return { kind: "failed", reason: `the page server didn't answer within ${START_WAIT_MS / 1000} s; see ${log}` };
  const text = JSON.stringify(state);
  if (exited(pid) || JSON.stringify(readState(ready)) !== text || !createExclusive(stateFile(stateDir), text, token)) {
    return { kind: "failed", reason: CHANGED };
  }
  return { kind, state };
}

async function waitFor<T>(check: () => Promise<T | undefined>, deps: Pick<ProcessDeps, "pause">): Promise<T | undefined> {
  const deadline = Date.now() + START_WAIT_MS;
  for (let waited = 0; waited < START_WAIT_MS && Date.now() < deadline; waited += POLL_MS) {
    const value = await check();
    if (value !== undefined) return Date.now() < deadline ? value : undefined;
    await deps.pause(POLL_MS);
  }
  return undefined;
}
