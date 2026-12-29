import { storeReleased } from "../claims/claim-store";
import { putClaim } from "./claims-in-hub";
import { afterEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { launchWorker } from "../commands/crew/launch-worker";
import { withCrews } from "../commands/crew/prepare-crews";
import { placesInHub, tabsInHub } from "../commands/crew/phase-places";
import { waitForCrew } from "../commands/crew/wait-crew";
import { takeTurn } from "../crew/coordinator-turn";
import { runForSession } from "../dispatch";
import { claudeIn } from "./crew-fake-deps";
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
// The old worker as Claude shows it once it stopped to ask something and kept its phase.
function stopsWithItsPhase(f: Awaited<ReturnType<typeof inOldFiles>>) {
  const cwd = join(f.root, "elsewhere"), id = OLD.slice(0, 8);
  f.old.close();
  const process = { sessionId: OLD, jobId: id, state: "idle" as "idle" | "live", name: "beta execute 3", cwd };
  const job = { sessionId: OLD, settled: false, asking: true, updatedAt: "2026-10-01T00:00:00Z", name: "beta execute 3", cwd };
  f.processes.push(process);
  f.jobs.set(id, job);
  putClaim(f.crews.hub, f.crews.project, { spec: "beta", phase: "3", sessionId: OLD, workspace: cwd, claimedAt: "2026-10-01T00:00:00.000Z" });
  f.later();
  return { process, handsOff() { storeReleased(f.crews.hub, f.crews.store.read().claims[0]!, Infinity); job.settled = true; } };
}
// The overseer's wait, with something that happens at each of its looks.
const waits = (f: Awaited<ReturnType<typeof inOldFiles>>, timeout: string, meanwhile: (look: number) => void = () => {}) => withCrews(f.root, f.deps, "nothing", (crews) => {
  let looks = 0;
  return waitForCrew(f.root, ["--spec", "beta", "--timeout", timeout], crews, { ...f.deps, clock: { now: f.clock.now, async sleep(ms) { meanwhile(++looks); await f.clock.sleep(ms); } } });
});
const ofBeta = (f: CrewInHub) => f.runs().filter(({ spec }) => spec === "beta");

test("while an older worker runs every crew command names it, the wait waits for it, and then the crew goes on", async () => {
  const f = await inOldFiles();
  const why = "1 worker of the older version still runs here: phase 3 of beta. New workers start when it is finished. Next: crew wait";
  for (const words of ["tick --spec beta", "start --spec beta", "resume --spec beta", "pause --spec beta", "overseer --spec beta", "check 0ldc0de1", "launch execute beta 4", "answer --spec beta 1 yes"])
    expect(await f.type("crew " + words), words).toBe(`crew ${words.split(" ")[0]}: ${why}`);
  expect([f.told, ofBeta(f)]).toEqual([[], []]);

  expect(await waits(f, "30m", (look) => { if (look === 4) { f.old.close(); f.later(); } })).toBe("No older worker is seen at work here any more. Run crew tick");
  expect(ofBeta(f)).toEqual([]);

  expect(await f.type("crew start --spec beta")).toContain("Crew: already yours");
  expect(f.told).toEqual(["Moved to the hub. Restart the other open sessions."]);
  expect(ofBeta(f)).toMatchObject([{ state: "running", overseer: OWN }]);
});

test("an older worker that stopped with its phase holds up the wait and the tick alike, and both say how to go on", async () => {
  const f = await inOldFiles();
  const old = stopsWithItsPhase(f);
  const why = `1 worker of the older version still runs here: phase 3 of beta. New workers start when it is finished. The worker on phase 3 of beta stopped and still has its phase. SendMessage "beta execute 3" with an answer or "Hand off now", or ask the user to close it there: claude attach 0ldc0de1.`;
  expect(await f.type("crew tick --spec beta")).toBe(`crew tick: ${why} Next: crew wait`);
  expect(await f.type("crew message 0ldc0de1 yes --spec beta")).toBe(`crew message: ${why} Next: crew wait`);
  // It is no news for somebody who waits because of it.
  expect(await waits(f, "1m")).toEndWith(why);

  // It goes on, and stops again. Only the second is news.
  const looks: number[] = [];
  expect(await waits(f, "30m", (look) => { looks.push(look); old.process.state = look === 2 || look === 3 ? "live" : "idle"; })).toBe(`${why} Then: crew wait`);
  expect(looks).toHaveLength(4);

  expect(await waits(f, "30m", (look) => { if (look === 2) old.handsOff(); })).toBe("No older worker is seen at work here any more. Run crew tick");
  expect(await f.type("crew start --spec beta")).toContain("Crew: already yours");
  expect(ofBeta(f)).toMatchObject([{ state: "running", overseer: OWN }]);
});

test("what a background tick moved is told by the next command that somebody reads, once", async () => {
  const f = await inOldFiles("gone");
  f.old.close();
  f.later();
  await withCrews(f.root, f.deps, "every clone", () => {}, { tell: (line) => f.told.push(line), unread: true });
  await f.type("crew overseer --spec beta");
  expect(f.told).toEqual([]);
  await f.type("crew tick --spec beta");
  expect(f.told).toEqual(["Moved to the hub. Restart the other open sessions.",
    "Paused by the update, because its overseer wasn't open: the crew on beta. crew overseer --spec beta says how to take it over. When the user wants it to go on: crew resume --spec beta."]);
  await f.type("crew tick --spec beta");
  expect(f.told).toHaveLength(2);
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

test("source code leaves the old files of a real project where they are, whatever it was asked to do", async () => {
  const f = await inOldFiles("gone");
  f.old.close();
  f.later();
  const { run } = f.deps.runner, before = f.files();
  f.deps.runner.run = (argv, options) => argv.join(" ") === "git remote -v" ? { code: 0, stdout: "origin\tgit@github.com:acme/app.git (push)\n", stderr: "" } : run(argv, options);
  for (const words of ["crew tick --spec beta", "crew pause --spec beta"]) await f.type(words);
  expect(f.files()).toEqual(before);
});

test("whoever only looks hears of claims and changes that are still in files, and the next change brings them in", async () => {
  const f = crew = await crewInHub(), told: string[] = [];
  process.env.SPEC_HUB = f.hub.root;
  takeTurn(f.crews.hub, "9.9.9", f.now());
  const type = (words: string) => runForSession(words.split(" "), f.root, f.deps, { tell: (line) => told.push(line) });
  await type("crew pause --spec alpha");
  f.crews.hub.db.run("PRAGMA query_only = OFF");
  f.crews.hub.db.run("DELETE FROM moves WHERE move = 'claims-and-unsent'");
  const file = f.tree.write(".git/spec-board/claims/beta#3.json", JSON.stringify({ spec: "beta", phase: "3", sessionId: OLD, workspace: f.lane, claimedAt: "2026-12-23T01:00:00.000Z" }));
  for (const words of ["crew overseer --spec alpha", "claim list"]) await type(words);
  const left = "An older version left claims or unsent board changes in files here. The next command that changes something brings them in, once the remote answers.";
  expect([told.splice(0), existsSync(file)]).toEqual([[left, left], true]);

  await type("crew pause --spec alpha");
  expect(told.splice(0)[0]).toBe("Moved to the hub. Restart the other open sessions.");
  expect(existsSync(file)).toBeFalse();
  await type("crew overseer --spec alpha");
  expect(told).toEqual([]);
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

test.each(["a person stood it down", "its worker was told to stop and closed for the update"])("a phase of an older crew is offered again when %s", async (how) => {
  const f = crew = await crewInHub();
  f.change({ state: "finished" });
  const write = (name: string, text: string) => { mkdirSync(join(f.common, "spec-board/crew"), { recursive: true }); writeFileSync(join(f.common, "spec-board/crew", name), text); };
  const stoodDown = how.startsWith("a person");
  write("run-alpha.md", runNote({ spec: "alpha", overseer: OWN, stoodDown: stoodDown ? [`- alpha 1 · tree ${f.lane} · told to stop before it claimed the phase`] : [] }));
  if (!stoodDown) {
    // No old file says whether this one ever began.
    write("reservations.json", JSON.stringify({ schemaVersion: 1, workers: [claudeRow(reservation(f.common, { launchKey: "old", run: "run-alpha.md", spec: "alpha", id: "1", cwd: f.lane, dispatchedAt: new Date(f.now()).toISOString() }), OLD)] }));
    const { listNow } = f.deps.hosts.claude;
    f.deps.hosts.claude = claudeIn(() => f.deps, () => { const list = listNow!(); return { ...list, of: (id) => ({ ...list.of(id), ...(OLD.startsWith(id) && { followedUp: true as const }) }) }; });
    f.later();
  }
  await withCrews(f.root, f.deps, "every clone", () => {}, { folder: f.hub.root, tell() {} });
  expect(await f.tick()).toContain("Launched: background dead0001 · alpha execute 1");
  expect(f.workers().at(-1)).toMatchObject({ target: "1", state: "started" });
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

test("inspecting old crews checks liveness without collecting the end of a worker's branch", async () => {
  const f = await inOldFiles("gone");
  f.old.close();
  f.later();
  const cwd = join(f.root, "elsewhere");
  mkdirSync(cwd, { recursive: true });
  const before = f.files(), { run } = f.deps.runner;
  const measured: string[] = [];
  f.deps.runner.run = (argv, options) => {
    if (options?.cwd === cwd && argv.join(" ") === "git rev-parse HEAD") measured.push(cwd);
    return run(argv, options);
  };
  expect(await f.type("crew overseer --spec beta")).toContain("still in the files");
  expect(await f.type("crew direct --spec beta plan show beta")).toContain("still in the files");
  expect(await f.type("crew direct --spec beta --before-start plan show beta")).toContain("still in the files");
  expect(measured).toEqual([]);
  expect(f.files()).toEqual(before);
});
