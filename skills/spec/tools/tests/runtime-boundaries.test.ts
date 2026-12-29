import { Lang, parse, type SgNode } from "@ast-grep/napi";
import { expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { extensions, files, loadedBy, moduleSpecifier, publicWorkflows, pureRules, shipped, shippedAt, tools, writtenImports } from "./module-graph";
import { importScanner, runtimeImports } from "./real-git/scan";

const policy = files("{claims,board,trees,crew}/**/*." + extensions);
const shared = [...policy, ...files("runtime/*." + extensions), join(tools, "sessions/live.ts")];

test("policy and shared runtime modules cannot reach native adapters through helpers", () => {
  const scanner = importScanner(tools);
  const adapters = files("runtime/{claude,codex}/**/*." + extensions);
  expect(adapters).not.toBeEmpty();
  const exposed = shared.filter((file) => scanner.reaches(file, adapters));
  expect(exposed.map((file) => relative(tools, file))).toEqual([]);
  expect(scanner.reaches(join(tools, "sessions/live.ts"), [join(tools, "runtime/read-sessions.ts")])).toBe(false);
  const transcripts = files("sessions/transcript.ts");
  const readers = shared.filter((file) => scanner.reaches(file, transcripts)).map((file) => relative(tools, file));
  expect(readers).toEqual([]);
});

test("the liveness decision imports nothing, so no host or crew rule can leak into it", () => {
  const source = readFileSync(join(tools, "runtime/liveness.ts"), "utf8");
  expect(new Bun.Transpiler({ loader: "ts" }).scanImports(source)).toEqual([]);
  expect(source).not.toMatch(/^import /m);
});

// What a host saw of a worker. Anyone may pass the facts on, only livenessOf says what they mean.
const FACTS = ["job", "process", "turn", "shutdown", "justSent", "inFlight", "pushes"];
const isFacts = (node: SgNode | null | undefined) => /(^|\.|\?\.)facts$/.test(node?.text() ?? "");

function judgedFacts(source: string): string[] {
  if (!source.includes("facts")) return [];
  const root = parse(Lang.TypeScript, source).root();
  const read = root.findAll({ rule: { kind: "member_expression" } })
    .filter(node => isFacts(node.field("object")) && FACTS.includes(node.field("property")?.text() ?? ""));
  const taken = root.findAll({ rule: { kind: "variable_declarator" } })
    .filter(node => node.field("name")?.kind() === "object_pattern" && isFacts(node.field("value"))
      && FACTS.some(fact => new RegExp("\\b" + fact + "\\b").test(node.field("name")?.text() ?? "")));
  return [...read, ...taken].map(node => node.text());
}

function hostCalls(source: string): string[] {
  if (!/claude|thread\/|turn\//.test(source)) return [];
  const root = parse(Lang.TypeScript, source).root();
  const claude = root.findAll({ rule: { kind: "array" } }).filter(node => /^\[\s*["'`]claude["'`]\s*,(?!\s*["'`]codex["'`])/.test(node.text()));
  const codex = root.findAll({ rule: { kind: "string" } }).filter(node => /^["'](thread|turn)\//.test(node.text()));
  return [...claude, ...codex].map(node => node.text());
}

test("only a host adapter calls its host, and only livenessOf judges what the host saw", () => {
  const found = (read: (source: string) => string[], allowed: (path: string) => boolean) => shipped
    .filter(file => !file.endsWith("x") && !allowed(relative(tools, file)))
    .flatMap(file => read(readFileSync(file, "utf8")).map(text => relative(tools, file) + ": " + text));
  expect(found(hostCalls, path => HOST.test(path))).toEqual([]);
  // worker-liveness (and worker-facts, until the commands use the hub) adds what the crew knows to the host's facts before anyone judges them.
  expect(found(judgedFacts, path => HOST.test(path) || ["runtime/liveness.ts", "crew/worker-facts.ts", "crew/worker-liveness.ts"].includes(path))).toEqual([]);
  for (const leak of ['if (facts.process === "gone") close();', "const done = reading.facts.turn", "const { job, process } = worker.facts;"])
    expect(judgedFacts(leak), leak).not.toBeEmpty();
  for (const leak of ['run(["claude", "stop", id])', 'rpc.request("turn/start", {})']) expect(hostCalls(leak), leak).not.toBeEmpty();
  for (const fine of ["livenessOf(reading.facts)", "const { facts } = reading;"]) expect(judgedFacts(fine), fine).toEqual([]);
});

const rowReaders = ["background-capacity", "gather-liveness", "held-work", "holds", "machine-accounting", "machine-index",
  "machine-participants", "ordinary-capacity", "worker-authority"].map(name => "crew/" + name + ".ts");

function readsLaunches(source: string): boolean {
  if (!source.includes("launches")) return false;
  const root = parse(Lang.TypeScript, source).root();
  return root.findAll({ rule: { any: [{ kind: "property_identifier" }, { kind: "shorthand_property_identifier_pattern" }] } })
    .some(node => node.text() === "launches" && (node.kind() === "shorthand_property_identifier_pattern"
      || ["member_expression", "pair_pattern"].includes(String(node.parent()?.kind()))));
}

test("only named modules read launch rows from the crew records, by property or destructuring (a run's own list is separate)", () => {
  const readers = files("{claims,board,trees,crew,commands,workspaces}/**/*." + extensions)
    .filter(file => readsLaunches(readFileSync(file, "utf8"))).map(file => relative(tools, file)).sort();
  expect(readers.filter(file => !rowReaders.includes(file))).toEqual([]);
  for (const read of ["records.launches", "const { workers, launches } = records", "const { launches: rows } = records", "records?.launches"])
    expect(readsLaunches(read), read).toBeTrue();
  expect(readsLaunches("heldWork({ workers: [], launches: rows })")).toBeFalse();
});

// Time and chance make a rule answer twice differently. Files, processes and hosts come in through imports or globals.
function impurities(source: string): string[] {
  const root = parse(Lang.TypeScript, source).root();
  const patterns = ["Date.now()", "new Date()", "Date()", "Math.random()", "crypto.$METHOD($$$)", "performance.now()", "Bun.$NAME", "process.$NAME", "fetch($$$)", "import($$$)", "require($$$)"];
  return patterns.flatMap((pattern) => root.findAll(pattern).map((node) => node.text()));
}

function ruleLeaks(rule: string, source = (file: string) => readFileSync(file, "utf8")) {
  return loadedBy(rule).flatMap(({ file, imports }) => [
    ...imports.filter(path => !path.startsWith(".")).map(path => relative(tools, file) + " imports " + path),
    ...impurities(source(file)).map(use => relative(tools, file) + " uses " + use),
  ]).map(leak => relative(tools, rule) + " → " + leak);
}

test("a rule decides from its arguments: no package, Git, file, process, host, clock or random id, through any import", () => {
  const rules = shippedAt(pureRules);
  expect(rules.some(file => file.includes("/crew/rules/"))).toBeTrue();
  expect(rules.flatMap(rule => ruleLeaks(rule))).toEqual([]);
});

test("a second forbidden call in a previously exempt rule is a separate violation", () => {
  const path = "plan/docs/spec-branch-rules.ts";
  const rule = join(tools, path);
  const calls = (extra: string) => ruleLeaks(rule, file => readFileSync(file, "utf8") + (file === rule ? extra : ""));
  const site = path + " → " + path + " uses Date.now()";
  expect(calls("Date.now();")).toEqual([site]);
  expect(calls("Date.now(); Date.now();")).toEqual([site, site]);
  expect(calls("new Date(given);")).toEqual([]);
});

const HOST = /^runtime\/(claude|codex)\//;
const ENTRY = /^(commands|hooks)\//;
const GIT = /^core\/(git|run|local-git|remote-push|land-on|merge-tree)/;

const HOST_OR_ENTRY_IMPORTS = [
  "launch/command-line.ts → runtime/claude/launch.ts",
];

test("only entries and host adapters import commands, hooks or a host adapter, in every folder", () => {
  // Files at the top (spec.ts, codex.ts, dispatch.ts) are entries.
  const shared = shipped.filter((file) => { const path = relative(tools, file); return path.includes("/") && !ENTRY.test(path) && !HOST.test(path); });
  const crossings = shared.flatMap((file) => writtenImports(file).filter((path) => ENTRY.test(path) || HOST.test(path)).map((path) => relative(tools, file) + " → " + path));
  expect(crossings.sort()).toEqual(HOST_OR_ENTRY_IMPORTS);
});

test("Codex entry points load only their own adapters and adapters never import entries", () => {
  const edges = shipped.map(file => relative(tools, file)).filter(path => !path.startsWith("runtime/codex/"))
    .flatMap(path => writtenImports(join(tools, path)).filter(target => target.startsWith("runtime/codex/"))
      .map(target => path + " → " + target)).sort();
  expect(edges).toEqual([
    "codex.ts → runtime/codex/entry.ts",
    "codex.ts → runtime/codex/invocation.ts",
    "commands/crew/worker-hosts.ts → runtime/codex/cloud-host.ts",
    "commands/crew/worker-hosts.ts → runtime/codex/overseer-chat.ts",
    "commands/crew/worker-hosts.ts → runtime/codex/worker-host.ts",
    "commands/writer-readiness.ts → runtime/codex/installation-rpc.ts",
    "commands/writer-readiness.ts → runtime/codex/installation.ts",
    "hooks/codex.ts → runtime/codex/chat-log.ts",
    "hooks/codex.ts → runtime/codex/prompt-sender.ts",
    "hooks/old-chat.ts → runtime/codex/overseer-chat.ts",
  ]);
  const crossings = shipped.filter((file) => HOST.test(relative(tools, file))).flatMap((file) => writtenImports(file).filter((path) => ENTRY.test(path) || /^(dispatch|codex|spec)\.ts$/.test(path)));
  expect(crossings).toEqual([]);
});

const NEVER_REACHES: { who: RegExp; never: (path: string) => boolean }[] = [
  { who: /^hub\//, never: (path) => !/^(hub|core)\//.test(path) || GIT.test(path) },
  { who: /^(crew\/(crew-store|run-notes)|claims\/claim-store|record\/unsent)\./, never: (path) => HOST.test(path) || GIT.test(path) },
  { who: /^runtime\/(claude|codex)\/worker-host\./, never: (path) => /^(hub|crew|claims)\//.test(path) },
  { who: /^sync\//, never: (path) => HOST.test(path) || ENTRY.test(path) },
];

test("the hub, its stores, the worker adapters and the sync reach only what their row allows, through any import", () => {
  const reached = NEVER_REACHES.flatMap(({ who, never }) => shippedAt(who).flatMap((file) =>
    [...loadedBy(file).map((loaded) => relative(tools, loaded.file)), ...writtenImports(file).filter((path) => existsSync(join(tools, path)))]
      .filter(never).slice(0, 3).map((path) => relative(tools, file) + " reaches " + path)));
  expect(reached).toEqual([]);
});

test("one module opens SQLite", () => {
  const opens = shipped.filter(file => runtimeImports(file).includes("bun:sqlite"));
  expect(opens.map((file) => relative(tools, file))).toEqual(["hub/open.ts"]);
});

test("the purity check sees each kind of leak, and lets a given time through", () => {
  for (const leak of ["Date.now()", "new Date()", "Math.random()", "crypto.randomUUID()", "Bun.spawnSync", "process.env", "fetch(url)", 'import("node:fs")'])
    expect(impurities(`const x = ${leak};`), leak).not.toBeEmpty();
  expect(impurities("const at = new Date(given); // Date.now()")).toEqual([]);
  expect(loadedBy(join(tools, "plan/delivery-history.ts")).flatMap(({ imports }) => imports)).toContain("node:path");
});

const nativePath = /(?:^|\/)runtime\/(?:codex|claude|resolve-identity)(?:[/.]|$)|(?:^|\/)sessions\/transcript(?:[/.]|$)/;
const nativePackage = /^(?:@openai|@anthropic-ai|openai|ws|isomorphic-ws)(?:\/|$)/;
const identityName = /^(?:CODEX_THREAD_ID|CLAUDE_CODE_SESSION_ID)$/;

function nativeReferences(file: string, source: string): string[] {
  const root = parse(Lang.TypeScript, source).root();
  const names = root.findAll({ rule: { any: [{ kind: "identifier" }, { kind: "property_identifier" }, { kind: "type_identifier" }] } });
  const strings = root.findAll({ rule: { kind: "string" } });
  return [
    ...names.map((node) => node.text()).filter((name) => name === "WebSocket" || identityName.test(name)),
    ...strings.filter(node => node.parent()?.kind() === "subscript_expression" && node.parent()?.field("index")?.id() === node.id())
      .map(node => node.text().slice(1, -1)).filter(name => identityName.test(name)),
    ...strings.filter(moduleSpecifier).map((node) => node.text().slice(1, -1))
      .filter((path) => nativePackage.test(path) || nativePath.test(join(dirname(file), path))),
  ];
}

function permitted(file: string, name: string): boolean {
  if (file === "runtime/resolve-identity.ts") return identityName.test(name);
  return false;
}

test("new policy code cannot depend on host SDKs, transcript readers or identity discovery", () => {
  const found = shared.flatMap((path) => {
    const file = relative(tools, path);
    return nativeReferences(file, readFileSync(path, "utf8"))
      .filter((name) => !permitted(file, name)).map((name) => file + " uses " + name);
  });
  expect(found).toEqual([]);
});

test("type-only and dynamic boundary violations are visible even without an installed SDK", () => {
  expect(nativeReferences("runtime/consumer.ts", `
    import type { Thread } from "./codex/decode";
    export type { Session } from "@anthropic-ai/sdk";
    type Client = import("@openai/codex-sdk").Client;
    const socket = new WebSocket("ws://example.invalid");
    const id = env.CODEX_THREAD_ID;
    const host = require("../runtime/resolve-identity");
    const reader = import("../runtime/claude/sessions");
    // import "./runtime/codex/probe"
    import type { SessionRef } from "../runtime/sessions";
  `).sort()).toEqual([
    "./codex/decode", "@anthropic-ai/sdk", "@openai/codex-sdk", "WebSocket",
    "CODEX_THREAD_ID", "../runtime/resolve-identity", "../runtime/claude/sessions",
  ].sort());
});

test("literal identity reads and module resolution cannot hide inside policy", () => {
  expect(nativeReferences("runtime/policy.ts", `
    const current = process.env["CODEX_THREAD_ID"];
    const peer = env?.['CLAUDE_CODE_SESSION_ID'];
    const client = require.resolve("@openai/codex-sdk");
    const daemon = import.meta.resolve("./codex/probe");
    const text = "CODEX_THREAD_ID";
    // require.resolve("./codex/other")
    const local = require.resolve("./sessions");
  `).sort()).toEqual(["CODEX_THREAD_ID", "CLAUDE_CODE_SESSION_ID", "@openai/codex-sdk", "./codex/probe"].sort());
});

test("every folder must use the public workflow entries, including type imports", () => {
  const zones = publicWorkflows();
  expect(zones.map(zone => zone.from).sort()).toEqual(["crew/actions", "plan/revision", "pr/actions"]);
  const privateImports = (path: string, imports: string[]) => zones.flatMap(({ from, except }) =>
    path.startsWith(from + "/") ? [] : imports.filter(target => target.startsWith(from + "/") && !except.includes(target.slice(from.length + 1))));
  expect(privateImports("new/helper.ts", ["plan/revision/preview.ts", "plan/revision/decision.ts"])).toEqual(["plan/revision/decision.ts"]);
  expect(shipped.flatMap(file => privateImports(relative(tools, file), writtenImports(file))
    .map(target => relative(tools, file) + " → " + target)).sort()).toEqual([
    "crew/launch-ports.ts → crew/actions/launch.ts",
    "crew/worker-ports.ts → crew/actions/close.ts",
    "crew/worker-ports.ts → crew/actions/launch.ts",
  ]);
});
