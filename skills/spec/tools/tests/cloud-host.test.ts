import { afterEach, expect, test } from "bun:test";
import { join } from "node:path";
import { cloudOn } from "../commands/crew/worker-hosts";
import { systemTerminal, type TerminalOptions, type TerminalResult } from "../core/run-in-terminal";
import type { RunResult } from "../core/run";
import { cloudHost } from "../runtime/claude/cloud-host";
import { weeklyLimit, weeklyLimitLine } from "../runtime/claude/weekly-limit";
import type { SendGate } from "../runtime/worker-host";
import { createTree, type Tree } from "./tree";

// Claude's cloud as three real starts showed it (2.1.358), with stand-ins for `claude`.

const open: SendGate<unknown> = async (_, issue) => void issue();
const request = { cwd: "/repo", title: "tags execute 1", prompt: "You are a cloud worker." };
const SAID = "Created cloud session: tags\nView: https://claude.ai/code/session_01AbC?from=cli&m=0\nResume with: claude --teleport session_01AbC\n";

const startsWith = (result: TerminalResult | Error, gate = open) => {
  const asked: { argv: readonly string[]; options: TerminalOptions }[] = [];
  const host = cloudHost({ run: async () => { throw Error("not here"); }, terminal: async (argv, options) => { asked.push({ argv, options }); if (result instanceof Error) throw result; return result; } });
  return { asked, outcome: host.start(request, gate) };
};

test("a start asks for Auto mode, since nobody is there to approve, and is known by the whole id that Claude prints", async () => {
  const { asked, outcome } = startsWith({ text: SAID, end: "enough" });
  expect(await outcome).toEqual({ kind: "started", worker: { id: "session_01AbC" } });
  expect(asked[0]).toMatchObject({ argv: ["claude", "--permission-mode", "auto", "--cloud", request.prompt], options: { cwd: "/repo" } });
  const { isEnough } = asked[0]!.options;
  expect([isEnough("View: https://claude.ai/code/session_01A"), isEnough(SAID)]).toEqual([false, true]);
});

test("without an id: a refusal starts nobody, silence may have, and a gate that says no is never passed", async () => {
  expect(await startsWith({ text: "Error: not logged in\n", end: { exit: 1 } }).outcome).toEqual({ kind: "not-started", reason: "claude --cloud ended without a session: Error: not logged in" });
  expect((await startsWith({ text: "", end: "too long" }).outcome).kind).toBe("uncertain");
  expect((await startsWith({ text: "Bye", end: { exit: 0 } }).outcome).kind).toBe("uncertain");
  expect((await startsWith(Error("ENOENT")).outcome).kind).toBe("not-started");
  const { asked, outcome } = startsWith({ text: SAID, end: "enough" }, async () => "another overseer took over");
  expect([await outcome, asked]).toEqual([{ kind: "not-started", reason: "another overseer took over" }, []]);
});

test("a message goes to Claude's id, and only a commit can say that it arrived", async () => {
  const asked: unknown[] = [];
  const sends = (result: Partial<RunResult>, id = "session_01AbC") =>
    cloudHost({ terminal: async () => { throw Error("not here"); }, run: async (argv) => { asked.push(argv); return { code: 0, stdout: "", stderr: "", ...result }; } }).send({ id, title: "t" }, { text: "Message 1\n\nGo on", resume: false }, open);
  expect(await sends({ stdout: "Sent to cloud session.\nSession ID: session_01AbC\n" })).toEqual({ kind: "delivered", turn: "session_01AbC" });
  expect(asked).toEqual([["claude", "-p", "Message 1\n\nGo on", "--cloud", "session_01AbC"]]);
  expect([(await sends({ code: 1, stderr: "no such session" })).kind, (await sends({ code: 124, stderr: "timed out after 60000 ms" })).kind, (await sends({}, "cloud-1a2b3c4d")).kind]).toEqual(["not-delivered", "uncertain", "not-delivered"]);
  expect(asked).toHaveLength(3);
});

test("a worker of another Claude folder is started and written to from there", async () => {
  const folders: unknown[] = [];
  for (const home of ["/work/.claude", "/other/.claude"]) {
    const host = cloudOn({ CLAUDE_CONFIG_DIR: "/work/.claude" }, { run: async (_, { env }) => { folders.push(env); return { text: SAID, end: "enough" }; } }, { run: async (_, options) => { folders.push(options?.env); return { code: 0, stdout: "", stderr: "" }; } }, home);
    await host.start(request, open);
    await host.send({ id: "session_1", title: "" }, { text: "x", resume: false }, open);
  }
  expect(folders).toEqual([{}, {}, { CLAUDE_CONFIG_DIR: "/other/.claude" }, { CLAUDE_CONFIG_DIR: "/other/.claude" }]);
});

test("a real program in a terminal: its words are read as they come, and it is ended once they are enough", async () => {
  const script = String.raw`test -t 1 || exit 9; printf '\033[2J\033[1mView: https://claude.ai/code/sess'; sleep 0.05; printf 'ion_01AbC'; sleep 0.05; printf '?from=cli\r\n\033[0m'; sleep 30`;
  const began = performance.now();
  expect(await systemTerminal.run(["sh", "-c", script], { timeoutMs: 10_000, isEnough: (text) => /session_\w+[?]/.test(text) })).toEqual({ text: "View: https://claude.ai/code/session_01AbC?from=cli\n", end: "enough" });
  expect(performance.now() - began).toBeLessThan(5_000);
  expect(await systemTerminal.run(["sh", "-c", "echo no; exit 3"], { timeoutMs: 10_000, isEnough: () => false })).toEqual({ text: "no\n", end: { exit: 3 } });
  expect((await systemTerminal.run(["sleep", "30"], { timeoutMs: 50, isEnough: () => false })).end).toBe("too long");
});

let folder: Tree | undefined;
afterEach(() => { folder?.cleanup(); folder = undefined; });

test("the weekly limit is shown with its age, and is not known when it is old, over, missing or of another shape", () => {
  const NOW = Date.parse("2026-12-23T09:28:00Z"), MINUTE = 60_000;
  const tree = folder = createTree("weekly-");
  const said = (fetchedAtMs: unknown, seven_day: unknown) => {
    tree.write(".claude.json", JSON.stringify({ cachedUsageUtilization: { fetchedAtMs, utilization: { seven_day } } }));
    return weeklyLimitLine(weeklyLimit(tree.root, NOW), NOW);
  };
  const week = { utilization: 70, utilization_precise: 69.8, resets_at: "2026-12-23T13:00:00+00:00" };
  expect(said(NOW - 28 * MINUTE, week)).toBe("Weekly Claude limit: 70% used, as of 28 min ago");
  expect(said(NOW - 190 * MINUTE, { utilization: 12, resets_at: null })).toBe("Weekly Claude limit: 12% used, as of 3 h ago");
  // Within its week it only grows, so an old value still says something.
  expect(said(NOW - 25 * 60 * MINUTE, week)).toBe("Weekly Claude limit: 70% used, as of 25 h ago");
  for (const [at, value] of [[NOW - 25 * 60 * MINUTE, { utilization: 12, resets_at: null }], [NOW - MINUTE, { ...week, resets_at: "2026-12-23T09:00:00+00:00" }], [NOW - MINUTE, null], ["then", week], [NOW - MINUTE, { utilization: "70" }]])
    expect(said(at, value)).toBe("Weekly Claude limit: not known");
  tree.write(".claude.json", "{ half");
  expect(weeklyLimit(tree.root, NOW)).toBeUndefined();
  expect(weeklyLimit(join(tree.root, "nowhere"), NOW)).toBeUndefined();
});
