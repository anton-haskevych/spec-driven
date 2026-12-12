import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runCodexEntry, type CodexEntryDeps, type CodexEntryRequest } from "../runtime/codex/entry";
import { fixtureObserver, nativeThread, pilotRunner } from "./codex-fixture";
import { createContextFixture } from "./context-fixture";
import { createTree, type Tree } from "./tree";

const head = "a".repeat(40);
const spec = { name: "checkout", hint: "2" };
const refused = { ok: false, reason: expect.stringContaining("managed writer") };
let pilot: ReturnType<typeof createContextFixture>;
let original: Tree;
let request: CodexEntryRequest;
let deps: CodexEntryDeps;
let state: string;
let floor: string;
let calls: string[];

beforeEach(() => {
  pilot = createContextFixture();
  original = createTree("original-");
  const cwd = realpathSync(pilot.project);
  mkdirSync(join(cwd, ".git"));
  state = join(cwd, ".git/spec-board");
  floor = join(state, "writer-floor.json");
  request = { cwd, legacyProjectDir: original.root, revision: "test", request: { ...spec, mode: "execute" } };
  calls = [];
  deps = { assets: { root: original.root, version: "qa", revision: request.revision }, hookStateDir: original.root,
    env: { CODEX_THREAD_ID: "own" }, runner: pilotRunner(cwd, original.root, head), now: () => "2026-12-11T12:00:00Z",
    observe: fixtureObserver({ own: nativeThread("own", cwd) }, calls) };
});

afterEach(() => { pilot.cleanup(); original.cleanup(); });

function protect() {
  mkdirSync(state, { recursive: true });
  writeFileSync(floor, "{");
}

test("a protected clone refuses execute and both stages of resume before native discovery", async () => {
  protect();
  for (const input of [request, ...[false, true].map((confirmed) => ({
    ...request, request: { ...spec, mode: "resume" }, confirmed,
  }))]) expect(await runCodexEntry(input, deps)).toMatchObject(refused);
  expect(readFileSync(floor, "utf8")).toBe("{");
  expect(calls).toEqual([]);
});

test.each(["floor", "state", "file"])("a linked or invalid %s refuses pilot entry", async (kind) => {
  if (kind === "floor") {
    mkdirSync(state);
    symlinkSync(join(original.root, "missing"), floor);
  } else if (kind === "state") symlinkSync(original.root, state, "dir");
  else writeFileSync(state, "not a directory");
  expect((await runCodexEntry(request, deps)).ok).toBe(false);
  expect(calls).toEqual([]);
});

test("protection arriving during discovery prevents the pending phase edit", async () => {
  const observe = deps.observe;
  deps.observe = async (input) => {
    const report = await observe(input);
    protect();
    return report;
  };
  const command = ["phase", "tick", "checkout", "2", "#1"];
  expect(await runCodexEntry({ ...request, command }, deps)).toMatchObject(refused);
  expect(readFileSync(join(pilot.spec(), "phases/phase-2.md"), "utf8")).toContain("- [ ] model");
});

test("a late floor prevents pickup before thread creation", async () => {
  const launch = { ...request, request: { ...spec, mode: "handoff" }, continueAt: head };
  deps.connectPickup = async () => {
    protect();
    return { ok: true, value: { close() {}, async request() { throw Error("unexpected launch"); } } };
  };
  expect(await runCodexEntry(launch, deps)).toMatchObject(refused);
  expect(existsSync(join(request.cwd, ".git/spec-driven-pickup.json"))).toBe(false);
});

test("a floor arriving during context loading prevents the phase edit", async () => {
  const previous = deps.runner;
  deps.runner = { run(argv, options) {
    const value = previous.run(argv, options);
    if (argv.at(-1) === "--porcelain") protect();
    return value;
  } };
  const command = ["phase", "tick", "checkout", "2", "#1"];
  expect(await runCodexEntry({ ...request, command }, deps)).toMatchObject(refused);
  expect(readFileSync(join(pilot.spec(), "phases/phase-2.md"), "utf8")).toContain("- [ ] model");
});

test("a floor arriving during root creation prevents the first turn and preserves the receipt", async () => {
  const launch = { ...request, request: { ...spec, mode: "handoff" }, continueAt: head };
  const methods: string[] = [];
  deps.connectPickup = async () => ({ ok: true, value: { close() {}, async request(method) {
    methods.push(method);
    protect();
    return { ok: true, value: { cwd: request.cwd, ...nativeThread("new", request.cwd) } };
  } } });
  expect(await runCodexEntry(launch, deps)).toMatchObject({ ok: false, reason: expect.stringContaining("uncertain") });
  expect(methods).toEqual(["thread/start"]);
  expect(JSON.parse(readFileSync(join(request.cwd, ".git/spec-driven-pickup.json"), "utf8")).successor).toBe("new");
});
