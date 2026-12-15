import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { CLAIM_REFS, claimRef } from "../claims/remote-payload";
import type { Result } from "../core/result";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { RECORD_REF } from "../record/layout";
import { relocateWriter } from "../runtime/codex/writer-relocation";
import type { RelocationPort } from "../runtime/codex/writer-relocation";
import type { WriterSourceEvidence } from "../runtime/codex/writer-pair";
import type { SessionSnapshot } from "../runtime/sessions";
import { activateWriter, rollbackWriter, verifyWriter, type WriterContext } from "../runtime/writer-contract";
import { CLAUDE_CODE_SOURCE } from "../sessions/own";
import { withWorkspaceLease } from "../workspaces/coordination";
import { claimDocument, runtimeSession } from "./runtime-claim-factories";
import { gitStub } from "./stub-runner";
import { createTree, type Tree } from "./tree";

function unwrap<T>(result: Result<T>): T {
  if (!result.ok) throw Error(result.reason);
  return result.value;
}

const own = { source: LOCAL_CODEX, id: "active-owner" };
const workflow = "skills/spec/execute.md";
const inspectWorkflow: WriterContext["inspectCandidate"] = (path) => {
  try {
    const root = realpathSync(path);
    const file = join(root, workflow);
    if (realpathSync(file) !== file) return { ok: false, reason: "linked workflow" };
    const revision = "sha256:" + Bun.SHA256.hash(readFileSync(file), "hex");
    return { ok: true, value: { root, version: "fixture", revision } };
  } catch {
    return { ok: false, reason: "missing workflow" };
  }
};
const executing = unwrap(inspectWorkflow(join(import.meta.dir, "../../../..")));
const { version, revision } = executing;
const holder = { host: hostname(), user: "spec-tests" };
let tree: Tree;
beforeEach(() => { tree = createTree("writer-relocation-"); });
afterEach(() => tree.cleanup());

function originFixture(cwd: string) {
  const url = { stdout: "https://fixture.invalid/repo\n" };
  const advertisement = { stdout: "" };
  const payload = { stdout: "" };
  const runner = gitStub({ commonDir: join(cwd, ".git"), answers: [
    [["git", "remote", "get-url", "--all", "origin"], url],
    [["git", "remote", "get-url", "--push", "--all", "origin"], url],
    [["git", "config", "--name-only", "--get-regexp", "^url\\..*\\.(insteadof|pushinsteadof)$"], { code: 1 }],
    [["git", "ls-remote", "--refs", "origin", CLAIM_REFS + "/*"], advertisement],
    [["git", "ls-remote", "--refs", "origin", RECORD_REF], {}],
    [["git", "ls-remote", "--refs", "origin", CLAIM_REFS + "/*", RECORD_REF], advertisement],
    [["git", "fetch", "-q", "--stdin", "--refmap=", "--no-write-fetch-head", "--no-prune",
      "--no-tags", "--no-recurse-submodules", "--no-auto-maintenance", "origin"], {}],
    [["git", "--no-replace-objects", "cat-file", "--batch"], payload],
    [["git", "--no-optional-locks", "worktree", "list", "--porcelain", "-z"],
      { stdout: "worktree " + cwd + "\0HEAD " + "a".repeat(40) + "\0branch refs/heads/main\0\0" }],
  ] });
  return { runner, url, advertisement, payload };
}

function evidence(cwd: string, root: string, native: { own: typeof own; initial: SessionSnapshot; refreshSessions(): Promise<Result<SessionSnapshot>> }) {
  const plugin = { id: "spec-driven@test", root, version, enabled: true };
  const host: WriterSourceEvidence = { source: CLAUDE_CODE_SOURCE, cwd, state: "complete", installations: [plugin], sessions: [] };
  const loaded = { kind: "codex-skill" as const, path: join(executing.root, "skills/spec/SKILL.md"), revisionAtLoad: revision };
  const port: RelocationPort = {
    inspectCandidate: inspectWorkflow,
    async sessions() { return { ok: true, value: native }; },
    async readHost(_, source) {
      return { ok: true, value: source.runtime === "claude" ? host : {
        source, cwd, state: "complete", installations: [{ ...plugin, root: executing.root }], sessions: [{ ref: own, cwd, loaded: [loaded] }],
      } };
    },
  };
  return { host, loaded, port };
}

async function moved() {
  const cwd = realpathSync(tree.root);
  const old = join(cwd, "old");
  const root = join(cwd, "new");
  tree.write(join("old", workflow), readFileSync(join(executing.root, workflow), "utf8"));
  const { runner, url, advertisement, payload } = originFixture(cwd);
  const installations = [
    { source: CLAUDE_CODE_SOURCE, candidate: unwrap(inspectWorkflow(old)) },
    { source: LOCAL_CODEX, candidate: executing },
  ];
  const initial: SessionSnapshot = {
    sessions: [runtimeSession(own, { cwd })],
    coverage: installations.map(({ source }) => ({ source, state: "complete" })),
  };
  const native = { own, initial, refreshSessions: async (): Promise<Result<SessionSnapshot>> => ({ ok: true, value: initial }) };
  const context = { projectDir: cwd, runner, own, installations, inspectCandidate: inspectWorkflow, refreshSessions: native.refreshSessions };
  const generation = unwrap(await withWorkspaceLease(cwd, runner, (verifyLease) =>
    activateWriter({ ...context, verifyLease }, initial, true)));
  const file = join(cwd, ".git/spec-board/writer-floor.json");
  const bytes = readFileSync(file, "utf8");
  renameSync(old, root);
  const current = { ...context, installations: [
    { source: CLAUDE_CODE_SOURCE, candidate: unwrap(inspectWorkflow(root)) },
    { source: LOCAL_CODEX, candidate: executing },
  ] };
  const verify = () => withWorkspaceLease(cwd, runner, async (verifyLease) => verifyWriter({ ...current, verifyLease }, generation));
  const rollback = () => withWorkspaceLease(cwd, runner, (verifyLease) => rollbackWriter({ ...current, verifyLease }, initial, generation));
  const { host, loaded, port } = evidence(cwd, root, native);
  const request = { cwd, own, generation };
  const run = () => relocateWriter(request, port, runner);
  function activeClaim(actor = own) {
    const record = { ...claimDocument({ ref: actor, workspace: cwd }).record, holder, claimGeneration: crypto.randomUUID() };
    const sha = "a".repeat(40);
    const commit = "tree " + "b".repeat(40) + "\n\n" + JSON.stringify(record);
    advertisement.stdout = sha + "\t" + claimRef("alpha", "1") + "\n";
    payload.stdout = sha + " commit " + Buffer.byteLength(commit) + "\n" + commit + "\n";
    const { originKey } = JSON.parse(bytes);
    return tree.write(".git/spec-board/claims/alpha#1.json", JSON.stringify({ ...record, originClaimSha: sha, originKey }));
  }
  return { request, run, activeClaim, port, native, loaded, host, file, bytes, url, advertisement, old, root, verify, rollback };
}

test("ordinary verification and rollback stay closed until the identical peer is recovered", async () => {
  const f = await moved();
  expect((await f.verify()).ok).toBeFalse();
  expect((await f.rollback()).ok).toBeFalse();
  expect(readFileSync(f.file, "utf8")).toBe(f.bytes);
  expect(unwrap(await f.run())).toBeTrue();
  expect(unwrap(await f.verify())).toBeTrue();
  expect(unwrap(await f.rollback())).toBeTrue();
});

test("a verified relocation replaces one root and preserves the exact active claim, origin and generation", async () => {
  const f = await moved();
  const claim = f.activeClaim();
  const initial = readFileSync(claim);
  expect(unwrap(await f.run())).toBeTrue();
  expect(readFileSync(f.file, "utf8")).toBe(f.bytes.replace(f.old, f.root));
  expect(unwrap(await f.verify())).toBeTrue();
  expect((await f.rollback()).ok).toBeFalse();
  expect(readFileSync(claim)).toEqual(initial);
  expect((await f.run()).ok).toBeFalse();
});

test("a known path, stale session or edited candidate cannot authorize relocation", async () => {
  const f = await moved();
  const original = f.port.readHost;
  f.port.readHost = async () => ({ ok: false, reason: "paths only" });
  expect((await f.run()).ok).toBeFalse();
  f.port.readHost = original;
  f.host.state = "partial";
  expect((await f.run()).ok).toBeFalse();
  f.host.state = "complete";
  f.loaded.revisionAtLoad = "sha256:" + "a".repeat(64);
  expect((await f.run()).ok).toBeFalse();
  f.loaded.revisionAtLoad = revision;
  f.native.own = { ...own, id: "stale" };
  expect((await f.run()).ok).toBeFalse();
  f.native.own = own;
  writeFileSync(join(f.root, "skills/spec/execute.md"), "edited");
  expect((await f.run()).ok).toBeFalse();
  expect(readFileSync(f.file, "utf8")).toBe(f.bytes);
});

async function expectRefusedRecords(f: Awaited<ReturnType<typeof moved>>, records: string[]) {
  for (const text of records) {
    expect(text).not.toBe(f.bytes);
    writeFileSync(f.file, text);
    expect((await f.run()).ok).toBeFalse();
    expect(readFileSync(f.file, "utf8")).toBe(text);
  }
}

test("relocation leaves malformed records, stale generations and unknown schemas or fields unchanged", async () => {
  const f = await moved();
  await expectRefusedRecords(f, [
    "{", f.bytes.replace(f.request.generation, crypto.randomUUID()), f.bytes.replace('"schemaVersion":1', '"schemaVersion":2'),
    f.bytes.replace('{"schemaVersion":', '{"extra":1,"schemaVersion":'),
  ]);
});

test("relocation refuses a changed source, revision or version without replacing the writer record", async () => {
  const f = await moved();
  await expectRefusedRecords(f, [
    f.bytes.replace(LOCAL_CODEX.key, "other"), f.bytes.replace(revision, "sha256:" + "0".repeat(64)), f.bytes.replace(version, "old"),
  ]);
});

test("relocation refuses ambiguous roots, linked paths and a changed origin", async () => {
  const f = await moved();
  await expectRefusedRecords(f, [
    f.bytes.replace(JSON.stringify(executing.root), JSON.stringify(f.old + "-also-moved")),
    f.bytes.replace(f.old, "relative"),
  ]);
  writeFileSync(f.file, f.bytes);
  symlinkSync(f.root, f.old, "dir");
  expect((await f.run()).ok).toBeFalse();
  rmSync(f.old);
  f.url.stdout = "https://fixture.invalid/replaced\n";
  expect((await f.run()).ok).toBeFalse();
  expect(readFileSync(f.file, "utf8")).toBe(f.bytes);
});

test("another holder, an interrupted claim and a late displacement all refuse relocation", async () => {
  const f = await moved();
  f.activeClaim({ ...own, id: "other" });
  expect((await f.run()).ok).toBeFalse();
  const file = f.activeClaim();
  const initial = readFileSync(file);
  const lock = tree.write(".git/spec-board/claims/alpha#1.json.lock", "pending");
  expect((await f.run()).ok).toBeFalse();
  rmSync(lock);
  f.native.refreshSessions = async () => {
    f.advertisement.stdout = "";
    return { ok: true, value: f.native.initial };
  };
  expect((await f.run()).ok).toBeFalse();
  expect(readFileSync(file)).toEqual(initial);
  expect(readFileSync(f.file, "utf8")).toBe(f.bytes);
});

test("a late job, replacement generation or held lock survives recovery", async () => {
  const f = await moved();
  mkdirSync(f.file + ".lock");
  expect((await f.run()).ok).toBeFalse();
  rmSync(f.file + ".lock", { recursive: true });
  let change = () => { tree.write(".git/spec-board/interactive/pending.json", "pending"); };
  f.native.refreshSessions = async () => {
    change();
    return { ok: true, value: f.native.initial };
  };
  expect((await f.run()).ok).toBeFalse();
  expect(readFileSync(f.file, "utf8")).toBe(f.bytes);
  rmSync(join(f.request.cwd, ".git/spec-board/interactive/pending.json"));
  const newer = f.bytes.replace(f.request.generation, crypto.randomUUID());
  change = () => writeFileSync(f.file, newer);
  expect((await f.run()).ok).toBeFalse();
  expect(readFileSync(f.file, "utf8")).toBe(newer);
});

test("a changed native owner or lost workspace lease on the final observation blocks replacement", async () => {
  const f = await moved();
  const sessions = f.port.sessions;
  const lease = join(f.request.cwd, ".git/spec-board/workspace.lock");
  let reads = 0;
  let change = () => { f.native.own = { ...own, id: "displaced" }; };
  f.port.sessions = async (...args) => {
    if (++reads === 2) change();
    return sessions(...args);
  };
  expect((await f.run()).ok).toBeFalse();
  expect(reads).toBe(2);
  f.native.own = own;
  reads = 0;
  change = () => writeFileSync(lease, "replacement lease");
  expect((await f.run()).ok).toBeFalse();
  expect(readFileSync(lease, "utf8")).toBe("replacement lease");
  expect(readFileSync(f.file, "utf8")).toBe(f.bytes);
});

test("rollback preserves an unresolved release receipt after a verified package move", async () => {
  const f = await moved();
  expect(unwrap(await f.run())).toBeTrue();
  const floor = readFileSync(f.file);
  const receipt = join(f.request.cwd, ".git/spec-board", "native-claim-" + "a".repeat(64) + ".json");
  writeFileSync(receipt, "pending", { flag: "wx" });
  expect(unwrap(await f.verify())).toBeTrue();
  expect((await f.rollback()).ok).toBeFalse();
  expect(readFileSync(f.file)).toEqual(floor);
  expect(readFileSync(receipt, "utf8")).toBe("pending");
});
