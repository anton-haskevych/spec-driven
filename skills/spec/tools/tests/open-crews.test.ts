import { afterEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { launchWorker } from "../commands/crew/launch-worker";
import { withCrews } from "../commands/crew/open-crews";
import { placesInHub, tabsInHub } from "../commands/crew/phase-places";
import { waitForCrew } from "../commands/crew/wait-crew";
import { takeTurn } from "../crew/coordinator-turn";
import { runForSession } from "../dispatch";
import { OWN } from "./crew-tick-fast";
import type { ProjectCrews } from "../crew/project-crews";
import { crewInHub, type CrewInHub } from "./crew-in-hub";
import { claudeRow, reservation, runNote } from "./move/old-crew-files";

let crew: CrewInHub | undefined;
const { SPEC_HUB } = process.env;
afterEach(() => { crew?.cleanup(); crew = undefined; if (SPEC_HUB === undefined) delete process.env.SPEC_HUB; else process.env.SPEC_HUB = SPEC_HUB; });

const OLD = "0ldc0de1-1234-4567-8912-123456789abc";

// A clone whose crew on beta is still in old files, with one worker, and every command as a session types it.
async function inOldFiles(overseer = OWN) {
  const f = crew = await crewInHub();
  process.env.SPEC_HUB = f.hub.root;
  // The turn is taken, so no process is started for it.
  takeTurn(f.crews.hub, "9.9.9", f.now());
  const cwd = join(f.root, "elsewhere"), write = (path: string, text: string) => { mkdirSync(dirname(join(f.common, path)), { recursive: true }); writeFileSync(join(f.common, path), text); };
  write("spec-board/crew/reservations.json", JSON.stringify({ schemaVersion: 1, workers: [claudeRow(reservation(f.common, { launchKey: "old", run: "run-beta.md", spec: "beta", id: "3", cwd, dispatchedAt: new Date(f.now()).toISOString() }), OLD)] }));
  write("spec-board/crew/run-beta.md", runNote({ spec: "beta", overseer }));
  write("spec-board/crew-machine.json", "{}");
  const told: string[] = [];
  const type = (words: string) => runForSession(words ? words.split(" ") : [], f.root, f.deps, { tell: (line) => told.push(line) });
  const old = f.session(OLD, cwd, "beta execute 3");
  return { ...f, told, type, old, files: () => readdirSync(join(f.common, "spec-board"), { recursive: true }).map(String).filter((name) => !name.startsWith("lock-owner")).sort() };
}
const ofBeta = (f: CrewInHub) => f.runs().filter(({ spec }) => spec === "beta");

test("while an older worker runs every crew command names it, the wait waits for it, and then the crew goes on", async () => {
  const f = await inOldFiles();
  const waits = "1 worker of the older version still runs here: phase 3 of beta. New workers start when it is finished. Next: crew wait";
  for (const words of ["tick --spec beta", "start --spec beta", "resume --spec beta", "pause --spec beta", "overseer --spec beta", "check 0ldc0de1", "launch execute beta 4", "answer --spec beta 1 yes"])
    expect(await f.type("crew " + words), words).toBe(`crew ${words.split(" ")[0]}: ${waits}`);
  expect([f.told, ofBeta(f)]).toEqual([[], []]);

  let ended = false;
  const wait = withCrews(f.root, f.deps, "nothing", (crews) => waitForCrew(f.root, ["--spec", "beta"], crews, { ...f.deps, clock: { now: f.clock.now, async sleep(ms) {
    if (f.clock.now() > 60_000 && !ended) { ended = true; f.old.close(); f.later(); }
    await f.clock.sleep(ms);
  } } }));
  expect(await wait).toBe("The older workers here have ended. Run crew tick");
  expect([ended, ofBeta(f)]).toEqual([true, []]);

  expect(await f.type("crew start --spec beta")).toContain("Crew: already yours");
  expect(f.told).toEqual(["Moved to the hub. Restart the other open sessions."]);
  expect(ofBeta(f)).toMatchObject([{ state: "running", overseer: OWN }]);
});

test("whoever only looks leaves the old files alone and hears how the crew gets moved", async () => {
  const f = await inOldFiles("gone");
  f.old.close();
  f.later();
  const before = f.files();
  const still = "The crews of this repository are still in the files of an older version. The next command that changes something moves them. Next: crew tick --no-launch --spec beta. Then run this again, whatever the tick says";
  expect(await f.type("crew overseer --spec beta")).toBe("crew overseer: " + still);
  expect(await f.type("crew check 0ldc0de1")).toStartWith("crew check: The crews of this repository are still");
  for (const words of ["", "--help", "crew", "crew tick --help", "claim list", "claim --help", "nonsense", "context status beta"]) await f.type(words);
  expect(f.files()).toEqual(before);
  expect(f.told).toEqual([]);

  expect(await f.type("crew tick --no-launch --spec beta")).toBe("crew tick: another session took this crew over");
  expect(await f.type("crew overseer --spec beta")).toContain("Crew on beta · paused");
});

test("a move that died while it put files away is finished by the next command that changes something", async () => {
  const f = await inOldFiles();
  f.old.close();
  f.later();
  await f.type("crew pause --spec beta");
  const left = join(f.common, "spec-board/crew-machine.json");
  writeFileSync(left, "written again");
  await f.type("crew overseer --spec beta");
  expect(existsSync(left)).toBeTrue();
  await f.type("crew pause --spec beta");
  expect(existsSync(left)).toBeFalse();
  expect(readFileSync(join(f.common, "spec-board/moved-to-hub/crew-machine.json"), "utf8")).toBe("{}");
});

test("nobody new starts while a worker of the older version runs, and its end moves the crews for good", async () => {
  const f = crew = await crewInHub();
  const file = join(f.common, "spec-board/crew/reservations.json");
  mkdirSync(join(file, ".."), { recursive: true });
  const cwd = join(f.root, "elsewhere");
  writeFileSync(file, JSON.stringify({ schemaVersion: 1, workers: [claudeRow(reservation(f.common, { launchKey: "old", run: "run-beta.md", spec: "beta", id: "3", cwd, dispatchedAt: new Date(f.now()).toISOString() }), OLD)] }));
  const old = f.session(OLD, cwd, "beta execute 3");
  const told: string[] = [];
  const during = <T>(work: (crews: ProjectCrews) => T | Promise<T>) => withCrews(f.root, f.deps, "every clone", work, { folder: f.hub.root, tell: (line) => told.push(line) });
  const person = { ...f.deps, env: { CLAUDE_CODE_SESSION_ID: "mine" } };
  const waits = "1 worker of the older version still runs here: phase 3 of beta. New workers start when it is finished.";

  await during(async (crews) => {
    expect(await launchWorker(f.root, ["execute", "alpha", "1"], crews, f.deps)).toBe(`crew launch: ${waits}`);
    expect(await placesInHub(crews, f.root, person).enter({ spec: "alpha", phase: "1", session: "mine", cwd: f.lane })).toEqual({ ok: false, reason: waits });
    expect(await tabsInHub(crews, f.root, person).open("alpha", "1")).toEqual({ ok: false, reason: waits });
  });
  expect([f.workers(), told, existsSync(file)]).toEqual([[], [], true]);

  old.close();
  f.later();
  expect(await during((crews) => launchWorker(f.root, ["execute", "alpha", "1"], crews, f.deps))).toContain("Launched: background");
  expect(told).toEqual(["Moved to the hub. Restart the other open sessions."]);
  expect(f.workers()).toMatchObject([{ id: "old", state: "ended" }, { target: "1", state: "started" }]);
  expect(existsSync(file)).toBeFalse();

  expect(await during((crews) => crews.heldUp)).toBeUndefined();
  expect(told).toHaveLength(1);
});
