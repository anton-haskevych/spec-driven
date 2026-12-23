import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, readFileSync, realpathSync, rmdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runFileStore } from "../crew/deps";
import { releaseIndependent, startIndependent } from "../crew/independent";
import { writeReleased } from "../crew/launch-released";
import { newRunFile } from "../crew/run-state";
import { betweenWrites } from "../workspaces/admission";
import { CLAUDE_CODE_SOURCE } from "../sessions/own";
import { closingCrew, END, SESSION, START } from "./closing-crew";
import { launchCrewSession } from "../commands/crew/launch-session";
import { currentReadings } from "../crew/held-work";
import { settleLaunch } from "../crew/settle-launch";
import { readingOf } from "../crew/worker-facts";
import { readReservations } from "../crew/machine-participants";
import { fastCrewDeps } from "./crew-fake-deps";
import { env, OWN } from "./crew-tick-fast";
import { unwrap } from "./crew-tick-fixture";
import { createTree, type Tree } from "./tree";

let tree: Tree;
afterEach(() => tree.cleanup());

async function crew() {
  tree = createTree("launch-released-");
  return closingCrew(tree);
}

test("a worker whose launch was closed cannot claim its phase again, and a new session can", async () => {
  const f = await crew();
  expect(await f.as(SESSION, ["claim", "take", "alpha", "1"])).toBe("ran");
  expect(await f.close()).toMatchObject({ ok: true });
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
  expect(await f.close()).toMatchObject({ ok: false });
  rmdirSync(f.reservations + ".lock");
  expect(f.facts()).toEqual([]);
  expect(readFileSync(f.reservations, "utf8")).toBe(before);
  expect(await f.as(SESSION, ["phase", "tick", "alpha", "1", "1.1"])).toBe("ran");
});

test("a stop between the fact and the removal refuses the worker, and the next close finishes", async () => {
  const f = await crew();
  const before = readFileSync(f.reservations, "utf8");
  expect(await f.close()).toMatchObject({ ok: true });
  writeFileSync(f.reservations, before);
  const [file] = f.facts();
  const fact = readFileSync(file!, "utf8");
  await expect(f.as(SESSION, ["push"])).rejects.toThrow("Refused");
  expect(await f.close()).toMatchObject({ ok: true });
  expect(f.targets()).toEqual(["2"]);
  expect(f.facts()).toEqual([file!]);
  expect(readFileSync(file!, "utf8")).toBe(fact);
});

test("a write that waited while its launch was closed is refused when it resumes", async () => {
  const f = await crew();
  const written: string[] = [];
  const pending = f.as(SESSION, ["merge-back", "alpha"], async () => {
    await betweenWrites(async () => { expect(await f.close()).toMatchObject({ ok: true }); });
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
    expect(await f.close()).toMatchObject({ ok: true });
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

test("a refused close names its reason and keeps the run and the reservation", async () => {
  const f = await closingCrew(tree = createTree("refused-close-"));
  const text = f.store.read()!;
  writeFileSync(join(f.root, ".git/spec-board/workspace.lock"), crypto.randomUUID());
  const worker = readReservations(join(f.root, ".git"))!.find(row => "backgroundId" in row && row.backgroundId)!;
  const settled = await settleLaunch({ store: f.store, deps: f.deps, root: f.root, codex: [], workers: () => ({ ok: true, value: [] }), at: "now", control: () => true,
    world: { states: new Map(), layouts: new Map() } }, { entry: f.entry, worker, reading: readingOf(currentReadings(f.deps, join(f.root, ".git")), f.entry.id), liveness: { kind: "ended", proof: "job-settled" } });
  expect(settled).toMatchObject({ kind: "waiting", reason: expect.stringMatching(/workspace lease held · no record of who left it/) });
  expect(f.store.read()).toBe(text);
  expect(f.targets()).toEqual(["1", "2"]);
});

test("a launch whose binding is refused starts no worker and says why, even when its slot cannot be freed", async () => {
  tree = createTree("refused-bind-");
  const root = realpathSync(tree.root);
  const lane = join(root, "lane");
  mkdirSync(lane);
  const deps = fastCrewDeps(root, { env, machine: { automatic: true, host: "mac", directory: () => join(root, "machine") },
    claude: [[["claude", "--version"], { stdout: "2.0" }], [["claude", "--bg"], { stdout: "backgrounded · abcdef12 · alpha execute 1" }]] });
  const store = unwrap(runFileStore(root, deps.runner));
  store.write(newRunFile({ runner: "anton", started: "then", overseer: OWN, caps: { workers: 1, babysitters: 1 } }));
  const place = async () => {
    writeFileSync(join(root, ".git/spec-board/workspace.lock"), crypto.randomUUID());
    return { ok: true as const, value: { kind: "found" as const, branch: "feat/alpha", path: lane } };
  };
  const launched = await launchCrewSession({ subCommand: "babysit", spec: "alpha", target: "A", hold: false, notes: [] }, store, deps, place);
  expect(launched.launched).toBeUndefined();
  expect(launched.text).toMatch(/not dispatched · .*no record of who left it.* · its slot is still reserved: /s);
  expect(deps.runner.calls.some(argv => argv.includes("--bg"))).toBeFalse();
});
