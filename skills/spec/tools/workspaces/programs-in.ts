import { readdirSync, readlinkSync } from "node:fs";
import { basename, sep } from "node:path";
import type { Result } from "../core/result";
import type { Runner } from "../core/run";

// Programs that work in a folder, run from it or were given a path in it. Sessions of an app are only some of them: a server
// somebody left running has no session.

const ASK_MS = 20_000;

interface Use { pid: number; name?: string; path: string }

export function programsIn(folder: string, runner: Runner): Result<string[]> {
  const uses = process.platform === "linux" ? usesInProc() : usesByLsof(runner);
  const listed = runner.run(["ps", "-axww", "-o", "pid=,command="], { timeoutMs: ASK_MS });
  // An answer without the process that asks is not a whole one.
  if (!uses.some(({ pid }) => pid === process.pid) || listed.code !== 0) return { ok: false, reason: "the running programs can't be listed" };
  const commands = new Map(listed.stdout.split("\n").flatMap((line) => {
    const [, pid, command] = /^\s*(\d+)\s+(.*)$/.exec(line) ?? [];
    return pid && command ? [[Number(pid), command] as const] : [];
  }));
  const nameOf = ({ pid, name }: Use) => name ?? basename(commands.get(pid)?.split(" ")[0] ?? `process ${pid}`);
  const found = [...uses.filter(({ path }) => path === folder || path.startsWith(folder + sep)).map(nameOf),
    ...[...commands].filter(([, command]) => mentions(command, folder)).map(([pid]) => nameOf({ pid, path: folder }))];
  return { ok: true, value: [...new Set(found)].sort() };
}

// Not one whose name only begins like this one's.
function mentions(command: string, folder: string): boolean {
  for (let at = command.indexOf(folder); at >= 0; at = command.indexOf(folder, at + 1))
    if (!/[\w.-]/.test(command[at + folder.length] ?? " ")) return true;
  return false;
}

// It writes other letters than English ones as numbers unless it is told that a terminal can show them.
function usesByLsof(runner: Runner): Use[] {
  const { stdout } = runner.run(["lsof", "-w", "-d", "cwd,txt", "-F", "pcn"], { timeoutMs: ASK_MS, env: { LC_ALL: "en_US.UTF-8" } });
  let pid = 0, name = "";
  return stdout.split("\n").flatMap((line) => {
    const value = line.slice(1);
    if (line[0] === "p") pid = Number(value);
    if (line[0] === "c") name = value;
    return line[0] === "n" ? [{ pid, name, path: value }] : [];
  });
}

// Somebody else's programs can't be read there, and `ps` still says what they were given.
function usesInProc(): Use[] {
  return readdirSync("/proc").filter((name) => /^\d+$/.test(name)).flatMap((pid) => ["cwd", "exe"].flatMap((link) => {
    try { return [{ pid: Number(pid), path: readlinkSync(`/proc/${pid}/${link}`) }]; } catch { return []; }
  }));
}
