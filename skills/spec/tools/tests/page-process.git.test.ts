import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pageCommand, systemPageDeps, type PageDeps } from "../commands/page";
import { questionCommand } from "../commands/question";
import { clearPageState, ensurePageServer, mainCheckoutOf, pagePort, PORT_BASE, type Health, type PageState, type ProcessDeps } from "../page/process";
import { roundFor } from "./after-round";
import { phaseDeps } from "./command-deps";
import { gitAt } from "../core/git";
import { openHub } from "../hub/open";
import { unsentChanges } from "../record/unsent";
import { projectHere } from "../workspaces/clone-hub";
import { valueOf } from "./hub-fixture";
import { newerPlugin } from "./newer-plugin";
import { isolatedAsyncRunner, isolatedRunner, repoWithOrigin } from "./git-repo";
import { joinedRepo } from "./joined-repo";
import { createTree } from "./tree";

const NOT_RUNNING = 99_999_999;

function pageEnvironment(root: string) {
  const git = Bun.which("git");
  if (!git) throw Error("missing git");
  symlinkSync(git, join(root, "git"));
  return {
    HOME: root, PATH: root, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1",
    GIT_AUTHOR_NAME: "spec-tests", GIT_AUTHOR_EMAIL: "spec-tests@example.com",
    GIT_COMMITTER_NAME: "spec-tests", GIT_COMMITTER_EMAIL: "spec-tests@example.com",
    CLAUDE_CODE_SESSION_ID: "ended",
  };
}

test("without a live host, only the admitted server can answer", async () => {
  const repo = joinedRepo("spec-page-child-");
  let child: ReturnType<typeof Bun.spawn> | undefined;
  try {
    using newer = newerPlugin();
    const env = { ...pageEnvironment(repo.root), SPEC_HUB: newer.root, NODE_ENV: "test" };
    await roundFor(repo.dir, new Date());
    const ask = await questionCommand(repo.dir, ["ask", "alpha", "3", "Ship?"], phaseDeps({ runner: isolatedRunner, env, now: () => new Date() }));
    expect(ask).toContain("q1 open");
    repo.git("fetch", "-q", "origin", "+refs/spec-board/record:refs/spec-board-remote/record");
    const blob = () => repo.git("rev-parse", "refs/spec-board-remote/record:specs/alpha/questions/q1.json");
    const ifVersion = blob();
    const post = (port: number) => fetch(`http://127.0.0.1:${port}/answer`, {
      method: "POST", headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(5_000),
      body: JSON.stringify({ spec: "alpha", id: "q1", text: "Go", ifVersion }),
    });
    const { version, toolsDir, process: workers } = systemPageDeps();
    const stateDir = join(repo.dir, ".git", "spec-board", "page");
    const path = join(stateDir, "running.json");
    const argv = [process.execPath, join(toolsDir, "spec.ts"), "page", "--serve", "--port", "0"];
    let started: Promise<string> | undefined;
    const launch = await ensurePageServer({ cwd: repo.dir, version, argv, stateDir }, {
      ...workers,
      spawner(cmd) {
        const server = Bun.spawn([...cmd], { cwd: repo.dir, env, stdout: "pipe" });
        child = server;
        started = server.stdout.getReader().read().then(({ value }) => new TextDecoder().decode(value));
        return server.pid;
      },
      async health(port) {
        expect((await post(port)).status).toBe(409);
        return workers.health(port);
      },
    });
    if (launch.kind !== "started") throw Error(JSON.stringify(launch));
    const { port } = launch.state;
    expect(await started).toContain("page: serving");
    writeFileSync(path, JSON.stringify({ ...launch.state, token: crypto.randomUUID() }));
    expect((await post(port)).status).toBe(409);
    expect(blob()).toBe(ifVersion);
    writeFileSync(path, JSON.stringify(launch.state));
    expect((await post(port)).status).toBe(200);
    const saved = () => {
      const hub = valueOf(openHub(newer.root));
      try { return valueOf(unsentChanges(hub, projectHere(gitAt(repo.dir, isolatedRunner))!.project)).map(({ args }) => (args as { text: string }).text); } finally { hub.close(); }
    };
    expect(saved()).toEqual(["Go"]);
    newer.start();
    expect(await (await post(port)).text()).toContain("older plugin");
  } finally {
    if (child) { child.kill(); await child.exited; }
    repo.cleanup();
  }
}, 30_000);

function ready(dir: string, argv: readonly string[], state: PageState) {
  const token = argv.at(-1);
  writeFileSync(join(dir, `starting-${token}.json`), JSON.stringify({ ...state, token }));
}

describe("one page server per clone", () => {
  const tree = createTree("spec-page-process-");
  const stateDir = join(tree.root, "page");
  const running = join(stateDir, "running.json");
  const writeState = (state: PageState) => tree.write("page/running.json", JSON.stringify(state));
  let servers: Map<number, Health>;
  let spawned: (readonly string[])[];
  let stopped: number[];
  afterAll(() => tree.cleanup());
  beforeEach(() => {
    rmSync(running, { force: true });
    [servers, spawned, stopped] = [new Map(), [], []];
  });

  const deps = (childPid: number | undefined = process.pid, version = "2.58.0"): ProcessDeps => ({
    spawner: (argv) => {
      spawned.push(argv);
      if (childPid !== undefined) {
        servers.set(41_701, { pid: childPid, version, token: argv.at(-1) });
        ready(stateDir, argv, { pid: childPid, port: 41_701, version });
      }
      return childPid;
    },
    health: async (port) => servers.get(port),
    stop: (pid) => stopped.push(pid),
    pause: async () => {},
  });
  const request = { stateDir, cwd: tree.root, version: "2.58.0", argv: ["bun", "spec.ts", "page", "--serve"] };

  test("starts one detached and waits until it answers", async () => {
    expect(await ensurePageServer(request, deps())).toEqual({ kind: "started", state: { pid: process.pid, port: 41_701, version: "2.58.0", token: expect.any(String) } });
    expect(spawned).toEqual([[...request.argv, "--launch", expect.any(String)]]);
  });

  test("reuses a live one of this version", async () => {
    writeState({ pid: process.pid, port: 41_702, version: "2.58.0" });
    servers.set(41_702, { pid: process.pid, version: "2.58.0" });
    expect((await ensurePageServer(request, deps())).kind).toBe("reused");
    expect(spawned).toEqual([]);
  });

  test("a server still alive after stop prevents replacement", async () => {
    writeState({ pid: process.pid, port: 41_702, version: "2.57.0" });
    servers.set(41_702, { pid: process.pid, version: "2.57.0" });
    expect((await ensurePageServer(request, deps())).kind).toBe("failed");
    expect(stopped).toEqual([process.pid]);
    expect(spawned).toEqual([]);
  });

  test("replaces one an older plugin started only after its process exits", async () => {
    const old = Bun.spawn([process.execPath, "-e", "await Bun.sleep(10000)"]);
    try {
      writeState({ pid: old.pid, port: 41_702, version: "2.57.0" });
      servers.set(41_702, { pid: old.pid, version: "2.57.0" });
      const replacement = { ...deps(), stop: () => old.kill(), pause: async () => { await old.exited; } };
      expect((await ensurePageServer(request, replacement)).kind).toBe("replaced");
    } finally { old.kill(); await old.exited; }
  });

  test("failed health or changed state does not stop or replace an existing process", async () => {
    const state = { pid: process.pid, port: 41_702, version: "2.57.0" };
    writeState(state);
    expect((await ensurePageServer(request, deps())).kind).toBe("failed");
    const health = async () => {
      writeState({ ...state, token: crypto.randomUUID() });
      return state;
    };
    expect((await ensurePageServer(request, { ...deps(), health })).kind).toBe("failed");
    expect(stopped).toEqual([]);
    expect(spawned).toEqual([]);
  });

  test("unknown or invalid state is preserved before any process operation", async () => {
    const state = { pid: NOT_RUNNING, port: 41_702, version: request.version };
    for (const text of ["invalid", JSON.stringify({ ...state, pid: -1 }), JSON.stringify({ ...state, future: 1 })]) {
      tree.write("page/running.json", text);
      expect((await ensurePageServer(request, deps())).kind).toBe("failed");
      expect(readFileSync(running, "utf8")).toBe(text);
    }
    expect(stopped).toEqual([]);
    expect(spawned).toEqual([]);
  });

  test("a listener that fails health or reports another version is never admitted", async () => {
    for (const health of [undefined, { pid: process.pid, version: "older" }, { pid: process.pid, version: request.version, token: crypto.randomUUID() }]) {
      expect((await ensurePageServer(request, { ...deps(), health: async () => health })).kind).toBe("failed");
      expect(existsSync(running)).toBe(false);
    }
  });

  test("concurrent starts cannot overwrite a winner", async () => {
    const results = await Promise.all([ensurePageServer(request, deps()), ensurePageServer(request, deps())]);
    expect(results.map((r) => r.kind).sort()).toEqual(["failed", "started"]);
    const winner = results.find((r) => r.kind === "started");
    expect(JSON.parse(readFileSync(running, "utf8"))).toEqual(winner?.kind === "started" && winner.state);
  });

  test("a state file whose process is gone is started over; a child that never answers is a failure", async () => {
    writeState({ pid: NOT_RUNNING, port: 41_702, version: "2.58.0" });
    expect((await ensurePageServer(request, deps())).kind).toBe("started");
    rmSync(running);
    const silent = { ...deps(), spawner: () => 12_345 };
    expect(await ensurePageServer(request, silent)).toEqual({ kind: "failed", reason: `the page server didn't answer within 15 s; see ${join(stateDir, "server.log")}` });
  });

  test("only the server that wrote the state file removes it", () => {
    const state = { pid: 7, port: 1, version: "x", token: crypto.randomUUID() };
    writeState(state);
    clearPageState(stateDir, { ...state, token: crypto.randomUUID() });
    expect(existsSync(running)).toBe(true);
    clearPageState(stateDir, state);
    expect(existsSync(running)).toBe(false);
  });

  test("saved board links keep their port after restart and worktrees use the main checkout", () => {
    expect(pagePort("/Users/a/crm/.git")).toBe(41_720);
    expect(pagePort("/Users/a/other/.git")).not.toBe(41_720);
    expect(pagePort("/x/.git")).toBeGreaterThanOrEqual(PORT_BASE);
    expect(mainCheckoutOf("/Users/a/crm/.git", "/tree")).toBe("/Users/a/crm");
    expect(mainCheckoutOf("/srv/crm.git", "/tree")).toBe("/tree");
  });
});

describe("spec.ts page", () => {
  const repo = repoWithOrigin("spec-page-command-");
  afterAll(() => repo.cleanup());
  const opened: string[] = [];
  let token: string | undefined;
  const deps = (env: Record<string, string> = {}): PageDeps => ({
    runner: isolatedRunner,
    asyncRunner: isolatedAsyncRunner,
    claudeHome: join(repo.root, "claude"),
    env,
    now: () => new Date("2026-11-13T20:00:00Z"),
    process: {
      spawner: (argv) => {
        const port = Number(argv[argv.indexOf("--port") + 1]);
        token = argv.at(-1);
        ready(join(realpathSync(repo.dir), ".git", "spec-board", "page"), argv, { pid: process.pid, port, version: "2.58.0" });
        return process.pid;
      },
      health: async () => ({ pid: process.pid, version: "2.58.0", token }),
      stop: () => {},
      pause: async () => {},
    },
    openBrowser: (url) => opened.push(url),
    version: "2.58.0",
    toolsDir: "/tools",
  });

  test("starts the server on the clone's port, opens the card's link and says so", async () => {
    const line = await pageCommand(repo.dir, ["c90"], deps());
    expect(line).toMatch(/^page: http:\/\/127\.0\.0\.1:4\d{4}\/#c90 \(started\)$/);
    expect(opened).toEqual([line.slice("page: ".length, line.indexOf(" ("))]);
    expect(await pageCommand(repo.dir, [], deps())).toEndWith("/ (already running)");
  });

  test("a background session opens no page; bad arguments get the usage", async () => {
    expect(await pageCommand(repo.dir, [], deps({ CLAUDE_CODE_DISABLE_BG_EXIT_HANDOFF: "1" }))).toBe("page: a background session doesn't open pages; `page --json` prints the model");
    expect(await pageCommand(repo.dir, ["90"], deps())).toBe("usage: page [<card-id>] [--json]");
    expect(await pageCommand(repo.dir, ["--nope"], deps())).toBe("usage: page [<card-id>] [--json]");
  });
});
