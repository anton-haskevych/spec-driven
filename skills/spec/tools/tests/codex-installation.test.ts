import { afterAll, beforeAll, expect, test } from "bun:test";
import { readFileSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { LOCAL_CODEX } from "../runtime/sessions";
import { inspectCandidate, type CandidateAssets } from "../runtime/package/candidate";
import { readCodexInstallation, type CodexInstallationReader } from "../runtime/codex/installation";
import { copyCandidateFiles } from "./packaged-entry-fixture";
import { createTree, type Tree } from "./tree";

let tree: Tree;
let cwd: string;
let assets: CandidateAssets;
const id = "spec-driven@isolated";

beforeAll(() => {
  tree = createTree("codex-installation-");
  cwd = realpathSync(tree.root);
  const root = join(cwd, "candidate");
  copyCandidateFiles(root);
  const inspected = inspectCandidate(root);
  if (!inspected.ok) throw Error(inspected.reason);
  assets = inspected.value;
});
afterAll(() => tree?.cleanup());

function fixture() {
  const plugin = {
    id, name: "spec-driven", enabled: true, installed: true, availability: "AVAILABLE", disabledReason: null,
    localVersion: assets.version, version: "future-release",
  };
  const market = { name: "isolated", plugins: [plugin] };
  const canonical = { name: "spec-driven:spec", path: join(assets.root, "skills/spec/SKILL.md"), enabled: true, pluginId: id };
  const alias = { ...canonical, name: "spec-driven:spec-execute", path: join(assets.root, "skills/spec-execute/SKILL.md") };
  const row = { cwd, skills: [canonical, alias], errors: [] };
  const replies: Record<string, unknown> = {
    "plugin/installed": { marketplaces: [market], marketplaceLoadErrors: [] },
    "skills/list": { data: [row] },
  };
  const calls: unknown[] = [];
  const reader: CodexInstallationReader = {
    source: { ...LOCAL_CODEX },
    async request(method, params) {
      calls.push({ method, params });
      return { ok: true, value: replies[method] };
    },
  };
  const input = { cwd, revision: assets.revision, source: { ...LOCAL_CODEX }, skillPath: alias.path };
  const run = (signal?: AbortSignal) => readCodexInstallation(input, reader, signal);
  return { plugin, market, canonical, alias, row, replies, reader, calls, input, run };
}

test("correlates only the local materialization and enabled skill paths, without inferring session selection", async () => {
  const f = fixture();
  const expected = { ok: true, value: { id, enabled: true, ...assets } } as const;
  f.row.skills.push({ ...f.canonical, path: join(cwd, "other"), name: "other", pluginId: "other@market" });
  f.market.plugins.push({ ...f.plugin, name: "another", id: "another@isolated" });
  expect(await f.run()).toEqual(expected);
  expect(f.calls).toEqual([
    { method: "plugin/installed", params: { cwds: [cwd] } },
    { method: "skills/list", params: { cwds: [cwd], forceReload: true } },
  ]);
  expect(await readCodexInstallation({ cwd, source: LOCAL_CODEX, revision: assets.revision }, f.reader)).toEqual(expected);
});

test("refuses ambiguous or incomplete installation metadata including a disabled duplicate", async () => {
  const { replies, plugin, market, run } = fixture();
  for (const marketplaces of [[], [market, market], [null], [{ ...market, name: "other" }],
    [{ ...market, plugins: [plugin, { ...plugin, enabled: false }] }]]) {
    replies["plugin/installed"] = { marketplaces, marketplaceLoadErrors: [] };
    expect((await run()).ok).toBeFalse();
  }
  for (const patch of [{ installed: false }, { enabled: false }, { localVersion: null, version: assets.version },
    { localVersion: "older" }, { disabledReason: "unknown" }, { availability: "DISABLED_BY_ADMIN" },
    { name: "other" }, { id: "other@isolated" }]) {
    replies["plugin/installed"] = { marketplaces: [{ ...market, plugins: [{ ...plugin, ...patch }] }], marketplaceLoadErrors: [] };
    expect((await run()).ok).toBeFalse();
  }
  replies["plugin/installed"] = { marketplaces: [market], marketplaceLoadErrors: [{}] };
  expect((await run()).ok).toBeFalse();
});

test("requires an exact project and unambiguous plugin ownership of the active skill", async () => {
  const { replies, row, canonical, alias, run } = fixture();
  for (const data of [[], [row, row], [{ ...row, cwd: assets.root }], [{ ...row, errors: [{}] }]]) {
    replies["skills/list"] = { data };
    expect((await run()).ok).toBeFalse();
  }
  for (const skills of [[alias], [canonical], [canonical, alias, alias], [canonical, alias, null],
    [canonical, alias, { ...canonical, name: "other", pluginId: "other@market" }],
    [canonical, { ...alias, pluginId: null }], [{ ...canonical, enabled: false }, alias],
    [canonical, { ...alias, enabled: false }], [canonical, { ...alias, name: "spec-driven:spec-review" }],
    [canonical, { ...alias, pluginId: "spec-driven@other" }], [canonical, { ...alias, path: join(cwd, "skills/spec-execute/SKILL.md") }]]) {
    replies["skills/list"] = { data: [{ ...row, skills }] };
    expect((await run()).ok).toBeFalse();
  }
});

test("rejects path aliases, unexpected selection, source substitution and unpinned revision", async () => {
  const link = join(cwd, "linked");
  symlinkSync(assets.root, link);
  const f = fixture();
  f.canonical.path = join(link, "skills/spec/SKILL.md");
  f.input.skillPath = f.alias.path = join(link, "skills/spec-execute/SKILL.md");
  expect((await f.run()).ok).toBeFalse();
  for (const patch of [{ cwd: link }, { cwd: "." }, { source: { ...LOCAL_CODEX, key: "other" } },
    { skillPath: join(assets.root, "skills/spec/execute.md") }, { revision: "" }, { revision: "sha256:" + "a".repeat(64) }]) {
    const g = fixture();
    expect((await readCodexInstallation({ ...g.input, ...patch }, g.reader)).ok).toBeFalse();
  }
  const g = fixture();
  g.reader.source.key = "different";
  expect((await g.run()).ok).toBeFalse();
  expect(g.calls).toEqual([]);
});

test("a same-version disk change invalidates the pinned revision", async () => {
  const file = join(assets.root, "skills/spec/execute.md");
  const original = readFileSync(file);
  try {
    writeFileSync(file, "changed");
    expect((await fixture().run()).ok).toBeFalse();
  } finally {
    writeFileSync(file, original);
  }
});

test("reader failure, source changes and cancellation stop observation", async () => {
  const f = fixture();
  const request = f.reader.request;
  f.reader.request = async (...args) => {
    f.reader.source.key = "other";
    return request(...args);
  };
  expect((await f.run()).ok).toBeFalse();
  const g = fixture();
  expect((await g.run(AbortSignal.abort())).ok).toBeFalse();
  expect(g.calls).toEqual([]);
  g.reader.request = async () => { throw Error("unavailable"); };
  expect((await g.run()).ok).toBeFalse();
  g.reader.request = async () => ({ ok: false, reason: "unavailable" });
  expect((await g.run()).ok).toBeFalse();
  g.reader.request = () => new Promise(() => {});
  expect((await g.run(AbortSignal.timeout(20))).ok).toBeFalse();
});

test("a prefixed system skill may coexist but cannot shadow an installed entry", async () => {
  const { replies, row, alias, run } = fixture();
  const system = { name: "spec-driven:openai-docs", pluginId: null, scope: "system", enabled: true,
    path: join(cwd, "skills/.system/openai-docs/SKILL.md") };
  for (const skills of [[system, ...row.skills], [...row.skills, system]]) {
    replies["skills/list"] = { data: [{ ...row, skills }] };
    expect((await run()).ok).toBeTrue();
  }
  for (const replacement of [{ name: alias.name }, { path: alias.path }, { scope: "user" }, { pluginId: "another@market" }]) {
    replies["skills/list"] = { data: [{ ...row, skills: [{ ...system, ...replacement }, ...row.skills] }] };
    expect((await run()).ok).toBeFalse();
  }
});

test("a pinned skill identifies one of two coexisting installations by exact path and bytes", async () => {
  const other = join(cwd, "ordinary");
  copyCandidateFiles(other);
  writeFileSync(join(other, "skills/spec/execute.md"), "different bytes");
  for (const reverse of [false, true]) for (const alias of [false, true]) {
    const f = fixture();
    const pluginId = "spec-driven@ordinary";
    const markets = [f.market, { name: "ordinary", plugins: [{ ...f.plugin, id: pluginId }] }];
    f.replies["plugin/installed"] = { marketplaces: reverse ? markets.reverse() : markets, marketplaceLoadErrors: [] };
    const siblings = f.row.skills.map(skill => ({ ...skill, pluginId, path: skill.path.replace(assets.root, other) }));
    f.row.skills.push(...siblings);
    if (reverse) f.row.skills.reverse();
    const skill = alias ? f.alias : f.canonical;
    f.input.skillPath = skill.path;
    expect(await f.run()).toMatchObject({ ok: true, value: { ...assets, id } });
    expect((await readCodexInstallation({ cwd, source: LOCAL_CODEX, revision: assets.revision }, f.reader)).ok).toBeFalse();
    const otherSkill = siblings[alias ? 1 : 0]!;
    expect((await readCodexInstallation({ ...f.input, skillPath: otherSkill.path }, f.reader)).ok).toBeFalse();
    otherSkill.path = skill.path;
    expect((await f.run()).ok).toBeFalse();
  }
});
