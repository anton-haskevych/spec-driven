import { expect, test } from "bun:test";
import { readFileSync, realpathSync } from "node:fs";
import { crewTick } from "../commands/crew/tick";
import { selectionWorld } from "../commands/crew/tick-ports";
import { crewWait } from "../commands/crew/wait";
import { controllerToken } from "../crew/run-state";
import { openHub } from "../hub/open";
import { HOLD_LABEL, toPrRows } from "../pr/checks/rollup";
import { storeWrite } from "../record/confirm-write";
import { boardInputs, NOW, specFixture } from "./board-factories";
import { fastCrewDeps } from "./crew-fake-deps";
import { crewTree, env, tickPorts } from "./crew-tick-fast";
import { phaseState } from "./factories";
import { fakeClock } from "./fake-clock";
import { viewOf } from "./fake-record";
import { valueOf } from "./hub-fixture";
import { planSourceOf } from "../plan/read-plans";
import { questionDocPath } from "../plan/kinds";
import { joinedDocs, phaseDoc, questionDoc } from "./record-factories";
import { stubRunner } from "./stub-runner";
import { sharedOrigin, waitDeps } from "./wait-deps";

const HOUR = 3_600_000;
const question = questionDoc({ about: "alpha#1" });
const docs = (answered: boolean) => ({ ...joinedDocs("alpha", [phaseDoc()]),
  [questionDocPath("alpha", "q1")]: answered ? { ...question, answer: { by: "me", at: "now", text: "go" } } : question });
const pr = { number: 41, headRefName: "feat/alpha", headRefOid: "head", labels: [{ name: HOLD_LABEL }] };

// A crew whose last tick saw an open question and a held PR.
async function waitingCrew() {
  const tree = crewTree();
  const shared = sharedOrigin();
  const root = realpathSync(tree.root);
  const path = tree.run({ spec: "alpha" });
  const item = specFixture("alpha", { phases: [phaseState({ code: true, done: true })] });
  const world = selectionWorld(boardInputs([item], { sessions: { ok: true, value: [] }, plans: planSourceOf({ kind: "read", live: true, view: viewOf(docs(false)) }),
    prs: { ok: true, value: toPrRows([pr], [], []) } }), NOW);
  await crewTick(root, ["--spec", "alpha"], fastCrewDeps(root, { env }), tickPorts(world, []).fake);
  shared.write(docs(false));
  const github = (state: "OPEN" | "MERGED") => shared.origin.pulls.set(41, { ...toPrRows([], [{ ...pr, state }], [])[0]!, repository: "o/r" });
  github("OPEN");
  const clock = fakeClock();
  const wait = (timeout = "30m") => crewWait(root, ["--controller", controllerToken(readFileSync(path, "utf8")), "--timeout", timeout],
    waitDeps(root, { runner: stubRunner([[["git", "rev-parse"], { stdout: root + "/.git" }]]), clock, upkeep: shared.upkeep(clock) }));
  return { shared, clock, wait, github, [Symbol.dispose]() { shared[Symbol.dispose](); tree.cleanup(); } };
}

test("an answer given on this machine right after a tick wakes the crew within seconds", async () => {
  using crew = await waitingCrew();
  expect(await crew.wait("1m")).toBe("heartbeat");
  const { origin, home } = crew.shared;
  const clone = origin.clone();
  const hub = valueOf(openHub(home.root));
  const began = crew.clock.now();
  const tip = crew.shared.write(docs(true), "answer alpha q1");
  clone.knows(tip);
  storeWrite(hub, "p", clone.history, tip, Date.now());
  hub.close();
  const before = crew.shared.calls.remote;
  expect(await crew.wait()).toContain("alpha q1");
  expect(crew.clock.now() - began).toBeLessThanOrEqual(5_000);
  expect(crew.shared.calls.remote).toBeLessThanOrEqual(before + 1);
});

test("hours without the remote wake nobody, and what happened meanwhile wakes the crew once it is back", async () => {
  using crew = await waitingCrew();
  crew.shared.origin.offline = true;
  while (crew.clock.now() < 2 * HOUR) expect(await crew.wait()).toMatch(/^heartbeat · the remote could not be read since \d\d:\d\d \(origin unreachable\)$/);
  // Every waiting session together, not each of them.
  expect(crew.shared.calls.remote).toBeLessThanOrEqual(2 * 60 + 5);
  crew.shared.origin.offline = false;
  crew.github("MERGED");
  const back = crew.clock.now();
  expect(await crew.wait()).toBe("PR #41 review changed");
  expect(crew.clock.now() - back).toBeLessThanOrEqual(95_000);
});

test("a PR nobody read since the tick counts as unread, however fresh the rest is", async () => {
  using crew = await waitingCrew();
  const hub = valueOf(openHub(crew.shared.home.root));
  // Left from before the tick, when the PR had no label yet.
  hub.close();
  crew.shared.home.raw((db) => db.run("INSERT INTO pulls (project, number, branch, head, state, draft, review_ids, held, seen_at) VALUES ('p', 41, 'feat/alpha', 'old', 'OPEN', 0, '', 0, 1)"));
  crew.shared.home.raw((db) => db.run("INSERT INTO synced (project, prs_at) VALUES ('p', ?)", [Date.now() * 2]));
  expect(await crew.wait("1m")).toBe("heartbeat");
});
