import { afterEach, expect, test } from "bun:test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
// Loads the command table first, which the crew commands run other commands through.
import "../dispatch";
import { checkWorker } from "../commands/crew/check-worker";
import { answerForCrew, askForCrew } from "../commands/crew/crew-questions";
import { directWork } from "../commands/crew/direct-crew";
import { previewCrew, recommendCrew } from "../commands/crew/preview-crew";
import { crewsCommand } from "../commands/crew/crew-commands";
import { continueShipping, releaseFinished } from "../commands/crew/ship-crew";
import { showCrew } from "../commands/crew/show-crew";
import { startOrTakeOver } from "../commands/crew/start-crew";
import { selectionWorld } from "../commands/crew/tick-ports";
import { takeTurn } from "../crew/coordinator-turn";
import { planSourceOf } from "../plan/read-plans";
import { RECORD_LAYOUT } from "../record/layout";
import { joinedPhaseMarks, joinedSpecState } from "../plan/state-source";
import { boardInputs, NOW, specFixture } from "./board-factories";
import { crewInHub, type CrewInHub } from "./crew-in-hub";
import { OWN } from "./crew-tick-fast";
import { heldClaim, liveSession, phaseState } from "./factories";
import { joinedDocs, phaseDoc, specDoc, task } from "./record-factories";
import { viewOf } from "./fake-record";
import { FIX } from "./lane-world";

let crew: CrewInHub | undefined;
afterEach(() => { crew?.cleanup(); crew = undefined; });

const OTHER = "4efef1e3-0f75-4623-beeb-95b1e6509824";
const ALPHA = ["--spec", "alpha"];

async function started(options?: Parameters<typeof crewInHub>[0]) {
  const f = crew = await crewInHub(options);
  await f.tick();
  const as = (session: string) => ({ ...f.deps, env: { CLAUDE_CODE_SESSION_ID: session } });
  return { ...f, as,
    show: (deps = f.deps, args = ALPHA) => showCrew(f.root, args, f.crews, deps),
    check: (id: string) => checkWorker(f.root, [id], f.crews, f.deps, () => selectionWorld(f.board(), NOW)),
    direct: (args: string[], deps = f.deps) => directWork(f.root, args, f.crews, deps, async (command) => "ran " + command.join(" ")),
    preview: (spec = "alpha") => previewCrew(f.root, spec, f.crews, f.deps, { board: f.board() }),
  };
}

test("an overseer sees its crew, and whoever may take it over also sees what it was doing", async () => {
  const f = await started();
  expect(askForCrew([...ALPHA, "Which studio first?", "--about", "alpha", "--phase", "2"], f.crews, f.deps)).toContain("Question 1 saved");
  const own = await f.show();
  expect(own).toContain("alpha execute 1 · dead0001 · started");
  expect(own).toContain("Question 1 · alpha 2 · Which studio first? · open");
  expect(own).toEndWith("Overseer: this session");
  const sessions = [liveSession({ sessionId: OTHER, cwd: f.root, status: "busy" })];
  f.deps.liveSessions = () => ({ ok: true, value: sessions });
  const gone = await f.show(f.as(OTHER));
  expect(gone).toContain("Saved work and history are context only");
  expect(gone).toContain('"name":"alpha"');
  expect(gone).toEndWith(`Overseer: ${OWN} (closed). Next: crew start --spec alpha`);
  sessions.push(liveSession({ sessionId: OWN, cwd: f.root, status: "idle" }));
  expect(await f.show(f.as(OTHER))).toEndWith(`Overseer: idle overseer ${OWN}. Next: crew start --spec alpha --replace ${OWN}, only when the user asks for it`);
  expect(await f.show(f.deps, ["--spec", "beta"])).toBe("Overseer: none. The crew on beta was never started. Next: crew start --spec beta");
});

test("routine scheduling is told to the overseer of a running crew only, and the answer stays the last line", async () => {
  const f = await started();
  // The turn is taken, so no process is started for it.
  takeTurn(f.crews.hub, "9.9.9", f.deps.now().getTime());
  const busy = (session: string) => { f.deps.env = { CLAUDE_CODE_SESSION_ID: session }; f.deps.liveSessions = () => ({ ok: true, value: [OWN, session].map((sessionId) => liveSession({ sessionId, cwd: f.root, status: "busy" })) }); };
  const crew = (name: string) => crewsCommand(f.root, [name, ...ALPHA], f.crews, async () => "", f.deps);
  busy(OWN);
  await crew("pause");
  expect(await crew("start")).toEndWith("paused. When the user wants it to go on: crew resume --spec alpha");
  expect(await crew("start")).not.toContain("Routine scheduling");
  expect(await crew("resume")).toMatch(/^Routine scheduling is on.*\nCrew: alpha is running$/);
  busy(OTHER);
  expect(await crew("tick")).toBe("crew tick: another session took this crew over");
});

test("after everything was closed at once one look shows who ended where, and each can be woken where it stopped", async () => {
  const f = await started();
  const sitter = join(f.root, "sitter");
  mkdirSync(join(sitter, ".git"), { recursive: true });
  f.deps.place = async () => ({ ok: true, value: { kind: "found", branch: "feat/alpha", path: sitter } });
  expect(await f.launch("babysit", "alpha", "A")).toContain("Launched");
  // The computer went down: no tick saw it, and the next overseer is another session.
  f.processes.length = 0;
  f.later();
  f.processes.push({ sessionId: OTHER, state: "live" });
  f.deps.env = { CLAUDE_CODE_SESSION_ID: OTHER };
  f.deps.liveSessions = () => ({ ok: true, value: [liveSession({ sessionId: OTHER, cwd: f.root, status: "busy" })] });
  const look = await f.show();
  expect(look).toContain(`alpha execute 1 · dead0001 · not running (no job or process left) · ${f.lane}`);
  expect(look).toContain(`alpha babysit A · dead0002 · not running (no job or process left) · ${sitter}`);
  expect(look).toContain("crew message <id> --resume");
  // Looking changes nothing.
  expect(f.workers().map(({ state }) => state)).toEqual(["started", "started"]);
  expect(await startOrTakeOver(f.root, ALPHA, f.crews, f.deps, async () => ({ ok: true, lines: [] }))).toContain("taken over from " + OWN);
  f.jobs.get("dead0001")!.settled = true;
  expect(await f.message("dead0001", "--resume")).toBe("dead0001 has the message and works again");
  expect(await f.show()).toContain("alpha execute 1 · dead0001 · started");
  expect(f.workers()[0]).toMatchObject({ state: "started", slot: 1, cwd: f.lane, target: "1" });
});

test("a check says what the next tick would say about a worker, and changes nothing", async () => {
  const f = await started();
  expect(await f.check("6c003866")).toBe("crew check: 6c003866 is no worker of a crew in this project");
  expect(await f.check("dead0001")).toContain("alpha execute 1 · dead0001 still running. Checked again on the next tick");
  Object.assign(f.git, { head: FIX, own: 1 });
  f.state.tasks["1"] = 1;
  f.die();
  f.later();
  const said = await f.check("dead0001");
  expect(said).toContain("Ready again: alpha execute 1 · worker not running (no job or process left) · 1 of 2 tasks done");
  expect(said).toEndWith("The next tick closes it");
  expect(f.workers()).toMatchObject([{ state: "started" }]);
  await f.tick("--no-launch");
  expect(await f.check("dead0001")).toBe(said.replace(" The next tick closes it", ""));
});

test("only its overseer changes work of a crew, and before the start only the plan can be corrected", async () => {
  const f = await started();
  const answer = ["question", "answer", "alpha", "q1", "yes"];
  expect(await f.direct([...ALPHA, ...answer])).toBe("ran question answer alpha q1 yes --as-overseer");
  expect(await f.direct([...ALPHA, ...answer, "--their-words"])).toBe("ran question answer alpha q1 yes");
  expect(await f.direct([...ALPHA, "phase", "unpark", "alpha", "1", "yes"])).toBe("ran phase unpark alpha 1 yes --as-overseer");
  // What an overseer from before the hub still says.
  expect(await f.direct([...ALPHA, "a".repeat(16), ...answer])).toBe("ran question answer alpha q1 yes --as-overseer");
  expect(await f.direct([...ALPHA, ...answer], f.as(OTHER))).toBe("crew direct: another session took this crew over");
  expect(await f.direct([...ALPHA, "ship", "beta", "auto"])).toStartWith("usage");
  expect(await f.direct([...ALPHA, "claim", "take", "alpha", "1"])).toStartWith("usage");
  expect(await f.direct(["--spec", "beta", "plan", "show", "beta"], f.as(OTHER))).toBe("ran plan show beta");
  expect(await f.direct(["--spec", "beta", "ship", "beta", "auto"])).toContain("before the crew starts only plan show and plan revise run");
});

test("a chat that works in another folder hears where to go: its own when that is of the same clone, else where the crew is", async () => {
  const f = await started(), chatIn = (cwd: string) => { f.deps.env = { CLAUDE_CODE_SESSION_ID: OWN }; f.deps.liveSessions = () => ({ ok: true, value: [liveSession({ sessionId: OWN, cwd, status: "busy" })] }); };
  const said = () => crewsCommand(f.root, ["pause", ...ALPHA], f.crews, async () => "", f.deps);
  chatIn(f.lane);
  expect(await said()).toBe(`crew: this chat works in ${f.lane}, and this command was run in ${f.root}. Run it in ${f.lane}`);
  const { run } = f.deps.runner;
  f.deps.runner.run = (argv, options) => options?.cwd === "/another/project" ? { code: 0, stdout: "/another/project/.git\n", stderr: "" } : run(argv, options);
  chatIn("/another/project");
  expect(await said()).toBe(`crew: this chat works in /another/project, and this command was run in ${f.root}. Start this session in ${f.root}`);
  expect(f.runs()[0]?.state).toBe("running");
});

test("the board's crew leaves a spec alone that has a crew of its own", async () => {
  const f = await started({});
  const [board] = f.runs();
  f.add({ runs: [{ ...board!, id: "own", spec: "beta", overseer: OTHER }] });
  expect(await f.direct(["ship", "alpha", "auto"])).toBe("ran ship alpha auto");
  expect(await f.direct(["ship", "beta", "auto"])).toBe("crew direct: beta has a crew of its own");
});

test("a question holds its phase until it is answered", async () => {
  const f = crew = await crewInHub();
  expect(askForCrew([...ALPHA, "Go?", "--about", "alpha", "--phase", "1"], f.crews, f.deps)).toContain('crew answer --spec alpha 1 "<their words>"');
  await f.tick();
  expect(f.workers().map(({ target }) => target)).toEqual(["2"]);
  expect(answerForCrew([...ALPHA, "2", "yes"], f.crews, f.deps)).toBe("crew answer: question 2 is not open");
  expect(answerForCrew([...ALPHA, "1", "yes"], f.crews, f.deps)).toBe("Question 1 is answered");
});

test("preview, overseer and worker status need no placement service", async () => {
  const f = await started();
  Object.defineProperty(f.deps, "place", { get() { throw Error("placement requested"); } });
  expect(await f.preview()).toContain("assigned 1 until close-out");
  expect(await f.show()).toContain("dead0001 · started");
  expect(await f.check("dead0001")).toContain("Checked again on the next tick");
});

test("a preview names what would start, who holds the rest, and starts nobody", async () => {
  const f = await started({ spec: "alpha", workers: 2 });
  const preview = await f.preview();
  expect(preview).toContain("assigned 1 until close-out");
  expect(f.sent()).toBe(1);
  f.die();
  f.later();
  await f.tick("--no-launch");
  expect(await f.preview()).toStartWith("Crew picks 1");
  f.change({ state: "paused" });
  expect(await f.preview()).toBe("Crew picks none · the crew is paused");
});

test("a preview follows the saved order through needs, lanes and closed phases", async () => {
  const f = crew = await crewInHub({ spec: "alpha", workers: 2 });
  const fixture = specFixture("alpha");
  const specBranch = { cutFrom: "main", shipAlone: [] };
  const needs: Record<string, string[]> = { "4b": ["4a"], "4c": ["4a"], "4e": ["4b"] };
  const ids = ["2", "3", "4a", "4c", "4b", "4e", "4f"];
  const phases = ids.map((id) => phaseDoc({ id, pr: id.startsWith("4") ? "C" : "B", needs: needs[id] ?? [], ...(id === "4f" && { retired: { reason: "deferred" } }) }));
  const plan = { spec: specDoc({ name: "alpha", phases: ids, preferredOrder: [["4a"], ["3"], ["4b"], ["4e"], ["4c"]], specBranch }), phases };
  fixture.node.specBranch = specBranch;
  const picks = async (...done: string[]) => {
    for (const { id, tasks } of phases) if (done.includes(id)) tasks[0]!.done = true;
    fixture.state = joinedSpecState(fixture.node.spec, () => undefined, plan);
    fixture.node.phases = joinedPhaseMarks(plan);
    const text = await previewCrew(f.root, "alpha", f.crews, f.deps, { board: boardInputs([fixture], { sessions: { ok: true, value: [] } }) });
    return /^Crew picks (.*?) ·/.exec(text)?.[1];
  };
  expect(await picks("2")).toBe("4a, 3");
  expect(await picks("4a", "3")).toBe("4b");
  expect(await picks("4b")).toBe("4e");
  plan.spec.preferredOrder = [["4c", "4e"]];
  expect(await picks()).toBe("4c");
  expect(await picks("4c", "4e")).toBe("none");
});

test("a preview tells a shared file, somebody else's spec and an unread host apart", async () => {
  const f = crew = await crewInHub();
  const files = { phases: [phaseState()], codeMapPaths: ["src/calendar.ts"] };
  const own = specFixture("alpha", files), other = specFixture("other", files);
  own.node.specBranch = { cutFrom: "main", shipAlone: [] };
  const board = boardInputs([own, other], { claims: [heldClaim("live", { spec: "other" })], sessions: { ok: true, value: [] } });
  const preview = () => previewCrew(f.root, "alpha", f.crews, f.deps, { board });
  expect(await preview()).toContain("other on src/calendar.ts");
  own.node.meta.owner = "different-owner";
  expect(await preview()).toContain("different-owner");
  delete own.node.meta.owner;
  board.sessions = { ok: false, reason: "host offline" };
  expect(await preview()).toBe("Crew conditional · host offline");
});

test("a preview asks origin for nothing, also when finished work waits for the shared branch", async () => {
  const f = crew = await crewInHub();
  const specBranch = { cutFrom: "main", shipAlone: [] };
  const phases = [phaseDoc({ id: "1", pr: "A", tasks: [task({ id: "1.1", done: true, evidence: "a".repeat(40) + " on origin/feat/alpha-pr-a" })] }), phaseDoc({ id: "2", pr: "A", needs: ["1"] })];
  const plans = planSourceOf({ kind: "read", live: true, view: viewOf(joinedDocs("alpha", phases, { layout: RECORD_LAYOUT, specBranch })) });
  const own = specFixture("alpha");
  own.state = plans.state(own.node.spec);
  own.node.phases = joinedPhaseMarks(plans.joined("alpha")!);
  own.node.specBranch = specBranch;
  const { run } = f.deps.runner, asked: string[] = [];
  f.deps.runner.run = (argv, options) => {
    if (argv.some((word) => /^(gh|ls-remote|fetch|push)$/.test(word))) asked.push(argv.join(" "));
    return run(argv, options);
  };
  const text = await previewCrew(f.root, "alpha", f.crews, f.deps, { board: boardInputs([own], { plans, sessions: { ok: true, value: [] } }) });
  expect(text).toContain("assigned 1 until close-out");
  expect(asked).toEqual([]);
});

test("nothing ships for a paused crew or a stranger", async () => {
  const f = await started();
  expect(await continueShipping(f.root, ALPHA, f.crews, f.as(OTHER))).toBe("crew continue: another session took this crew over");
  f.change({ state: "paused" });
  expect(await releaseFinished(f.root, ALPHA, f.crews, f.deps)).toContain("crew release: this crew is paused");
  expect(await releaseFinished(f.root, [...ALPHA, "--attribute", "abcdef1"], f.crews, f.deps)).toStartWith("usage");
});

test("two inspections recommend the same phase that an ordinary tick starts", async () => {
  const f = crew = await crewInHub();
  const board = f.board();
  const inspect = () => recommendCrew(f.root, "alpha", f.crews, f.deps, { board });
  const result = await inspect();
  expect(result).toMatchObject({ ok: true, value: { kind: "picks", here: [{ phase: "1" }] } });
  expect(await inspect()).toEqual(result);
  expect(f.workers()).toHaveLength(0);
  await f.tick();
  expect(f.workers()).toMatchObject([{ spec: "alpha", target: "1" }]);
});
