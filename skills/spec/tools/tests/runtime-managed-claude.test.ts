import { afterEach, beforeEach, expect, test } from "bun:test";
import { realpathSync } from "node:fs";
import { hostname } from "node:os";
import { sessionCommand } from "../commands/session";
import { managedClaude } from "../runtime/claude/managed";
import { legacyClaudeRef } from "../sessions/own";
import { sessionDocPath } from "../sessions/session-doc";
import { fakeCheckout, phaseDeps } from "./command-deps";
import { liveSession } from "./factories";
import { seedRecord } from "./fake-record";
import { sessionDoc } from "./record-factories";
import { stubRunner } from "./stub-runner";
import { createTree, type Tree } from "./tree";

let home: Tree;
const procStart = "Thu Oct  1 22:53:33 2026";
const first = process.ppid + 1;
const second = first + 1;
const row = (pid: number) => `${pid} ${procStart}\n`;

beforeEach(() => {
  home = createTree("spec-managed-process-");
});
afterEach(() => home.cleanup());

function register(pid: number, parkedJobId?: string) {
  const data = liveSession({ sessionId: "current", pid, procStart, cwd: home.root, parkedJobId });
  home.write(`sessions/${pid}.json`, JSON.stringify(data));
}

function input(parent: string, stdout = row(first)) {
  const runner = stubRunner([
    [["ps", "-o", "pid=,lstart="], { stdout }],
    [["ps", "-o", "ppid="], { stdout: parent }],
  ]);
  return { runner, claudeHome: home.root, startDirs: () => new Map<number, string>() };
}

test("only verified process ancestry can bind Claude to this command", async () => {
  register(first);
  const own = managedClaude(input(String(first)), true);
  if (!own.ok) throw new Error(own.reason);
  expect(own.value.binding).toEqual(legacyClaudeRef("current"));
  const snapshot = await own.value.reader.read("now");
  expect(snapshot.sessions[0]?.cwd).toBe(realpathSync(home.root));
  expect(own.value.startDirs.size).toBe(0);
  for (const parent of ["1", "", "garbage", "234\n567", String(process.ppid)]) {
    expect(managedClaude(input(parent), true).ok).toBe(false);
  }
});

test("an environment-free Claude board write checks the initiating process again before publication", async () => {
  register(first);
  const own = legacyClaudeRef("current");
  const checkout = fakeCheckout({ commonDir: home.root });
  const doc = sessionDoc({ ref: own, host: hostname(), who: "spec-tests" });
  const tip = seedRecord(checkout.record, { [sessionDocPath(own)]: doc });
  const deps = phaseDeps({
    ...checkout, env: {}, now: () => new Date("2026-12-11"),
    boardSession: {
      own, sources: [own.source], verifyLease: () => ({ ok: true, value: true }),
      readClaudeInitiator: () => managedClaude(input(String(first)), true),
    },
  });
  const commit = checkout.record.commit;
  checkout.record.commit = (...args) => {
    const result = commit(...args);
    register(first, "parked");
    return result;
  };
  expect(await sessionCommand(home.root, ["end"], deps)).toContain("cannot verify initiating Claude session");
  expect(checkout.record.tip).toBe(tip);
  checkout.record.commit = commit;
  register(first);
  expect(await sessionCommand(home.root, ["end"], deps)).toContain("removed");
});

test("parked processes remain visible, cannot initiate, and cannot disappear behind a newer session", async () => {
  register(first, "job");
  expect(managedClaude(input(String(first)), true).ok).toBe(false);
  const other = managedClaude(input(""), false);
  if (!other.ok) throw new Error(other.reason);
  const snapshot = await other.value.reader.read("now");
  expect(snapshot.sessions[0]?.continuation).toEqual(legacyClaudeRef("job"));
  register(second);
  for (const initiating of [true, false]) {
    expect(managedClaude(input(String(second), row(first) + row(second)), initiating)).toMatchObject({
      ok: false, reason: expect.stringContaining("ambiguous"),
    });
  }
});
