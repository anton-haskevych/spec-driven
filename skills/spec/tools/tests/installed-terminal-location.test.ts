import { expect, test } from "bun:test";
import type { Runner } from "../core/run";
import { newWindow, placedAncestor, terminalLocation } from "./installed-terminal-location";

const start = "Sat Dec 12 09:07:32 2026";
const issued = Date.parse(start + " UTC") / 1000;

function placement(program: "iTerm.app" | "Apple_Terminal") {
  const app = program === "iTerm.app" ? "/Applications/iTerm.app/Contents/MacOS/iTerm2"
    : "/System/Applications/Utilities/Terminal.app/Contents/MacOS/Terminal";
  const env = (session: string) => ({ TERM_PROGRAM: program,
    [program === "iTerm.app" ? "ITERM_SESSION_ID" : "TERM_SESSION_ID"]: session });
  const rows = new Map<number, string>([
    [100, "100 1 ?? " + start + " " + app],
    [200, "200 100 ttys003 " + start + " /bin/zsh"],
    [201, "201 200 ttys003 " + start + " /tools/bun"],
    [300, "300 100 ttys006 " + start + " /bin/zsh"],
    [301, "301 300 ttys006 " + start + " /tools/bun"],
    [302, "302 301 ttys006 " + start + " /tools/claude"],
  ]);
  const runner: Runner = { run(argv) {
    const pid = Number(argv.at(-1));
    expect(argv).toEqual(["/bin/ps", "-ww", "-o", "pid=,ppid=,tty=,lstart=,comm=", "-p", String(pid)]);
    return { code: rows.has(pid) ? 0 : 1, stdout: (rows.get(pid) ?? "") + "\n", stderr: "" };
  } };
  const sender = terminalLocation(env("origin"), 201, runner);
  const receiver = terminalLocation(env("new"), 301, runner);
  if (!sender || !receiver) throw Error("Invalid process fixture");
  return { sender, receiver, rows, runner, env };
}

test.each(["iTerm.app", "Apple_Terminal"] as const)("placement in %s requires a new terminal and a live SDK descendant", name => {
  const { sender, receiver, rows, runner } = placement(name);
  const source = sender.location;
  expect(newWindow(source, receiver, issued)).toBeTrue();
  for (const change of [{ tty: source.tty }, { session: source.session }, { app: 101 }, { start: "different" }])
    expect(newWindow(source, { ...receiver, location: { ...receiver.location, ...change } }, issued)).toBeFalse();
  expect(newWindow(source, receiver, issued + 1)).toBeFalse();
  const peer = { pid: 302, procStart: start };
  expect(placedAncestor(peer, receiver, runner)).toBeTrue();
  expect(placedAncestor({ ...peer, procStart: "reused" }, receiver, runner)).toBeFalse();
  rows.set(302, "302 300 ttys006 " + start + " /tools/claude");
  expect(placedAncestor(peer, receiver, runner)).toBeFalse();
  rows.set(302, "302 301 ttys003 " + start + " /tools/claude");
  expect(placedAncestor(peer, receiver, runner)).toBeFalse();
  rows.set(302, "302 301 ttys006 " + start + " /tools/claude");
  rows.set(301, "301 300 ttys006 Sat Dec 12 10:00:00 2026 /tools/bun");
  expect(placedAncestor(peer, receiver, runner)).toBeFalse();
});

test("unsupported, headless and mismatched process chains cannot establish placement", () => {
  const { env, rows, runner } = placement("iTerm.app");
  const valid = env("origin");
  for (const bad of [{}, env(""), { ...valid, TMUX: "sentinel" }, { ...valid, KITTY_WINDOW_ID: "1" },
    { ...valid, ORCA_CLI_COMMAND: "/bin/orca" }, { ...valid, TERM_PROGRAM: "Apple_Terminal" }])
    expect(terminalLocation(bad, 201, runner)).toBeUndefined();
  for (const row of ["201 200 ??", "201 200 ttys006", "201 202 ttys003", "201 201 ttys003"]) {
    rows.set(201, row + " " + start + " /tools/bun");
    expect(terminalLocation(valid, 201, runner)).toBeUndefined();
  }
  rows.set(201, "201 200 ttys003 " + start + " /tools/bun");
  rows.set(100, "100 1 ?? " + start + " /other/iTerm2");
  expect(terminalLocation(valid, 201, runner)).toBeUndefined();
});
