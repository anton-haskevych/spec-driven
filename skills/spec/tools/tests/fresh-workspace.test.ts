import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, renameSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { managedClaude } from "../runtime/claude/managed";
import { sessionKey } from "../runtime/identity";
import { allocateFreshWorkspace, freshWorkspaceProof } from "../sessions/fresh-workspace";
import { legacyClaudeRef } from "../sessions/own";
import { liveSession } from "./factories";
import { runtimeSession } from "./runtime-claim-factories";
import { stubRunner } from "./stub-runner";
import { createTree, type Tree } from "./tree";

let tree: Tree;
const sessionId = "old";
const ref = legacyClaudeRef(sessionId);
const key = sessionKey(ref);
const start = { pid: 1001, procStart: "Thu Oct  1 22:53:33 2020" };
const processes = new Map([[key, start]]);
const input = {
  snapshot: { coverage: [], sessions: [runtimeSession(ref)] },
  startDirs: new Map<string, string>(), claudeProcesses: processes,
};

beforeEach(() => { tree = createTree(); });
afterEach(() => tree.cleanup());

function allocate(initial = processes) {
  const root = realpathSync(tree.root);
  const common = join(root, ".git");
  const scope = { path: join(root, "alpha"), common, branch: "feat/alpha", generation: "fixture" };
  const allocation = allocateFreshWorkspace(scope, initial);
  return { ...allocation, scope };
}

const accepted = { ok: true, value: true } as const;

function fixture(initial = processes) {
  const { path: stage, scope: request, reserve } = allocate(initial);
  const reservation = reserve(stage, () => accepted);
  if (!reservation.ok) throw Error(reservation.reason);
  const { path } = reservation.value;
  const scope = { ...request, path };
  const admin = join(scope.common, "worktrees", "fixture");
  mkdirSync(admin, { recursive: true });
  const link = join(path, ".git");
  writeFileSync(link, "gitdir: " + admin + "\n");
  writeFileSync(join(admin, "gitdir"), link + "\n");
  expect(reservation.value.record().ok).toBeTrue();
  return { path, scope, link, receipt: join(admin, "spec-fresh-workspace.json"), proof: freshWorkspaceProof(scope) };
}

test("the same verified Claude process is bound across managed reads without relying on activity or cwd", async () => {
  tree.write("sessions/1001.json", JSON.stringify(liveSession({ ...start, sessionId, cwd: tree.root, status: "busy" })));
  const runner = stubRunner([[["ps", "-o", "pid=,lstart="], { stdout: start.pid + " " + start.procStart + "\n" }]]);
  const native = managedClaude({ runner, claudeHome: tree.root, startDirs: () => new Map() }, false);
  if (!native.ok) throw Error(native.reason);
  const { reader, processes, startDirs } = native.value;
  const { proof } = fixture(new Map(processes));
  const observed = { snapshot: await reader.read("now"), claudeProcesses: processes, startDirs };
  expect(proof.directories(observed).get(key)).toBeNull();
  expect(startDirs.has(key)).toBeFalse();
  expect(proof.directories({ ...observed, startDirs: new Map([[key, "/known"]]) }).get(key)).toBe("/known");
});

test("a changed pid, start time, registration or generation gets no exclusion", () => {
  const { proof, scope } = fixture();
  for (const proc of [{ ...start, pid: 1002 }, { ...start, procStart: "Fri Oct  2 22:53:33 2020" }]) {
    expect(proof.directories({ ...input, claudeProcesses: new Map([[key, proc]]) }).has(key)).toBeFalse();
  }
  const other = legacyClaudeRef("resumed");
  const snapshot = { coverage: [], sessions: [runtimeSession(other)] };
  expect(proof.directories({ ...input, snapshot, claudeProcesses: new Map([[sessionKey(other), start]]) }).size).toBe(0);
  for (const change of [{ branch: "feat/other" }, { generation: "another" }, { common: scope.common + "-other" }]) {
    expect(freshWorkspaceProof({ ...scope, ...change }).directories(input).size).toBe(0);
  }
});

test.each(["unknown", "2001", "2020-10-01", "Thu Oct  1 22:53:33 2099"])("an unverifiable or later process start %s stays unknown", (procStart) => {
  const claudeProcesses = new Map([[key, { ...start, procStart }]]);
  const { proof, receipt } = fixture(claudeProcesses);
  expect(JSON.parse(readFileSync(receipt, "utf8")).processes).toEqual([]);
  expect(proof.directories({ ...input, claudeProcesses }).size).toBe(0);
});

test("only the exclusively allocated, unchanged physical directory can be recorded", () => {
  const { path: stage, reserve } = allocate();
  expect(reserve(stage + "-existing", () => accepted).ok).toBeFalse();
  const reservation = reserve(stage, () => accepted);
  if (!reservation.ok) throw Error(reservation.reason);
  const { path } = reservation.value;
  expect(existsSync(stage)).toBeFalse();
  expect(reserve(stage, () => accepted).ok).toBeFalse();
  expect(reservation.value.current()).toBeTrue();
  renameSync(path, path + "-old");
  mkdirSync(path);
  expect(reservation.value.current()).toBeFalse();
  expect(reservation.value.record().ok).toBeFalse();
});

test("publication cannot replace an empty destination that appeared after validation", () => {
  const { path: stage, reserve } = allocate();
  let destination = "";
  let inode = 0n;
  const result = reserve(stage, (path) => {
    destination = path;
    mkdirSync(path);
    inode = lstatSync(path, { bigint: true }).ino;
    return accepted;
  });
  expect(result.ok).toBeFalse();
  expect(existsSync(stage)).toBeFalse();
  expect(lstatSync(destination, { bigint: true }).ino).toBe(inode);
});

test.each(["refusal", "swapped", "nonempty"])("staging preserves changed paths on %s", (event) => {
  const { path: stage, reserve } = allocate();
  let destination = "";
  const result = reserve(stage, (path) => {
    destination = path;
    if (event === "refusal") return { ok: false, reason: "declined" };
    if (event === "swapped") {
      renameSync(stage, stage + "-old");
      mkdirSync(stage);
    } else writeFileSync(join(stage, "keep"), "work");
    return accepted;
  });
  expect(destination).toContain("-fresh-");
  expect(result.ok).toBeFalse();
  expect(existsSync(destination)).toBeFalse();
  expect(existsSync(stage)).toBe(event !== "refusal");
  if (event === "swapped") expect(existsSync(stage + "-old")).toBeTrue();
  if (event === "nonempty") expect(readFileSync(join(stage, "keep"), "utf8")).toBe("work");
});

test.each(["directory", "rewritten identity", "link", "receipt", "symlink", "corrupt", "append"])("a replaced or missing %s invalidates both fresh and pinned proof", (event) => {
  const { proof, path, scope, receipt, link } = fixture();
  expect(proof.directories(input).get(key)).toBeNull();
  if (event === "directory" || event === "rewritten identity") {
    renameSync(path, path + "-old");
    mkdirSync(path);
    renameSync(join(path + "-old", ".git"), link);
    if (event === "rewritten identity") {
      const { dev, ino, birthtimeNs } = lstatSync(path, { bigint: true });
      const identity = [dev, ino, birthtimeNs].join("/");
      writeFileSync(receipt, readFileSync(receipt, "utf8").replace(/"identity":"[^"]+"/, '"identity":"' + identity + '"'));
    }
  }
  if (event === "link") unlinkSync(link);
  if (event === "receipt") unlinkSync(receipt);
  if (event === "symlink") {
    renameSync(receipt, receipt + "-old");
    symlinkSync(receipt + "-old", receipt);
  }
  if (event === "corrupt") writeFileSync(receipt, "{}");
  if (event === "append") writeFileSync(receipt, readFileSync(receipt, "utf8").replace('"processes":[', '"processes":["later",'));
  expect(proof.verify().ok).toBeFalse();
  expect(proof.directories(input).size).toBe(0);
  expect(freshWorkspaceProof(scope).directories(input).size).toBe(0);
});
