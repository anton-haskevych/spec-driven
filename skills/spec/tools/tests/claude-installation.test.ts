import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { inspectClaudeSessionInstallation, readClaudeInstallation } from "../runtime/claude/installation";
import { inspectCandidate, type CandidateAssets } from "../runtime/codex/candidate";
import type { WriterSourceEvidence } from "../runtime/codex/writer-pair";
import { copyCandidateFiles } from "./packaged-entry-fixture";
import { asyncStubRunner } from "./stub-runner";
import { createTree, type Tree } from "./tree";

const argv = ["claude", "plugin", "list", "--json"];
const id = "spec-driven@spec-driven-marketplace";
const source = "spec-driven@inline";
const signal = new AbortController().signal;
let tree: Tree;
let cwd: string, other: string, alias: string;
let candidate: CandidateAssets;

beforeAll(() => {
  tree = createTree("claude-installation-");
  const base = realpathSync(tree.root);
  cwd = join(base, "project");
  other = join(base, "project-other");
  mkdirSync(cwd);
  mkdirSync(other);
  const root = join(base, "plugin");
  copyCandidateFiles(root);
  alias = join(base, "linked-plugin");
  symlinkSync(root, alias, "dir");
  const assets = inspectCandidate(root);
  if (!assets.ok) throw Error(assets.reason);
  candidate = assets.value;
});
afterAll(() => tree?.cleanup());

function registration() {
  return { id, scope: "user", enabled: true, projectEnabled: false, installPath: candidate.root, version: candidate.version };
}

function read(rows: unknown) {
  const runner = asyncStubRunner([[argv, { stdout: JSON.stringify(rows) }]]);
  return readClaudeInstallation(cwd, runner, signal);
}

test("list is workspace-bound and returns only verified disk evidence for the writer pair", async () => {
  const row = registration();
  const elsewhere = { ...row, scope: "project", projectPath: other, installPath: "/unavailable", version: "old" };
  const rows = [{ ...row, id: "unrelated@other" }, elsewhere, row, { ...elsewhere, scope: "local" }];
  const runner = asyncStubRunner([[argv, { stdout: JSON.stringify(rows) }]]);
  const found = await readClaudeInstallation(cwd, runner, signal);
  if (!found.ok) throw Error(found.reason);
  const installations: WriterSourceEvidence["installations"] = [found.value];
  expect(installations).toEqual([{ id, ...candidate, enabled: true }]);
  expect(runner.calls).toEqual([{ argv, cwd }]);
  expect((await read([elsewhere])).ok).toBeFalse();
  for (const scope of ["local", "project"]) {
    const selected = { ...row, scope, projectPath: cwd, projectEnabled: true };
    expect(await read([elsewhere, selected])).toEqual(found);
    expect((await read([row, selected])).ok).toBeFalse();
  }
});

test("unknown, conflicting, disabled or broken installations never establish an effective plugin", async () => {
  const row = registration();
  for (const patch of [
    { id: "spec-driven@other" }, { id: source, scope: "session" }, { enabled: false, projectEnabled: true },
    { enabled: "true" }, { scope: "local" }, { scope: "project", projectPath: "." }, { scope: "future" },
    { projectPath: cwd }, { errors: ["load failure"] }, { errorDetails: [{}] }, { errors: false },
    { installPath: alias }, { installPath: "plugin" }, { version: "0.0.1" }, { installPath: cwd },
    { readFromFolder: other, folderVersion: row.version }, { folderVersion: row.version },
  ]) expect((await read([{ ...row, ...patch }])).ok, JSON.stringify(patch)).toBeFalse();
  for (const rows of [[], null, { installed: [row] }, [row, null], [row, {}], [row, row],
    [row, { ...row, id: "spec-driven@other" }], [row, { ...row, scope: "local" }],
    [row, { ...row, id: source, scope: "session" }]]) {
    expect((await read(rows)).ok, JSON.stringify(rows)).toBeFalse();
  }
});

test("refused, malformed and cancelled lookups stay refused without returning CLI contents", async () => {
  const stdout = JSON.stringify([registration()]);
  for (const result of [{ code: 1, stdout }, { stderr: "private output", stdout }, { stdout: "private output" }]) {
    const runner = asyncStubRunner([[argv, result]]);
    const found = await readClaudeInstallation(cwd, runner, signal);
    expect(found.ok).toBeFalse();
    expect(JSON.stringify(found)).not.toContain("private output");
    expect(runner.calls).toHaveLength(1);
  }
  const runner = asyncStubRunner([[argv, { stdout }]]);
  expect((await readClaudeInstallation(".", runner, signal)).ok).toBeFalse();
  expect((await readClaudeInstallation(cwd, runner, AbortSignal.abort())).ok).toBeFalse();
  expect(runner.calls).toBeEmpty();
  const cancel = new AbortController();
  expect((await readClaudeInstallation(cwd, {
    async run() { cancel.abort(); return { code: 0, stdout, stderr: "" }; },
  }, cancel.signal)).ok).toBeFalse();
  expect((await readClaudeInstallation(cwd, { async run() { throw Error("unavailable"); } }, signal)).ok).toBeFalse();
});

function session() {
  const { root, version, revision } = candidate;
  const plugin = { name: "spec-driven", source, path: root, version };
  return { plugin, proof: { cwd, root, revisionAtLoad: revision, plugins: [plugin] } };
}

test("isolated QA requires one exact inline init selection bound to the expected workspace and package", () => {
  const { plugin, proof } = session();
  const check = (plugins: unknown) => inspectClaudeSessionInstallation(cwd, { ...proof, plugins });
  expect(check([{ name: "other", source: "other@inline" }, plugin]))
    .toEqual({ ok: true, value: { id: source, ...candidate, enabled: true } });
  for (const plugins of [[], {}, [null, plugin], [plugin, plugin], [{ ...plugin, source: id }], [{ ...plugin, name: "other" }],
    [{ ...plugin, path: alias }], [{ ...plugin, version: "stale" }], [plugin, { ...plugin, source: id }]]) {
    expect(check(plugins).ok, JSON.stringify(plugins)).toBeFalse();
  }
  expect(inspectClaudeSessionInstallation(other, proof).ok).toBeFalse();
  expect(inspectClaudeSessionInstallation(cwd, { ...proof, root: alias }).ok).toBeFalse();
});

test("same-version edits change fresh catalog evidence and invalidate an earlier inline init", async () => {
  const { proof } = session();
  const file = join(candidate.root, "skills/spec/execute.md");
  const original = readFileSync(file);
  try {
    writeFileSync(file, "changed");
    const current = await read([registration()]);
    if (!current.ok) throw Error(current.reason);
    expect(current.value.revision).not.toBe(candidate.revision);
    expect(inspectClaudeSessionInstallation(cwd, proof).ok).toBeFalse();
  } finally {
    writeFileSync(file, original);
  }
});
