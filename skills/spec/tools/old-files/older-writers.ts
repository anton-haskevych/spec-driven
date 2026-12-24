import { lstatSync, mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { createExclusive, readIfPresent, removeIfUnchanged } from "../claims/atomic-file";
import { isRecord } from "../core/frontmatter";
import { stateDirIn } from "../core/git";
import { parseJson } from "../core/json";
import { probeProcess } from "../core/pid-file";
import type { Result } from "../core/result";
import { forgetOwner, recordedOwner, recordedState, recordOwner } from "../workspaces/owner-record";
import { isOwner, ownerNow, type OwnerState } from "../workspaces/process-owner";

// Versions up to 2.101 wrote to a clone under a file of their own, any number of them at once, and none of them while
// `workspace.lock` was there. A move takes that lock, so none of them writes what is being moved. This version takes
// neither for its own commands.

const LOCK = "workspace.lock", WRITER = "workspace.legacy-";
const KEY = "[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}";
const WRITER_FILE = new RegExp(`^(${WRITER}([1-9]\\d*)-(${KEY}))(?:\\.lock|\\.tmp-${KEY})?$`);
// The lock names its holder in its text. One that was publishing put its process before the key.
const LOCK_TEXT = new RegExp(`^(?:publish-([1-9]\\d*)-)?(${KEY})(?:[|:]|$)`);
// How long for a writer of an older version, and for whoever has the lock: another command of this version moves the same
// files then, and asks the remote meanwhile.
const PATIENCE = { writer: 1_500, lock: 45_000 };
// No command writes for that long.
const FORGOTTEN_MS = 60 * 60_000;

export async function withoutOlderWriters<T>(commonDir: string, work: () => Result<T> | Promise<Result<T>>, patience = PATIENCE): Promise<Result<T>> {
  const dir = stateDirIn(commonDir), key = crypto.randomUUID(), lock = join(dir, LOCK);
  mkdirSync(dir, { recursive: true });
  recordOwner(dir, key);
  let isOurs = false;
  const take = () => isOurs = createExclusive(lock, key, key);
  try {
    const holder = await untilFree(() => take() ? undefined : lockHolder(dir) ?? (take() ? undefined : "another command took it first"), Date.now() + patience.lock);
    if (holder !== undefined) return { ok: false, reason: `another command is still at it · ${holder}` };
    const writer = await untilFree(() => olderWriter(dir), Date.now() + patience.writer);
    return writer === undefined ? await work() : { ok: false, reason: `a command of an older version is still writing here · ${writer}` };
  } finally {
    // Its record stays with a lock that can't be removed, so that the next one can clear it.
    if (!isOurs || removeIfUnchanged(lock, key)) forgetOwner(dir, key);
  }
}

// Why it is still held after all that patience.
async function untilFree(look: () => string | undefined, until: number): Promise<string | undefined> {
  for (let delay = 8; ; delay = Math.min(120, delay * 2)) {
    const reason = look();
    if (reason === undefined || Date.now() >= until) return reason;
    await Bun.sleep(delay);
  }
}

// Clears a lock whose process is gone. Undefined: it is free now.
function lockHolder(dir: string): string | undefined {
  const file = join(dir, LOCK), text = readIfPresent(file);
  if (text === undefined) return undefined;
  const [, pid, key] = LOCK_TEXT.exec(text) ?? [];
  const state = stateOf(dir, LOCK, { key, pid });
  if (state.kind === "held") return `spec-board/${LOCK}: ${state.reason}`;
  if (removeIfUnchanged(file, text)) forget(dir, key);
  return undefined;
}

function olderWriter(dir: string): string | undefined {
  for (const name of readdirSync(dir)) {
    if (!name.startsWith(WRITER)) continue;
    const [, base = name, pid, key] = WRITER_FILE.exec(name) ?? [];
    const state = stateOf(dir, name, { key, pid });
    if (state.kind === "held") return `spec-board/${name}: ${state.reason}`;
    // Nobody else ever uses this name, so its side files go with it.
    for (const file of readdirSync(dir)) if (file.startsWith(base)) rmSync(join(dir, file), { recursive: true, force: true });
    forget(dir, key);
  }
  return undefined;
}

// Without a record its process number has to do, and without that its age. Otherwise one that nobody knows would stop the
// move for good.
function stateOf(dir: string, name: string, { key, pid }: { key?: string; pid?: string }): OwnerState {
  const pass = key === undefined ? undefined : passOf(dir, key);
  if (pass) return ownerNow(pass.owner);
  if (key !== undefined && recordedOwner(dir, key)) return recordedState(dir, key);
  const isGone = pid === undefined ? Date.now() - (lstatSync(join(dir, name), { throwIfNoEntry: false })?.mtimeMs ?? 0) > FORGOTTEN_MS : probeProcess(Number(pid)) === "gone";
  return isGone ? { kind: "abandoned" } : { kind: "held", reason: pid === undefined ? "no record of who left it" : `made by process ${pid}` };
}

// Versions before 2.98 recorded crew passes only, as `pass-<run>-<key>`.
function passOf(dir: string, key: string) {
  const name = readdirSync(dir).find((each) => each.startsWith("pass-") && each.endsWith("-" + key));
  const pass = name === undefined ? undefined : parseJson(readFileSync(join(dir, name), "utf8"));
  const owner = isRecord(pass) && isRecord(pass.launcher) && pass.launcher.nonce === key ? pass.launcher : undefined;
  return name !== undefined && isOwner(owner) ? { name, owner } : undefined;
}

function forget(dir: string, key: string | undefined): void {
  if (key === undefined) return;
  const pass = passOf(dir, key);
  if (pass) rmSync(join(dir, pass.name), { force: true });
  forgetOwner(dir, key);
}
