import { expect } from "bun:test";
import { mkdirSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { admitBackground } from "../crew/background-admission";
import { releaseWorker } from "../crew/release-worker";
import { runFileStore } from "../crew/deps";
import { readReservations } from "../crew/machine-participants";
import { ownershipCheck } from "../crew/ownership-check";
import { newRunFile, withLaunched } from "../crew/run-state";
import { dispatchLegacy } from "../runtime/legacy-writer";
import type { Agent } from "../sessions/agents";
import { CLAUDE_CODE_SOURCE } from "../sessions/own";
import { fastCrewDeps } from "./crew-fake-deps";
import { agent, env, OWN } from "./crew-tick-fast";
import { unwrap } from "./crew-tick-fixture";
import type { Tree } from "./tree";

export const SESSION = "abcdef12-1234-4567-8912-123456789abc";
export const START = "a".repeat(40);
export const END = "b".repeat(40);

// A crew with a finished Claude worker on alpha 1 and a sibling reservation on alpha 2.
export async function closingCrew(tree: Tree) {
  const root = realpathSync(tree.root);
  const lane = join(root, "inventory");
  mkdirSync(lane);
  const job: Agent = { ...agent("abcdef12", "working", "alpha execute 1"), cwd: lane, sessionId: SESSION };
  const deps = fastCrewDeps(root, { env, agents: () => ({ ok: true, value: [job] }),
    machine: { automatic: true, host: "mac", directory: () => join(root, "machine") },
    gitAnswers: [[["git", "rev-parse", "HEAD"], { stdout: END }], [["git", "rev-list", "--count", "--first-parent", "--no-merges", START + ".." + END], { stdout: "2" }]] });
  const store = unwrap(runFileStore(root, deps.runner));
  const entry = { id: "abcdef12", title: "alpha execute 1", at: "2026-10-01T00:00:00Z" };
  const run = newRunFile({ runner: "anton", started: "then", overseer: OWN, caps: { workers: 4, babysitters: 1 } });
  store.write(run);
  const reserve = async (id: string) => unwrap(await admitBackground(store, deps, run, { kind: "execute", spec: "alpha", id }));
  const first = await reserve("1");
  expect(await first.bind(lane, { branch: "feat/alpha", head: START, hold: false })).toMatchObject({ ok: true });
  expect(await first.receipt(entry.id)).toBeTrue();
  await reserve("2");
  const text = withLaunched(run, [entry]);
  store.write(text);
  job.state = "done";
  const state = join(root, ".git/spec-board/crew");
  const reservations = join(state, "reservations.json");
  const facts = () => [...new Bun.Glob("**/launch-released-*").scanSync({ cwd: state })].map(file => join(state, file));
  const worker = readReservations(join(root, ".git"))!.find(row => "backgroundId" in row && row.backgroundId === entry.id)!;
  const ended = { worker, at: "2026-10-01T00:00:00Z", codex: [], endHead: END, doneTasks: ["1.1"], control: () => true };
  const close = () => releaseWorker(store, deps, text, ended);
  const targets = () => readReservations(join(root, ".git"))!.map(row => "reservation" in row && row.reservation.target.id);
  const as = (id: string, args: string[], act = async () => "ran") => dispatchLegacy(lane, args, deps.runner, act,
    { refusal: ownershipCheck(lane, args, { source: CLAUDE_CODE_SOURCE, id }, deps) });
  return { root, store, entry, job, lane, deps, close, facts, targets, as, reservations };
}
