import { afterAll, afterEach, beforeAll, expect, test } from "bun:test";
import { realpathSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { AsyncRunner } from "../core/run";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { inspectCandidate, type CandidateAssets } from "../runtime/codex/candidate";
import { configuredCodexCatalog, configuredCodexInstallation } from "../runtime/codex/installation-rpc";
import { copyCandidateFiles } from "./packaged-entry-fixture";
import { createTree, type Tree } from "./tree";

const id = "spec-driven@isolated";
const versionCommand = ["codex", "app-server", "daemon", "version"];
let tree: Tree;
let cwd: string;
let assets: CandidateAssets;
const cleanup: (() => void)[] = [];

beforeAll(() => {
  tree = createTree("ci-rpc-");
  cwd = realpathSync(tree.root);
  const root = join(cwd, "package");
  copyCandidateFiles(root);
  const found = inspectCandidate(root);
  if (!found.ok) throw Error(found.reason);
  assets = found.value;
});
afterEach(() => cleanup.splice(0).forEach((stop) => stop()));
afterAll(() => tree?.cleanup());

let sequence = 0;
function fixture(onRequest?: (method: string) => void) {
  const endpoint = join(tree.root, `${++sequence}.sock`);
  const daemon = { socketPath: endpoint, status: "running", cliVersion: "0.177.1", appServerVersion: "0.177.1" };
  const env: { CODEX_HOME?: string } = {};
  const commands: unknown[] = [];
  const runner: AsyncRunner = {
    async run(argv, options) {
      commands.push({ argv, cwd: options?.cwd });
      return { code: 0, stdout: JSON.stringify(daemon), stderr: "" };
    },
  };
  const plugin = { id, name: "spec-driven", enabled: true, installed: true, availability: "AVAILABLE",
    disabledReason: null, localVersion: assets.version };
  const skill = { name: "spec-driven:spec", path: join(assets.root, "skills/spec/SKILL.md"), enabled: true, pluginId: id };
  const row = { cwd, skills: [skill], errors: [] };
  const replies: Record<string, unknown> = {
    initialize: { codexHome: join(homedir(), ".codex") },
    "plugin/installed": { marketplaces: [{ name: "isolated", plugins: [plugin] }], marketplaceLoadErrors: [] },
    "skills/list": { data: [row] },
  };
  const frames: { method: string; params?: object }[] = [];
  const closed = Promise.withResolvers<void>();
  const server = Bun.serve({ unix: endpoint,
    fetch(request, server) { return server.upgrade(request) ? undefined : new Response("bad handshake", { status: 400 }); },
    websocket: {
      message(ws, message) {
        const request = JSON.parse(String(message));
        frames.push(request);
        onRequest?.(request.method);
        if (request.id !== undefined) ws.send(JSON.stringify({ id: request.id, result: replies[request.method] }));
      },
      close() { closed.resolve(); },
    },
  });
  cleanup.push(() => server.stop(true));
  const input = { cwd, source: { ...LOCAL_CODEX }, revision: assets.revision, endpoint };
  const read = configuredCodexInstallation({ env, runner });
  return { commands, daemon, env, frames, input, read, replies, row, runner, closed: closed.promise };
}

test("queries only the configured installation and force-reloaded catalog, returning no session evidence", async () => {
  const f = fixture();
  expect(await f.read(f.input)).toEqual({ ok: true, value: { ...assets, id, enabled: true } });
  await f.closed;
  expect(f.commands).toEqual(Array(2).fill({ argv: versionCommand, cwd }));
  expect(f.frames.map(({ method }) => method)).toEqual(["initialize", "initialized", "plugin/installed", "skills/list"]);
  expect(f.frames[0]?.params).toMatchObject({ capabilities: { experimentalApi: true } });
  expect(f.frames[2]?.params).toEqual({ cwds: [cwd] });
  expect(f.frames[3]?.params).toEqual({ cwds: [cwd], forceReload: true });
});

test("retains separate skill and revision constraints even when the disk catalog is healthy", async () => {
  const f = fixture();
  const skillPath = join(assets.root, "skills/spec/SKILL.md");
  expect((await f.read({ ...f.input, skillPath })).ok).toBeTrue();
  expect((await f.read({ ...f.input, skillPath: join(cwd, "old/skills/spec/SKILL.md") })).ok).toBeFalse();
  expect((await f.read({ ...f.input, skillPath, revision: "sha256:" + "0".repeat(64) })).ok).toBeFalse();
  f.row.cwd = assets.root;
  expect((await f.read(f.input)).ok).toBeFalse();
});

test("refuses unknown sources, alternate homes, invalid checkouts and cancellation before discovery", async () => {
  const f = fixture();
  for (const patch of [{ source: { ...LOCAL_CODEX, key: "unbound" } }, { cwd: "." }, { cwd: cwd + "/." }, { revision: "" }]) {
    expect((await f.read({ ...f.input, ...patch })).ok).toBeFalse();
  }
  expect((await f.read(f.input, AbortSignal.abort())).ok).toBeFalse();
  f.env.CODEX_HOME = cwd;
  expect((await f.read(f.input)).ok).toBeFalse();
  expect(f.commands).toEqual([]);
  expect(f.frames).toEqual([]);
});

test("checks the initialized daemon home before any catalog call", async () => {
  const f = fixture();
  f.replies.initialize = { codexHome: cwd };
  expect((await f.read(f.input)).ok).toBeFalse();
  await f.closed;
  expect(f.frames.map(({ method }) => method)).toEqual(["initialize"]);
});

test("the catalog callback cannot reopen a closed reader or overlap connections", async () => {
  const f = fixture();
  const catalog = configuredCodexCatalog(f);
  const signal = new AbortController().signal;
  const opened = await catalog(f.input, async reader => {
    const read = () => reader.request("plugin/installed", { cwds: [cwd] }, signal);
    const paired = await Promise.all([read(), read()]);
    expect(paired.map(r => r.ok)).toEqual([true, false]);
    return { ok: true, value: read };
  });
  if (!opened.ok) throw Error(opened.reason);
  await f.closed;
  expect((await opened.value()).ok).toBeFalse();
  expect(f.frames.map(row => row.method)).toEqual(["initialize", "initialized", "plugin/installed"]);
  expect(f.commands).toHaveLength(1);
});

test("a prior endpoint must agree with discovery and cannot redirect the connection", async () => {
  const f = fixture();
  const other = fixture();
  expect((await f.read({ ...f.input, endpoint: other.input.endpoint })).ok).toBeFalse();
  f.daemon.status = "stopped";
  expect((await f.read(f.input)).ok).toBeFalse();
  f.runner.run = async () => { throw Error("unavailable"); };
  expect((await f.read(f.input)).ok).toBeFalse();
  expect(f.frames).toEqual([]);
  expect(other.frames).toEqual([]);
});

test("rechecks the configured endpoint after reading and keeps it pinned across observations", async () => {
  const other = fixture();
  const f = fixture((method) => {
    if (method === "skills/list") f.daemon.socketPath = other.input.endpoint;
  });
  const input = { ...f.input, endpoint: undefined };
  expect((await f.read(input)).ok).toBeFalse();
  await f.closed;
  expect(f.commands).toHaveLength(2);
  expect((await f.read(input)).ok).toBeFalse();
  expect(f.commands).toHaveLength(3);
  expect(other.frames).toEqual([]);
});

test("cancellation, failed discovery or drift closes the socket without another request", async () => {
  for (const reason of ["abort", "source", "home", "revision", "cwd", "missing"]) {
    const controller = new AbortController();
    const f = fixture((method) => {
      if (method !== "plugin/installed") return;
      if (reason === "abort") controller.abort();
      if (reason === "source") f.input.source.key = "other";
      if (reason === "home") f.env.CODEX_HOME = cwd;
      if (reason === "revision") f.input.revision = "sha256:" + "0".repeat(64);
      if (reason === "cwd") f.input.cwd = assets.root;
      if (reason === "missing") delete f.replies[method];
    });
    expect((await f.read(f.input, controller.signal)).ok).toBeFalse();
    await f.closed;
    expect(f.frames.map(({ method }) => method)).toEqual(["initialize", "initialized", "plugin/installed"]);
  }
});
