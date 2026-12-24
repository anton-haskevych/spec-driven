import { afterAll, afterEach, beforeAll, expect, test } from "bun:test";
import { mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { AsyncRunner } from "../core/run";
import { inspectCandidate, type CandidateAssets } from "../runtime/package/candidate";
import { writerReadiness } from "../runtime/codex/writer-readiness";
import type { RuntimeId } from "../runtime/sessions";
import { copyCandidateFiles } from "./packaged-entry-fixture";
import { createTree, type Tree } from "./tree";

let tree: Tree;
let cwd: string;
let codex: CandidateAssets;
let claude: CandidateAssets;
let fromClaude: typeof writerReadiness;
const cleanup: (() => void)[] = [];

beforeAll(async () => {
  tree = createTree("pair-read-");
  const base = realpathSync(tree.root);
  cwd = join(base, "project");
  mkdirSync(cwd);
  const root = join(base, "claude");
  copyCandidateFiles(root);
  const installed = inspectCandidate(root);
  const executing = inspectCandidate(join(import.meta.dir, "../../../.."));
  if (!installed.ok || !executing.ok) throw Error("fixture package unavailable");
  claude = installed.value;
  codex = executing.value;
  fromClaude = (await import(join(root, "skills/spec/tools/runtime/codex/writer-readiness.ts"))).writerReadiness;
});
afterEach(() => cleanup.splice(0).forEach(stop => stop()));
afterAll(() => tree?.cleanup());

let sequence = 0;
function fixture() {
  const socketPath = join(tree.root, ++sequence + ".sock");
  const daemon = { socketPath, status: "running", cliVersion: "0.177.1", appServerVersion: "0.177.1" };
  const id = "spec-driven@spec-driven-marketplace";
  const plugin = { id, name: "spec-driven", localVersion: codex.version, version: "future", enabled: true,
    installed: true, availability: "AVAILABLE", disabledReason: null };
  const skill = { pluginId: id, name: "spec-driven:spec", enabled: true, path: join(codex.root, "skills/spec/SKILL.md") };
  const listing = { id, version: claude.version, enabled: true, scope: "user", installPath: claude.root };
  const replies: Record<string, unknown> = {
    initialize: { codexHome: join(homedir(), ".codex") },
    "plugin/installed": { marketplaces: [{ name: "spec-driven-marketplace", plugins: [plugin] }], marketplaceLoadErrors: [] },
    "skills/list": { data: [{ cwd, errors: [], skills: [skill] }] },
  };
  const methods: string[] = [];
  const server = Bun.serve({ unix: socketPath,
    fetch(request, server) { return server.upgrade(request) ? undefined : new Response("bad handshake", { status: 400 }); },
    websocket: { message(ws, raw) {
      const request = JSON.parse(String(raw));
      methods.push(request.method);
      if (request.id !== undefined) ws.send(JSON.stringify({ id: request.id, result: replies[request.method] }));
    } },
  });
  cleanup.push(() => server.stop(true));
  const missing = new Set<string>();
  const commands: string[] = [];
  const runner: AsyncRunner = {
    async run(argv, options) {
      const command = argv.join(" ");
      commands.push(command);
      if (options?.cwd !== cwd || missing.has(argv[0]!)) return { code: 127, stdout: "", stderr: "private details" };
      if (command === "claude plugin list --json") return { code: 0, stdout: JSON.stringify([listing]), stderr: "" };
      if (command === "codex app-server daemon version") return { code: 0, stdout: JSON.stringify(daemon), stderr: "" };
      throw Error("unexpected command");
    },
  };
  const run = async (runtime: RuntimeId = "codex", entry = writerReadiness) => {
    const result = await entry(cwd, runtime, undefined, { runner, env: {} });
    if (!result.ok) throw Error(result.reason);
    expect(result.value).toContain("Shared Codex edits remain disabled");
    expect(result.value).not.toContain("private details");
    return result.value;
  };
  return { methods, commands, missing, listing, skill, plugin, runner, run };
}

test("reports both installations and the running package without Git, board, session or approval reads", async () => {
  const f = fixture();
  const text = await f.run();
  expect(text).toContain("Configured Codex plugin · " + codex.version);
  expect(text).toContain("Configured Claude Code plugin · " + claude.version);
  expect(text).toContain("Running package · " + codex.version);
  expect(text).toContain("matches the configured Codex plugin");
  expect(text).toContain("package contents match");
  expect(text).toContain("restart older spec sessions once");
  expect(text).toContain("Live sessions and restart status were not checked");
  expect(text).not.toContain("future");
  expect(text).not.toContain(cwd);
  expect(f.methods).toEqual(["initialize", "initialized", "plugin/installed", "skills/list"]);
  expect(f.commands.sort()).toEqual(["claude plugin list --json", "codex app-server daemon version", "codex app-server daemon version"]);
  expect(readdirSync(cwd)).toBeEmpty();
  expect(await f.run("claude", fromClaude)).toContain("matches the configured Claude Code plugin");
  expect(await f.run("claude")).toContain("differs from the configured Claude Code plugin");
});

test("same-version drift is distinguished from a missing client even when Codex differs from the running package", async () => {
  const f = fixture();
  const path = join(claude.root, "skills/spec/execute.md");
  const original = readFileSync(path);
  try {
    writeFileSync(path, "same version, different bytes");
    const report = await f.run("claude", fromClaude);
    expect(report).toContain("Configured Codex plugin · " + codex.version);
    expect(report).toContain("installed package contents differ");
    expect(report).not.toContain("no verified installation");
  } finally { writeFileSync(path, original); }
  f.missing.add("codex");
  expect(await f.run()).toContain("Configured Codex plugin · no verified installation");
  f.missing.clear();
  f.missing.add("claude");
  const report = await f.run();
  expect(report).toContain("Configured Claude Code plugin · no verified installation");
  expect(report).toContain("matches the configured Codex plugin");
  expect(report).not.toContain("package contents match");
});

test("unknown, disabled and shared installations cannot suggest compatibility", async () => {
  const f = fixture();
  f.plugin.enabled = false;
  expect(await f.run()).toContain("Could not verify both installations");
  f.plugin.enabled = true;
  f.listing.enabled = false;
  expect(await f.run()).toContain("Could not verify both installations");
  f.listing.enabled = true;
  f.listing.installPath = codex.root;
  expect(await f.run()).toContain("Separate installations are required");
});

test("reports a different installed release separately from the package running this check", async () => {
  const f = fixture();
  const files = [".claude-plugin/plugin.json", ".claude-plugin/marketplace.json", ".codex-plugin/plugin.json"]
    .map(name => join(claude.root, name)).map(path => ({ path, original: readFileSync(path, "utf8") }));
  try {
    f.listing.version = "0.0.1";
    for (const { path, original } of files) writeFileSync(path, original.replace(claude.version, f.listing.version));
    const report = await f.run();
    expect(report).toContain("Configured Claude Code plugin · 0.0.1");
    expect(report).toContain("Running package · " + codex.version);
    expect(report).toContain("installed package contents differ");
  } finally {
    for (const { path, original } of files) writeFileSync(path, original);
  }
});

test("rejects noncanonical paths and aborts a silent read without returning client output", async () => {
  const f = fixture();
  const deps = { runner: f.runner, env: {} };
  expect((await writerReadiness(cwd + "/.", "codex", undefined, deps)).ok).toBeFalse();
  expect((await writerReadiness(cwd, "codex", AbortSignal.abort(), deps)).ok).toBeFalse();
  expect(f.commands).toBeEmpty();
  f.runner.run = () => new Promise(() => {});
  expect((await writerReadiness(cwd, "codex", AbortSignal.timeout(20), deps)).ok).toBeFalse();
});

test("both explicit host checks report unavailable clients without entering an ordinary workflow", () => {
  const env = { HOME: tree.root, PATH: process.env.PATH, CODEX_THREAD_ID: "", CODEX_HOME: tree.root };
  const tools = join(codex.root, "skills/spec/tools");
  const preload = join(tools, "tests/writer-readiness-preload.ts");
  const catalog = { argv: ["claude", "plugin", "list", "--json"], cwd };
  for (const [program, args, stdin, refusal] of [
    ["codex.ts", ["--check-hosts"], ""],
    ["spec.ts", ["context", "-"], "--check-hosts\n"],
    ["codex.ts", ["--check-hosts", "--confirmed"], "", "native entry: use --check-hosts alone"],
    ["spec.ts", ["context", "-"], "execute checkout --check-hosts\n", "spec tools failed: use --check-hosts alone"],
  ] as const) {
    const result = Bun.spawnSync([process.execPath, "--preload", preload, join(tools, program), ...args], {
      cwd, env, stdin: Buffer.from(stdin),
    });
    const trace = { sync: [], async: refusal ? [] : [catalog], spawns: 0 };
    expect(result.stderr.toString()).toBe("writer-readiness " + JSON.stringify(trace) + "\n");
    const output = result.stdout.toString();
    expect(output).not.toContain("<spec-pack");
    if (refusal) {
      expect(result.exitCode).toBe(1);
      expect(output).toBe(refusal + "\n");
    } else {
      expect(result.exitCode).toBe(0);
      expect(output).toContain("Configured Codex plugin · no verified installation");
      expect(output).toContain("Configured Claude Code plugin · no verified installation");
      expect(output).toContain("Could not verify both installations");
      expect(output).toContain("Shared Codex edits remain disabled");
    }
  }
  expect(readdirSync(cwd)).toEqual([]);
});
