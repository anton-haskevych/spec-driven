import { dlopen } from "bun:ffi";
import { createHash } from "node:crypto";
import { closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, realpathSync, rmdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { createExclusive } from "../claims/atomic-file";
import { isRecord } from "../core/frontmatter";
import { parseJson } from "../core/json";
import type { Result } from "../core/result";
import { sameSource, sessionKey } from "../runtime/identity";
import type { SessionSnapshot } from "../runtime/sessions";
import type { ProcessSession } from "./live";
import { CLAUDE_CODE_SOURCE } from "./own";
import { validStart } from "./proc-starts";

type Process = Pick<ProcessSession, "pid" | "procStart">;
type Processes = ReadonlyMap<string, Process>;
interface Scope {
  path: string;
  branch: string;
  common: string;
  generation: string;
}

const changed = { ok: false, reason: "fresh workspace evidence changed; preserve the checkout" } as const;
const good = { ok: true, value: true } as const;
const marker = /-fresh-[a-f0-9]{64}$/;

function digest(...parts: unknown[]): string {
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex");
}

function fingerprint(key: string, { pid, procStart }: Process): string {
  return digest(key, pid, procStart);
}

function suffix(scope: Scope, identity: string, nonce: string, processes: string[]): string {
  return "-fresh-" + digest(2, scope.path, scope.common, scope.branch, scope.generation, identity, nonce, processes);
}

function physical(path: string): string {
  const entry = lstatSync(path, { bigint: true });
  if (!entry.isDirectory() || realpathSync(path) !== path || entry.ino <= 0n || entry.birthtimeNs <= 0n) throw Error(changed.reason);
  return [entry.dev, entry.ino, entry.birthtimeNs].join("/");
}

function regular(file: string): string {
  const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const entry = fstatSync(fd);
    if (!entry.isFile() || entry.nlink !== 1 || entry.size > 1024 * 1024) throw Error(changed.reason);
    return readFileSync(fd, "utf8");
  } finally { closeSync(fd); }
}

function receiptFile({ common, path }: Scope): string {
  const link = join(path, ".git");
  const admin = /^gitdir: ([^\n]+)\n$/.exec(regular(link))?.[1];
  if (!admin || dirname(admin) !== join(common, "worktrees") || realpathSync(admin) !== admin
    || regular(join(admin, "gitdir")) !== link + "\n") throw Error(changed.reason);
  return join(admin, "spec-fresh-workspace.json");
}

function record(scope: Scope, identity: string, text: string): Result<true> {
  const failed = { ok: false, reason: "created " + scope.path + " but could not verify its receipt; preserve the checkout" } as const;
  try {
    if (physical(scope.path) !== identity) return changed;
    const file = receiptFile(scope);
    return createExclusive(file, text, crypto.randomUUID()) && regular(file) === text && physical(scope.path) === identity ? good : failed;
  } catch { return failed; }
}

// Darwin lstart only distinguishes seconds. Exclude the current second even for a matching PID.
function earlierProcesses(initial: Processes) {
  const second = Math.floor(Date.now() / 1000) * 1000;
  const processes = [];
  for (const [key, proc] of initial) {
    // Date.parse can interpret Linux start ticks such as "2001" as a calendar year.
    if (validStart(proc.procStart) && Date.parse(proc.procStart + " UTC") < second) processes.push(fingerprint(key, proc));
  }
  return processes.sort();
}

// Ordinary rename can replace an existing empty directory even after a successful absence check.
function publishExclusive(stage: string, path: string): boolean {
  if (process.platform === "darwin") {
    const RENAME_EXCL = 4;
    const lib = dlopen("/usr/lib/libSystem.B.dylib", { renamex_np: { args: ["cstring", "cstring", "u32"], returns: "i32" } });
    try { return lib.symbols.renamex_np(stage, path, RENAME_EXCL) === 0; }
    finally { lib.close(); }
  }
  if (process.platform === "linux") {
    const AT_FDCWD = -100, RENAME_NOREPLACE = 1;
    const lib = dlopen("libc.so.6", { renameat2: { args: ["i32", "cstring", "i32", "cstring", "u32"], returns: "i32" } });
    try { return lib.symbols.renameat2(AT_FDCWD, stage, AT_FDCWD, path, RENAME_NOREPLACE) === 0; }
    finally { lib.close(); }
  }
  return false;
}

interface Reservation {
  path: string;
  current(): boolean;
  record(): Result<true>;
}

export function allocateFreshWorkspace(request: Scope, initial: Processes) {
  const scope = { ...request };
  const processes = earlierProcesses(initial);
  const nonce = crypto.randomUUID();
  const stage = scope.path + "-stage-" + crypto.randomUUID();
  let used = false;
  return {
    path: stage,
    reserve(target: string, checkPath: (path: string) => Result<true>): Result<Reservation> {
      if (used || target !== stage || stage.includes("\0")) return changed;
      used = true;
      try {
        if (realpathSync(dirname(stage)) !== dirname(stage)) return changed;
        mkdirSync(stage, { mode: 0o700 });
        const identity = physical(stage);
        const path = scope.path + suffix(scope, identity, nonce, processes);
        let published = false;
        try {
          const checked = checkPath(path);
          if (!checked.ok) return checked;
          if (physical(stage) !== identity || readdirSync(stage).length) return changed;
          published = publishExclusive(stage, path);
          if (!published || physical(path) !== identity) return changed;
        } finally {
          if (!published && physical(stage) === identity) rmdirSync(stage);
        }
        const text = JSON.stringify({ schema: 2, identity, nonce, processes });
        return { ok: true, value: {
          path,
          current: () => physical(path) === identity && !readdirSync(path).length,
          record: () => record({ ...scope, path }, identity, text),
        } };
      } catch {
        return { ok: false, reason: "cannot reserve fresh workspace from " + stage };
      }
    },
  };
}

function readProof(scope: Scope) {
  const identity = physical(scope.path);
  const file = receiptFile(scope);
  const text = regular(file);
  const value = parseJson(text);
  if (!isRecord(value) || value.schema !== 2 || value.identity !== identity || typeof value.nonce !== "string"
    || !Array.isArray(value.processes) || !value.processes.every((item) => typeof item === "string")) return;
  const { nonce, processes } = value;
  const path = scope.path.replace(marker, "");
  if (scope.path !== path + suffix({ ...scope, path }, identity, nonce, processes)
    || text !== JSON.stringify({ schema: 2, identity, nonce, processes })) return;
  return { processes: new Set<string>(processes), current: () =>
    physical(scope.path) === identity && receiptFile(scope) === file && regular(file) === text };
}

// Physical launch exclusion cannot detect a later retarget of an unreported launch alias.
export function freshWorkspaceProof(scope: Scope) {
  let proof: ReturnType<typeof readProof>;
  let removed = false;
  function verify(): Result<true> {
    if (!proof) return good;
    try {
      const stable = removed ? !lstatSync(scope.path, { throwIfNoEntry: false }) : proof.current();
      return stable ? good : changed;
    } catch { return changed; }
  }
  return {
    didRemove() { removed = true; },
    verify,
    directories(input: {
      snapshot: SessionSnapshot;
      startDirs: ReadonlyMap<string, string>;
      claudeProcesses: Processes;
    }): ReadonlyMap<string, string | null> {
      const dirs = new Map<string, string | null>(input.startDirs);
      if (!marker.test(scope.path)) return dirs;
      try {
        if (!removed) proof ??= readProof(scope);
        if (!proof || !verify().ok) return dirs;
      } catch { return dirs; }
      for (const { ref } of input.snapshot.sessions) {
        const key = sessionKey(ref);
        const proc = input.claudeProcesses.get(key);
        if (!sameSource(ref.source, CLAUDE_CODE_SOURCE) || dirs.has(key) || !proc) continue;
        if (validStart(proc.procStart) && proof.processes.has(fingerprint(key, proc))) dirs.set(key, null);
      }
      return dirs;
    },
  };
}
