import { afterEach, expect, test } from "bun:test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { lookIn } from "../crew/last-look";
import { notesOf, remember } from "../crew/run-notes";
import type { Worker } from "../crew/rules/crews";
import { upkeepOn } from "../sync/keep-current";
import { crewInHub, type CrewInHub } from "./crew-in-hub";
import { OWN } from "./crew-tick-fast";
import { fakeOrigin, originPorts } from "./fake-origin";
import { valueOf } from "./hub-fixture";

const BRANCH = "cloud/alpha-1-1a2b3c4d", MINUTE = 60_000;
let crew: CrewInHub | undefined;
afterEach(() => { crew?.cleanup(); crew = undefined; });

async function waiting(row: Partial<Worker>, tip?: string) {
  const f = crew = await crewInHub(), { hub, project } = f.crews, run = f.runs()[0]!.id;
  const worker: Worker = { id: "1a2b3c4d-0", project, run, host: "claude", kind: "execute", spec: "alpha", target: "1", title: "alpha execute 1", madeAt: 1, state: "started", session: "cloud-1a2b3c4d", sentAt: f.now(),
    cwd: f.lane, branch: "feat/alpha-pr-a", cloud: { branch: BRANCH, base: "c0" }, ...row };
  mkdirSync(join(f.common, "spec-board"), { recursive: true });
  await f.tick("--no-launch");
  f.add({ workers: [{ ...worker, sentAt: f.now() }] });
  // As a tick leaves it that carried this commit. The board is not on this origin.
  const withoutBoard = () => {
    const { seen } = valueOf(notesOf(hub, run));
    valueOf(remember(hub, OWN, run, { seen: JSON.stringify({ ...JSON.parse(seen!), board: {}, tips: tip === undefined ? {} : { [worker.id]: tip } }) }));
  };
  withoutBoard();
  const { run: git } = f.deps.runner;
  f.deps.runner.run = (argv, options) => argv[1] === "cat-file" ? { code: 0, stdout: "", stderr: "" }
    : argv[1] === "log" ? { code: 0, stdout: "\x1ec1\x1fStart\x1f\x1fSpec-Session: cse_01", stderr: "" } : git(argv, options);
  let skipped = 0;
  const origin = fakeOrigin(), began = f.now(), later: { at: number; tip: string }[] = [];
  origin.watched.add(BRANCH);
  origin.cloud.set(BRANCH, tip ?? "c0");
  const ports = originPorts(origin, () => began + 1 + skipped + f.clock.now());
  f.waiting.upkeep = () => ({ ok: true, value: { ...upkeepOn(hub, project, { ...ports, async remote(known) {
    for (const push of later) if (push.at <= f.clock.now()) origin.cloud.set(BRANCH, push.tip);
    return ports.remote(known);
  } }), close() {} } });
  // The launch looked at origin before.
  const upkeep = f.waiting.upkeep("", f.deps.runner, f.deps.asyncRunner);
  await valueOf(upkeep).refresh({ every: 0 });
  return { ...f, later: (minutes = 10) => { skipped += minutes * MINUTE; f.later(minutes); }, origin, withoutBoard, pushes: (at: number, pushed: string) => void later.push({ at, tip: pushed }) };
}

test("a push to its branch ends the wait within a round, and the commit that was brought home doesn't", async () => {
  const f = await waiting({}, "c1");
  expect(await f.wait("--timeout", "5m")).toBe("heartbeat");
  const began = f.clock.now();
  f.pushes(began + MINUTE, "c2");
  expect(await f.wait()).toBe("alpha execute 1 pushed in the cloud");
  expect(f.clock.now() - began).toBeLessThan(MINUTE + 25_000);
});

test("a first push that no tick carried yet ends the wait, also when it is the last one", async () => {
  const f = await waiting({ state: "uncertain" });
  f.origin.cloud.set(BRANCH, "done already");
  expect(await f.wait()).toBe("alpha execute 1 pushed in the cloud");
});

test("a start without an answer leaves the crew in peace until its 15 minutes are over", async () => {
  const f = await waiting({ state: "uncertain" }), began = f.clock.now();
  expect(await f.wait("--timeout", "14m")).toBe("heartbeat");
  expect(await f.wait()).toBe("alpha execute 1 gave no answer in the cloud");
  expect(f.clock.now() - began).toBeLessThan(16 * MINUTE);
});

test("a tick says that a start never came, also when it starts the phase again at once", async () => {
  const f = await waiting({ state: "uncertain" });
  await f.wait("--timeout", "16m");
  f.later(16);
  const said = await f.tick();
  expect(said).toContain("alpha execute 1 came to nothing: nothing came from the cloud within 15 minutes");
  expect(f.workers().map(({ state, session }) => [state, session])).toEqual([["withdrawn", "cloud-1a2b3c4d"], ["started", "dead0001"]]);
});

test("a lost Codex launch wakes at twenty minutes and stays held without a receipt", async () => {
  const f = await waiting({ host: "codex", state: "uncertain" });
  f.later(19);
  expect(await f.wait("--timeout", "2m")).toContain("quiet");
  expect(f.clock.now()).toBeGreaterThanOrEqual(MINUTE);
  f.later(2);
  const notice = await f.tick("--no-launch");
  expect(notice).toContain("may need you");
  expect(notice).not.toContain("codex://");
  expect(f.workers()[0]?.state).toBe("uncertain");
  f.withoutBoard();
  expect(await f.wait("--timeout", "2m")).toBe("heartbeat");
});

test("a look of an older version knows no commits", () => {
  expect(lookIn(JSON.stringify({ at: 1 }))?.tips.size).toBe(0);
});
