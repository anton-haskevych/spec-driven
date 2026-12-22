import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, readFileSync, realpathSync, rmdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { admitBackground, releaseBackground } from "../crew/background-admission";
import { runFileStore } from "../crew/deps";
import { releaseIndependent, startIndependent } from "../crew/independent";
import { writeReleased } from "../crew/launch-released";
import { readReservations } from "../crew/machine-participants";
import { ownershipCheck } from "../crew/ownership-check";
import { newRunFile, withLaunched } from "../crew/run-state";
import { betweenWrites } from "../workspaces/admission";
import { dispatchLegacy } from "../runtime/legacy-writer";
import type { Agent } from "../sessions/agents";
import { CLAUDE_CODE_SOURCE } from "../sessions/own";
import { fastCrewDeps } from "./crew-fake-deps";
import { agent, env, OWN } from "./crew-tick-fast";
import { unwrap } from "./crew-tick-fixture";
import { createTree, type Tree } from "./tree";

let tree: Tree;
afterEach(() => tree.cleanup());

const SESSION = "abcdef12-1234-4567-8912-123456789abc";
const START = "a".repeat(40);
const END = "b".repeat(40);

// A crew with a finished Claude worker on alpha 1 and a sibling reservation on alpha 2.
async function crew() {
  tree = createTree("launch-released-");
  const root = realpathSync(tree.root);
  const lane = join(root, "inventory");
  mkdirSync(lane);
  const job: Agent = { ...agent("abcdef12", "working", "alpha execute 1"), cwd: lane, sessionId: SESSION };
  const deps = fastCrewDeps(root, { env, agents: () => ({ ok: true, value: [job] }),
    machine: { automatic: true, host: "mac", directory: () => join(root, "machine") },
    gitAnswers: [[["git", "rev-parse", "HEAD"], { stdout: END }], [["git", "rev-list", "--count", "--first-parent", "--no-merges", START + ".." + END], { stdout: "2" }]] });
  const store = unwrap(runFileStore(root, deps.runner));
  const entry = { id: "abcdef12", title: "alpha execute 1", at: "then" };
  const run = newRunFile({ runner: "anton", started: "then", overseer: OWN, caps: { workers: 4, babysitters: 1 } });
  store.write(run);
  const reserve = async (id: string) => unwrap(await admitBackground(store, deps, run, { kind: "execute", spec: "alpha", id }));
  const first = await reserve("1");
  expect(await first.bind(lane, { branch: "feat/alpha", head: START, hold: false })).toBeTrue();
  expect(await first.receipt(entry.id)).toBeTrue();
  await reserve("2");
  const text = withLaunched(run, [entry]);
  store.write(text);
  job.state = "done";
  const state = join(root, ".git/spec-board/crew");
  const reservations = join(state, "reservations.json");
  const facts = () => [...new Bun.Glob("**/launch-released-*").scanSync({ cwd: state })].map(file => join(state, file));
  const close = () => releaseBackground(store, deps, text, { entry, agents: [job], doneTasks: ["1.1"] });
  const targets = () => readReservations(join(root, ".git"))!.map(row => "reservation" in row && row.reservation.target.id);
  const as = (id: string, args: string[], act = async () => "ran") => dispatchLegacy(lane, args, deps.runner, act,
    { refusal: ownershipCheck(lane, args, { source: CLAUDE_CODE_SOURCE, id }, deps) });
  return { root, lane, deps, close, facts, targets, as, reservations };
}

test("a worker whose launch was closed cannot claim its phase again, and a new session can", async () => {
  const f = await crew();
  expect(await f.as(SESSION, ["claim", "take", "alpha", "1"])).toBe("ran");
  expect(await f.close()).toBeTrue();
  expect(f.targets()).toEqual(["2"]);
  const [file] = f.facts();
  expect(JSON.parse(readFileSync(file!, "utf8"))).toMatchObject({
    schemaVersion: 1, target: { kind: "execute", spec: "alpha", id: "1" }, run: "run.md", cwd: f.lane, session: SESSION,
    backgroundId: "abcdef12", startHead: START, endHead: END, ownCommits: 2, doneTasks: ["1.1"],
  });
  for (const args of [["claim", "take", "alpha", "1"], ["claim", "take", "alpha", "1", "--take-over"], ["push"], ["merge-back", "alpha", "--push"]])
    await expect(f.as(SESSION, args, async () => { throw Error("dispatched"); })).rejects.toThrow("launch on alpha execute 1 was closed");
  for (const args of [["claim", "release", "alpha", "1"], ["session", "end"], ["claim", "take", "alpha", "3"]])
    expect(await f.as(SESSION, args)).toBe("ran");
  expect(await f.as("12345678-new", ["claim", "take", "alpha", "1"])).toBe("ran");
});

test("a close refused at the last step leaves no fact and the worker keeps working", async () => {
  const f = await crew();
  const before = readFileSync(f.reservations, "utf8");
  mkdirSync(f.reservations + ".lock");
  expect(await f.close()).toBeFalse();
  rmdirSync(f.reservations + ".lock");
  expect(f.facts()).toEqual([]);
  expect(readFileSync(f.reservations, "utf8")).toBe(before);
  expect(await f.as(SESSION, ["phase", "tick", "alpha", "1", "1.1"])).toBe("ran");
});

test("a stop between the fact and the removal refuses the worker, and the next close finishes", async () => {
  const f = await crew();
  const before = readFileSync(f.reservations, "utf8");
  expect(await f.close()).toBeTrue();
  writeFileSync(f.reservations, before);
  const [file] = f.facts();
  const fact = readFileSync(file!, "utf8");
  await expect(f.as(SESSION, ["push"])).rejects.toThrow("Refused");
  expect(await f.close()).toBeTrue();
  expect(f.targets()).toEqual(["2"]);
  expect(f.facts()).toEqual([file!]);
  expect(readFileSync(file!, "utf8")).toBe(fact);
});

test("a write that waited while its launch was closed is refused when it resumes", async () => {
  const f = await crew();
  const written: string[] = [];
  const pending = f.as(SESSION, ["merge-back", "alpha"], async () => {
    await betweenWrites(async () => { expect(await f.close()).toBeTrue(); });
    written.push("merged");
    return "ran";
  });
  await expect(pending).rejects.toThrow("was closed");
  expect(written).toEqual([]);
});

test("a session that releases its own phase can take it again", async () => {
  const f = await crew();
  const deps = { ...f.deps, env: { CLAUDE_CODE_SESSION_ID: "99999999-person" } };
  const own = join(f.root, "own");
  mkdirSync(own);
  for (let turn = 0; turn < 2; turn++) {
    expect(await startIndependent(own, deps, "alpha", "5", true)).toMatchObject({ ok: true });
    expect(f.targets()).toEqual(["1", "2", "5"]);
    expect(await releaseIndependent(own, deps, "alpha", ["5"])).toBeTrue();
  }
  expect(f.facts()).toEqual([]);
});

describe("a damaged file", () => {
  test("refuses its worker everywhere and nobody else", async () => {
    const f = await crew();
    expect(await f.close()).toBeTrue();
    writeFileSync(f.facts()[0]!, "{");
    await expect(f.as(SESSION, ["claim", "take", "other", "9"])).rejects.toThrow("cannot be read");
    expect(await f.as("12345678-new", ["push"])).toBe("ran");
  });

  test("does not stop a repeated close", async () => {
    const f = await crew();
    const fact = { schemaVersion: 1, launchKey: "key", target: { kind: "execute", spec: "alpha", id: "1" }, run: "run.md", cwd: f.lane,
      source: CLAUDE_CODE_SOURCE, session: SESSION, at: "2026-12-21T14:10:00-08:00" } as const;
    writeReleased(join(f.root, ".git"), fact);
    const file = f.facts()[0]!;
    writeFileSync(file, "{");
    writeReleased(join(f.root, ".git"), fact);
    expect(readFileSync(file, "utf8")).toBe("{");
  });
});
