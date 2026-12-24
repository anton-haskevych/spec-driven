import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, readdirSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { withoutOlderWriters } from "../../old-files/older-writers";
import { ownerIn, processTable, type Owner } from "../../workspaces/process-owner";
import { createTree, type Tree } from "../tree";

let tree: Tree;
let dir: string;
beforeEach(() => {
  tree = createTree("older-writers-");
  dir = join(tree.root, "spec-board");
  mkdirSync(dir);
});
afterEach(() => tree.cleanup());

const files = () => readdirSync(dir);
const move = () => withoutOlderWriters(tree.root, () => ({ ok: true, value: files() }), { writer: 30, lock: 30 });
const record = (key: string, owner: Owner) => writeFileSync(join(dir, `lock-owner-${key}.json`), JSON.stringify({ ...owner, command: "crew tick" }));

async function endedOwner(): Promise<Owner> {
  const child = Bun.spawn(["true"], { detached: true });
  await child.exited;
  return { host: hostname(), pid: child.pid, group: child.pid, started: "Mon Dec 21 10:00:00 2026", peers: [] };
}

test("while something moves, older versions find the lock they stop at", async () => {
  const texts = await withoutOlderWriters(tree.root, () => ({ ok: true, value: readFileSync(join(dir, "workspace.lock"), "utf8") }));
  expect(texts).toEqual({ ok: true, value: expect.stringMatching(/^[a-f0-9-]{36}$/) });
  expect(files()).toEqual([]);
});

test("an older command that still writes keeps its files, and nothing is moved", async () => {
  const key = crypto.randomUUID(), writer = `workspace.legacy-${process.pid}-${key}`;
  writeFileSync(join(dir, writer), `${key}|spec:["alpha"]`);
  record(key, ownerIn(processTable()!)!);
  const before = files();
  expect(await move()).toEqual({ ok: false, reason: `a command of an older version is still writing here · spec-board/${writer}: process ${process.pid} is still running` });
  expect(files()).toEqual(before);
});

test("a lock somebody else holds stays theirs", async () => {
  const key = crypto.randomUUID();
  writeFileSync(join(dir, "workspace.lock"), key);
  record(key, ownerIn(processTable()!)!);
  expect(await move()).toMatchObject({ ok: false, reason: expect.stringContaining("is still running") });
  expect(readFileSync(join(dir, "workspace.lock"), "utf8")).toBe(key);
});

test("whatever killed commands left is cleared, also by the records of the versions before 2.98 and an interrupted publication", async () => {
  const owner = await endedOwner();
  const [writer, pass, unrecorded, publishing] = [0, 1, 2, 3].map(() => crypto.randomUUID());
  for (const key of [writer, pass, unrecorded]) writeFileSync(join(dir, `workspace.legacy-${owner.pid}-${key}`), key!);
  mkdirSync(join(dir, `workspace.legacy-${owner.pid}-${writer}.lock`));
  record(writer!, owner);
  writeFileSync(join(dir, `pass-${"a".repeat(64)}-${pass}`), JSON.stringify({ launcher: { ...owner, nonce: pass, launchKey: "alpha" }, scope: "" }));
  writeFileSync(join(dir, "workspace.lock"), `publish-${owner.pid}-${publishing}:${"c".repeat(40)}:${"d".repeat(64)}`);
  record(publishing!, owner);
  expect((await move()).ok).toBeTrue();
  expect(files()).toEqual([]);
});

test.each(["workspace.lock", "workspace.legacy-transfer"])("%s that nobody knows holds the move for an hour, not for good", async (name) => {
  writeFileSync(join(dir, name), "unknown");
  expect(await move()).toMatchObject({ ok: false, reason: expect.stringContaining(`spec-board/${name}: no record of who left it`) });
  expect(files()).toEqual([name]);
  const long = new Date(Date.now() - 61 * 60_000);
  utimesSync(join(dir, name), long, long);
  expect((await move()).ok).toBeTrue();
  expect(files()).toEqual([]);
});
