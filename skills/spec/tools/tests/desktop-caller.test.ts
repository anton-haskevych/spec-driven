import { expect, test } from "bun:test";
import { join } from "node:path";
import { codexHistory } from "../runtime/codex/controller-history";
import { scanLoaded } from "../runtime/codex/scan";
import { liveSession } from "../runtime/codex/caller-sessions";
import { LOCAL_CODEX } from "../runtime/sessions";
import { whoseRun } from "../crew/overseer";
import { appServer, desktopCaller } from "../runtime/codex/desktop-caller";
import { probeCodex } from "../runtime/codex/probe";
import type { ReadOnlyRpc } from "../runtime/codex/transport";
import { asyncStubRunner, stubRunner } from "./stub-runner";
import { nativeThread } from "./codex-fixture";

const id = "01a277eb-ddda-7122-a46a-f4bcee51ec58";
const cwd = "/repo";
const version = "0.178.0-alpha.5";
const path = join("/home/.codex/sessions/2026/12/14", "rollout-2026-12-14T20-17-56-" + id + ".jsonl");
const segment = "01a277fc-abcd-7122-8123-f4bcee51ec59";
const continued = path.replace(id, id + "_" + segment);
const thread = { ...nativeThread(id, cwd).thread, sessionId: id, status: { type: "notLoaded" }, path,
  cliVersion: version, ephemeral: false, attachedToThreadId: null };
const call = { id, cwd, home: "/home/.codex", observedAt: "now" };

test("a piped shell function retains its Desktop parent without crossing another program", () => {
  const chain = (middle: string) => stubRunner([
    [["/bin/ps", "-p", "30"], { stdout: "20 /bin/zsh" }],
    [["/bin/ps", "-p", "20"], { stdout: middle }],
    [["/bin/ps", "-p", "10"], { stdout: "1 /Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex" }],
  ]);
  expect(appServer(30, chain("10 /bin/zsh"))).toBe(10);
  expect(appServer(30, chain("10 /usr/bin/other"))).toBeUndefined();
  expect(appServer(30, chain("30 /bin/zsh"))).toBeUndefined();
});

test("only a live Desktop command can account for its own root outside the shared daemon", () => {
  const held = (file: string) => file === path;
  expect(desktopCaller(thread, call, held)).toMatchObject({ ref: { id }, cwd, status: "busy" });
  const reviewer = { ...thread, threadSource: "agent_created_thread" };
  expect(desktopCaller(reviewer, call, held)).toMatchObject({ ref: { id }, cwd, status: "busy" });
  expect(desktopCaller(reviewer, call, () => false)).toBeUndefined();
  for (const cliVersion of ["0.179.0", "0.179.0-alpha.5.1"]) {
    const resumed = { ...thread, cliVersion };
    expect(desktopCaller(resumed, call, held)?.ref.id).toBe(id);
    expect(desktopCaller(resumed, call, () => false)).toBeUndefined();
  }
  for (const change of [{ cwd: "/other" }, { id: "another" }, { sessionId: "wrong" }, { parentThreadId: "parent" },
    { threadSource: "subagent" }, { threadSource: {} }, { attachedToThreadId: "owner" }, { ephemeral: true },
    { source: "cli" }, { forkedFromId: "other" }, { status: { type: "idle" } }, { cliVersion: "different" },
    { path: "/tmp/rollout-" + id + ".jsonl" }, { path: path.replace(id, "other") },
    { path: path.replace(id, segment + "_" + id) }, { path: continued.replace(segment, "backup") }]) {
    expect(desktopCaller({ ...reviewer, ...change }, call, () => true)).toBeUndefined();
  }
});

test("only a verified idle root can yield control", async () => {
  const observe = async (fields: object) => {
    const result = await scanLoaded({
      close() {},
      async request(method) {
        return { ok: true, value: method === "thread/loaded/list" ? { data: [id], nextCursor: null }
          : { thread: { ...thread, status: { type: "idle" }, ...fields } } };
      },
    }, LOCAL_CODEX, "now");
    expect(result.reason).toBeUndefined();
    return whoseRun("codex-" + id, result.snapshot.sessions.map(liveSession), "codex-new");
  };
  expect(await observe({})).toMatchObject({ idle: true });
  for (const change of [{ forkedFromId: "fork" }, { attachedToThreadId: "attached" }])
    expect(await observe(change)).toMatchObject({ problem: expect.any(String) });
});

test("conversation evidence stays scoped to the predecessor and excludes tool output", async () => {
  const turns = [{ items: [{ type: "userMessage", content: [{ type: "text", text: "Keep the hold" }] },
    { type: "commandExecution", text: "unrelated" }] }, { items: [{ type: "agentMessage", text: "Waiting" }] }];
  const read = (fields: object) => codexHistory({ close() {}, async request() {
    return { ok: true, value: { thread: { ...thread, turns, ...fields } } };
  } }, "codex-" + id, cwd);
  expect(await read({})).toEqual(["user · Keep the hold", "assistant · Waiting"]);
  expect(await read({ cwd: "/foreign" })).toBeUndefined();
  expect(await read({ id: "other" })).toBeUndefined();
});

test("one protected Desktop read covers a targeted caller, listed unload or omitted caller", async () => {
  for (const source of ["targeted", "listed", "omitted"]) {
    const currentPath = source === "targeted" ? continued : path;
    for (const change of ["none", "parent", "file", "project", "caller"]) {
      const events: string[] = [];
      const desktop = {
        home: call.home,
        parent: () => { events.push("parent"); return change === "parent" && events.includes("read") ? 21 : 20; },
        open: (pid: number, file: string) => {
          events.push("open");
          return change !== "file" && pid === 20 && file === currentPath;
        },
      };
      const rpc: ReadOnlyRpc = {
        close() {},
        async request(method) {
          if (method === "thread/loaded/list") return { ok: true, value: { data: source === "listed" ? [id] : [], nextCursor: null } };
          events.push("read");
          return { ok: true, value: { thread: { ...thread, path: currentPath, cwd: change === "project" ? "/other" : cwd,
            sessionId: change === "caller" ? "other" : id } } };
        },
      };
      const daemon = { status: "running", cliVersion: "0.177.1", appServerVersion: "0.178.1", socketPath: "/test.sock" };
      const result = await probeCodex({ source: LOCAL_CODEX, mode: "local-daemon", threadId: id, cwd, desktopProject: cwd,
        ...(source === "targeted" && { callerOnly: true }) }, {
        desktop, observedAt: "now", runner: asyncStubRunner([[["codex"], { stdout: JSON.stringify(daemon) }]]),
        connect: async () => ({ ok: true, value: rpc }),
      });
      expect(events.filter(e => e === "read")).toHaveLength(1);
      if (change === "none") {
        expect(result.discovery.state).toBe("observed");
        expect(events).toEqual(["parent", "read", "open", "parent"]);
        expect(result.snapshot.sessions).toHaveLength(1);
        expect(result.snapshot.coverage.length).toBe(source === "targeted" ? 0 : 1);
      } else expect(result.discovery.state).not.toBe("observed");
    }
  }
});
