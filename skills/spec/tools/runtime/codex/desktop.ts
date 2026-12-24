import type { AsyncRunner } from "../../core/run";

// Codex Desktop on a Mac, as far as a command can see it. It is started by a server that ships inside the app.

const INSIDE_THE_APP = /\/(ChatGPT|Codex)\.app\/Contents\//;
const APP = "com.openai.codex";
const LIMIT = { timeoutMs: 5_000 };

export async function isInsideDesktop(runner: AsyncRunner, pid = process.pid): Promise<boolean> {
  const listed = await runner.run(["ps", "-axo", "pid=,ppid=,comm="], LIMIT);
  const processes = new Map(listed.stdout.split("\n").flatMap((line) => {
    const [, id, parent, command = ""] = /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line) ?? [];
    return id === undefined ? [] : [[Number(id), { parent: Number(parent), command }] as const];
  }));
  for (let at = processes.get(pid); at; at = processes.get(at.parent)) if (INSIDE_THE_APP.test(at.command)) return true;
  return false;
}

// No Apple event, so macOS asks the user nothing.
const FRONT = `ObjC.import("AppKit"); function run([pid]) {
  if (pid) return String($.NSRunningApplication.runningApplicationWithProcessIdentifier(Number(pid)).activateWithOptions(2));
  const front = $.NSWorkspace.sharedWorkspace.frontmostApplication;
  return front.processIdentifier + " " + ObjC.unwrap(front.bundleIdentifier);
}`;

// Opening a chat brings the app to the front, also when it is asked not to. Whoever was in front before gets that back once.
export async function openInDesktop(runner: AsyncRunner, link: string): Promise<{ ok: boolean; giveBack(): Promise<void> }> {
  const script = async (...args: string[]) => (await runner.run(["osascript", "-l", "JavaScript", "-e", FRONT, ...args], LIMIT)).stdout.trim().split(" ");
  const [before, app] = await script();
  const opened = await runner.run(["open", "-g", link], LIMIT);
  return {
    ok: opened.code === 0,
    async giveBack() {
      if (!before || !app || app === APP) return;
      const [, now] = await script();
      if (now === APP) await script(before);
    },
  };
}
