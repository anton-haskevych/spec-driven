import { afterEach, beforeEach, expect } from "bun:test";
import { readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { readIfPresent } from "../claims/atomic-file";
import { stateDirIn } from "../core/git";
import { reservationDocument } from "../crew/reservations-document";
import { confirmationFile } from "./support/runtime/codex/crew-entry-control";
import { capacityFixture, exclusive } from "./crew-capacity-fixture";
import { recordDelegation } from "./crew-delegation-fixture";
import { lease } from "./crew-registry-fixture";
import { unwrap } from "./crew-tick-fixture";
import { runText, workerPassFixture } from "./crew-worker-lifecycle-fixture";
import { assignedHistory } from "./supervised-worker-fixture";
import { gitStub } from "./stub-runner";
import { processFixture } from "./worker-process-fixture";
import { createTree, type Tree } from "./tree";

export function ownedCases() {
  let tree: Tree;
  let registry: ReturnType<typeof capacityFixture>;
  beforeEach(() => {
    tree = createTree("owned-control-");
    registry = capacityFixture(tree);
  });
  afterEach(() => {
    tree.cleanup();
    expect(registry.attempts).toEqual([]);
  });

  return () => confirmed(tree, registry);
}

export function replace(path: string) {
  const bytes = readFileSync(path);
  unlinkSync(path);
  writeFileSync(path, bytes);
}

async function confirmed(tree: Tree, registry: ReturnType<typeof capacityFixture>) {
  const { common, cwd: projectDir, worker: path } = registry;
  const base = { branch: "main", url: "/origin", head: "b".repeat(40) };
  const head = "e".repeat(40);
  const git = gitStub({ commonDir: common, answers: [
    [["git", "remote", "get-url", "--all", "origin"], { stdout: base.url }],
    [["git", "--no-replace-objects", "merge-base", "--is-ancestor", "a".repeat(40), head], { code: 0 }],
    [["git", "--no-replace-objects", "log", "-1", "--format=%s", head], { stdout: "[handoff] alpha: phase 1" }],
    [["git", "ls-remote", "--refs", "origin", "refs/heads/feat/alpha-pr-a"], { stdout: head + "\trefs/heads/feat/alpha-pr-a" }],
  ] });
  const f = workerPassFixture(tree, { common, projectDir, runner: git }, runText, { path, base, head: "a".repeat(40) });
  f.authority.read = exclusive(registry);
  const run = unwrap(await f.authority.read("registered", lease)).controllers[0]!;
  const marker = confirmationFile(f.controller, run);
  const file = stateDirIn(common, "crew", "reservations.json");
  const runFile = stateDirIn(common, "crew", "run-alpha.md");
  const saved = () => reservationDocument(readIfPresent(file) ?? "", common)?.[0];
  await f.approve();
  recordDelegation(f);
  const result = await f.pass();
  if (!result.ok || !("follow" in result) || result.value.kind !== "wait") throw Error("missing confirmed follow");
  const { handle } = result.value.worker;
  expect(saved()).toEqual({ state: "owned", handle });
  expect(f.calls.filter(c => c.method === "turn/start")).toHaveLength(1);
  const user = assignedHistory(f);
  return { ...f, head, user, marker, file, runFile, saved, handle, follow: result.follow };
}

type Pass = Awaited<ReturnType<typeof confirmed>>;

export function yielded(f: Pass) {
  const job = processFixture(f.handle, "yielded");
  const { processId, itemId } = job.trial;
  const terminal = { processId, itemId, cwd: f.handle.reservation.cwd, command: job.command, osPid: null };
  const terminals: Record<string, unknown>[] = [terminal];
  const effects: unknown[] = [];
  f.transport.processReceipt = job.capture();
  const read = f.native.ports.request;
  f.native.ports.request = (call, signal) => call.method === "thread/backgroundTerminals/list"
    ? Promise.resolve({ ok: true, value: { data: structuredClone(terminals), nextCursor: null } }) : read(call, signal);
  const interrupt = f.transport.interrupt;
  f.transport.interrupt = async (call, signal) => {
    effects.push(call);
    f.native.state.actions.unshift({ ...job.item, status: "failed", exitCode: null });
    return interrupt(call, signal);
  };
  f.transport.terminate = async call => {
    effects.push(call);
    terminals.length = 0;
    job.listing.stdout = job.parent;
    return { ok: true, value: { terminated: true } };
  };
  return { ...job, terminal, terminals, effects };
}
