import { isDeepStrictEqual } from "node:util";
import type { Env } from "../core/env";
import type { Runner } from "../core/run";
import { pickTerminal } from "../launch/terminal";
import { sameStart } from "../sessions/live";
import { validStart } from "../sessions/proc-starts";

const apps = {
  iTerm: "/Applications/iTerm.app/Contents/MacOS/iTerm2",
  Terminal: "/System/Applications/Utilities/Terminal.app/Contents/MacOS/Terminal",
};

function processRow(pid: number, runner: Runner) {
  if (!Number.isSafeInteger(pid) || pid < 2) return;
  const result = runner.run(["/bin/ps", "-ww", "-o", "pid=,ppid=,tty=,lstart=,comm=", "-p", String(pid)],
    { env: { TZ: "UTC", LC_ALL: "C" }, timeoutMs: 1000 });
  if (result.code || result.stderr) return;
  const [, id, ppid, tty, start, command] =
    /^\s*(\d+)\s+(\d+)\s+(\S+)\s+(\w+\s+\w+\s+\d+\s+\d\d:\d\d:\d\d\s+\d{4})\s+([^\r\n]+)$/.exec(result.stdout.trim()) ?? [];
  if (Number(id) !== pid || !ppid || !tty || !start || !validStart(start) || !command) return;
  return { pid, parent: Number(ppid), tty, start, command };
}

export function terminalLocation(env: Env, pid: number, runner: Runner) {
  const terminal = pickTerminal(env);
  if ((terminal !== "iTerm" && terminal !== "Terminal") || env.KITTY_WINDOW_ID) return;
  const session = terminal === "iTerm" ? env.ITERM_SESSION_ID : env.TERM_SESSION_ID;
  return terminalTrace(terminal, session, pid, runner);
}

export function terminalTrace(terminal: keyof typeof apps, session: string | undefined, pid: number, runner: Runner) {
  if (!session || !/^[A-Za-z0-9:_-]{1,150}$/.test(session)) return;
  const child = processRow(pid, runner);
  if (!child || !/^ttys\d+$/.test(child.tty)) return;
  let current = child;
  for (let i = 0; i < 12; i++) {
    const parent = processRow(current.parent, runner);
    if (!parent) return;
    if (parent.command === apps[terminal]) {
      const location = { terminal, session, tty: child.tty, app: parent.pid, start: parent.start } as const;
      return { location, child, shell: current };
    }
    if (parent.tty !== child.tty) return;
    current = parent;
  }
}

export type Location = NonNullable<ReturnType<typeof terminalLocation>>;

export function newWindow(sender: Location["location"], receiver: Location, issued: number) {
  const { tty, session, ...app } = receiver.location;
  const { tty: from, session: original, ...expected } = sender;
  return tty !== from && session !== original && isDeepStrictEqual(app, expected)
    && [receiver.child, receiver.shell].every(row => Date.parse(row.start + " UTC") >= issued * 1000);
}

export function placedAncestor(peer: { pid: number; procStart: string }, receiver: Location, runner: Runner) {
  let row = processRow(peer.pid, runner);
  if (!row || !sameStart(row.start, peer.procStart)) return false;
  for (let i = 0; i < 12; i++) {
    if (row.tty !== receiver.location.tty) return false;
    const parent = processRow(row.parent, runner);
    if (!parent) return false;
    if (parent.pid === receiver.child.pid) return isDeepStrictEqual(parent, receiver.child);
    row = parent;
  }
  return false;
}
