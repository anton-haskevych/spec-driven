import { afterEach, beforeEach, expect, test } from "bun:test";
import "../dispatch";
import { crewsCommand } from "../commands/crew/crew-commands";
import { rotateCrew } from "../commands/crew/rotate";
import { takeTurn } from "../crew/coordinator-turn";
import { claudeHostOf, unreadableChat } from "./crew-fake-deps";
import { crewInHub, type CrewInHub } from "./crew-in-hub";
import { OWN } from "./crew-tick-fast";
import { liveSession } from "./factories";
import { valueOf } from "./hub-fixture";

const ALPHA = ["--spec", "alpha"], NEXT = "dead0001-1234-4567-8912-123456789abc", OTHER = "4efef1e3-0f75-4623-beeb-95b1e6509824";
const TITLE = "alpha oversee-crew 2";

let crew: CrewInHub;
beforeEach(async () => {
  crew = await crewInHub();
  // The turn is taken, so no command starts a process that ticks.
  takeTurn(crew.crews.hub, "9.9.9", crew.deps.now().getTime());
  crew.deps.chatOf = () => ({ ...unreadableChat, permissions: async () => ({ ok: true, value: "acceptEdits" }), show: async (id) => ({ command: `claude attach ${id.split("-")[0]}` }) });
});
afterEach(() => crew.cleanup());

const rows = () => crew.crews.store.read().rotations;
const bg = () => crew.deps.runner.calls.filter((argv) => argv[1] === "--bg");

// A command as that session types it.
function as(session: string, name = "a talk") {
  const { deps, root, crews } = crew;
  const own = { ...deps, env: { CLAUDE_CODE_SESSION_ID: session }, liveSessions: () => ({ ok: true as const, value: [liveSession({ sessionId: session, name, cwd: root, status: "busy" }), ...session === OWN ? [] : [liveSession({ sessionId: OWN, cwd: root, status: "idle" })]] }) };
  return { deps: own, type: (...args: string[]) => crewsCommand(root, [...args, ...ALPHA], crews, async () => "", own) };
}

// `crew rotate` in the old chat. Between two looks happens what the test says, once per look.
function rotating(...between: (() => unknown)[]) {
  const clock = { now: crew.now, sleep: async (ms: number) => { crew.later(ms / 60_000); await between.shift()?.(); } };
  return rotateCrew(crew.root, ALPHA, crew.crews, as(OWN).deps, clock);
}

// The same command, started in a terminal of that kind.
function rotatingIn(env: Record<string, string>, answer: { code?: number; stdout?: string; stderr?: string } = {}) {
  const { deps } = as(OWN), { run } = deps.runner, tabs: string[] = [];
  const runner = { ...deps.runner, run: (argv: readonly string[], options?: object) => {
    if (argv[0] !== "osascript") return run([...argv], options);
    tabs.push(argv[2] ?? "");
    return { code: 0, stdout: "6\n", stderr: "", ...answer };
  } };
  const inTerminal = { ...deps, runner, env: { ...deps.env, ...env } };
  return { tabs, rotate: (...between: (() => unknown)[]) => rotateCrew(crew.root, ALPHA, crew.crews, inTerminal, { now: crew.now, sleep: async (ms: number) => { crew.later(ms / 60_000); await between.shift()?.(); } }) };
}

// The new chat does what it is told, and nobody else is there to ask.
async function nextChat(session = NEXT) {
  const { type } = as(session, TITLE);
  const step = (await type("overseer")).split("Next: crew ").at(-1)!;
  return type(...step.split(" ").slice(0, 1));
}

test("one command moves the crew: the next chat gets the ordinary command and the old permissions, and is told what to type", async () => {
  await crew.tick();
  crew.change({ state: "paused" });
  const said = await rotating(() => nextChat(NEXT.replace("dead0001", "dead0002")));
  const [argv] = bg().slice(-1);
  expect(argv).toEqual(["claude", "--bg", "-n", TITLE, "--permission-mode", "acceptEdits", "/spec-driven:spec oversee-crew alpha"]);
  expect(said).toContain(`Alpha crew: moved to a new chat, "${TITLE}". 1 worker running. Open it: claude attach dead0002`);
  expect(said).toEndWith("You no longer run this crew. Tell the user the line above and stop");
  expect(crew.runs()).toMatchObject([{ state: "paused", overseer: expect.stringContaining("dead0002") }]);
  // Asked again after a crash it says the same and starts nobody.
  const count = bg().length;
  expect(await rotating()).toBe(said);
  expect(bg()).toHaveLength(count);
});

test("the new chat opens in one tab, once it has the crew, and the line to type is there too", async () => {
  const { tabs, rotate } = rotatingIn({ ITERM_PROFILE: "Default" });
  const said = await rotate(async () => { expect(tabs).toEqual([]); await nextChat(); });
  expect(tabs).toHaveLength(1);
  expect(tabs[0]).toContain(`cd '${crew.root}' && claude attach dead0001`);
  expect(said).toContain("It is in iTerm tab 6 (⌘6). Open it: claude attach dead0001");
  expect(await rotate()).toContain("running. Open it: claude attach dead0001");
  expect(tabs).toHaveLength(1);
});

test("a second command that waits for the same move opens no second tab", async () => {
  const { tabs, rotate } = rotatingIn({ ITERM_PROFILE: "Default" });
  const said = await rotate(async () => {
    valueOf(crew.crews.store.change((all) => ({ ok: true, value: { ...all, rotations: all.rotations.map((each) => ({ ...each, sender: "the first command" })) } })));
    await nextChat();
  });
  expect(said).toContain("moved to a new chat");
  expect(tabs).toEqual([]);
});

test.each([
  ["iTerm doesn't run", { TERM_PROGRAM: "iTerm.app" }, { code: 1, stderr: "execution error: iTerm doesn't run (-2700)" }, "running. Open it: "],
  ["iTerm doesn't answer", { TERM_PROGRAM: "iTerm.app" }, { code: 124, stderr: "timed out after 15000 ms" }, "Look for it in iTerm first, which didn't answer. Open it: "],
  ["Orca, which only starts new chats", { ORCA_CLI_COMMAND: "/bin/orca", TERM_PROGRAM: "iTerm.app" }, {}, "running. Open it: "],
])("%s: the line to type is printed", async (_, env, answer, expected) => {
  expect(await rotatingIn(env, answer).rotate(() => nextChat())).toContain(`${expected}claude attach dead0001`);
});

test("the next overseer stays an ordinary one: it can start again, and nobody calls it late", async () => {
  await rotating(() => nextChat());
  const { type } = as(NEXT, TITLE);
  expect(await type("start", "--workers", "4")).toContain("already yours");
  expect(crew.runs()[0]).toMatchObject({ overseer: NEXT, workers: 4 });
  expect(await type("overseer")).toEndWith("Overseer: this session");
  expect(rows()).toMatchObject([{ stage: "done", session: NEXT }]);
});

test("the answer to its start gets lost: the new chat still finds out that it is the one", async () => {
  crew.state.lost = true;
  const said = await rotating(async () => {
    expect(rows()).toMatchObject([{ stage: "starting", start: { title: TITLE } }]);
    crew.jobs.set("dead0001", { sessionId: NEXT, settled: false, createdAt: crew.deps.now().toISOString(), name: TITLE, cwd: crew.root });
    crew.processes.push({ sessionId: NEXT, jobId: "dead0001", state: "live", name: TITLE, cwd: crew.root });
    // One that only has the same name is not it.
    expect(await as(OTHER, TITLE).type("start")).toContain("directs this crew");
    expect(await nextChat()).toContain("taken over from " + OWN);
  });
  expect(said).toContain("moved to a new chat");
});

test("it never takes over: it is stopped after ten minutes, is refused from then on, and the old one goes on and can try again", async () => {
  const said = await rotating();
  expect(said).toContain("I'm still running the alpha crew");
  expect(said).toContain("within 10 minutes");
  expect(crew.removed).toContain("stop dead0001");
  expect(crew.runs()[0]).toMatchObject({ overseer: OWN, state: "running" });
  const late = as(NEXT, TITLE);
  for (const typed of [["overseer"], ["start"], ["start", "--replace", OWN]]) {
    const answer = await late.type(...typed);
    expect(answer).toContain("came too late. Start nothing here and stop");
    expect(answer).not.toContain("Next:");
  }
  crew.change({ state: "finished", finishedAt: 1 });
  expect(await late.type("start")).toContain("came too late");
  expect(crew.runs()).toHaveLength(1);
  crew.change({ state: "running", finishedAt: undefined });
  await rotating();
  expect(rows().map(({ title }) => title)).toEqual([TITLE, "alpha oversee-crew 3"]);
});

test("it stops at a question before its first step: it is no dead chat, and the person is told how to answer", async () => {
  const halts = () => {
    crew.jobs.set("dead0001", { ...crew.jobs.get("dead0001")!, asking: true });
    crew.processes.splice(0, crew.processes.length, ...crew.processes.filter(({ jobId }) => jobId !== "dead0001"));
  };
  const minutes = Array.from({ length: 60 }, () => () => { expect(rows()).toMatchObject([{ stage: "started" }]); });
  const said = await rotating(halts, ...minutes);
  expect(said).toContain("within 10 minutes. It stopped at a question before its first step");
  expect(said).toContain("Open it with claude attach dead0001 and answer, then run crew rotate again");
  // Whoever is to answer needs it there. It can't take the crew over any more.
  expect(crew.removed).not.toContain("stop dead0001");
  expect(await as(NEXT, TITLE).type("start", "--replace", OWN)).toContain("came too late");
  expect(crew.runs()[0]?.overseer).toBe(OWN);
});

test("a process that died half way: the next command joins what runs, and clears away what is too old", async () => {
  const dies = () => { throw Error("died"); };
  await expect(rotating(dies)).rejects.toThrow("died");
  await expect(rotating(dies)).rejects.toThrow("died");
  expect(bg()).toHaveLength(1);
  crew.later(11);
  await expect(rotating(dies)).rejects.toThrow("died");
  expect(rows().map(({ stage }) => stage)).toEqual(["cancelled", "started"]);
  expect(crew.removed).toContain("stop dead0001");
});

test("nobody else starts when the old chat's rights can't be passed on. It counts as a try, so the chat isn't told again for an hour", async () => {
  crew.deps.chatOf = () => ({ ...unreadableChat, permissions: async () => ({ ok: false, reason: "it works in a sandbox" }) });
  const said = await rotating();
  expect(said).toContain(`didn't start: what this chat may do can't be passed on, because it works in a sandbox`);
  expect(said).toContain("I'm still running the alpha crew");
  expect(bg()).toEqual([]);
  expect(rows()).toMatchObject([{ stage: "cancelled", byOverseer: OWN }]);
});

test("the number of cloud workers and a doubt about the cloud move with the crew, also when somebody takes it over later", async () => {
  const now = crew.now(), { id: run, project } = crew.runs()[0]!;
  // Nobody says how much of the week is used.
  const { asyncRunner } = crew.deps;
  crew.deps.asyncRunner = { run: async (argv, options) => argv[1] === "-p" ? { code: 1, stdout: "", stderr: "not here" } : asyncRunner.run(argv, options) };
  crew.change({ cloudWorkers: 2, workers: 0 });
  crew.add({ workers: [{ id: "w9", project, run, host: "claude", kind: "execute", spec: "alpha", target: "9", title: "alpha execute 9", madeAt: now - 30 * 60_000, sentAt: now - 30 * 60_000, state: "ended", leftAt: now,
    cloud: { branch: "cloud/9", base: "b", session: "session_01X", swept: true, leaves: { by: 0, why: "silent" } } }] });
  const doubted = async (session: string) => {
    expect(crew.runs()).toMatchObject([{ overseer: session, workers: 0, cloudWorkers: 2 }]);
    expect(await as(session).type("overseer")).toContain("0 workers, 1 babysitters, 0 of 2 cloud workers");
    Object.assign(crew.deps, as(session).deps);
    expect(await crew.tick()).toContain("alpha 9 never began in the cloud (https://claude.ai/code/session_01X), so its machine may not come up. Nothing else goes there by itself for an hour");
    expect(crew.workers()).toHaveLength(1);
  };
  await doubted(OWN);
  expect(await rotating(() => nextChat())).toContain("moved to a new chat");
  await doubted(NEXT);
  expect(await as(OTHER).type("start", "--replace", NEXT)).toContain("2 cloud workers");
  await doubted(OTHER);
});

test("somebody who doesn't run the crew starts nothing", async () => {
  expect(await rotateCrew(crew.root, ALPHA, crew.crews, as(OTHER).deps)).toBe("crew rotate: another session took this crew over");
  expect([rows(), bg()]).toEqual([[], []]);
});

test("an app that has a place of its own for the next chat starts it there, and not as it starts a worker", async () => {
  const started: string[] = [], chat = crew.deps.chatOf(OWN);
  crew.deps.chatOf = () => ({ ...chat, next: () => ({ start: async ({ title, cwd }, gate) => {
    await gate({ title, cwd }, () => started.push(title));
    crew.jobs.set("dead0001", { sessionId: NEXT, settled: false, createdAt: crew.deps.now().toISOString(), name: title, cwd });
    crew.processes.push({ sessionId: NEXT, jobId: "dead0001", state: "live", name: title, cwd });
    return { kind: "started", worker: { id: "dead0001", sessionId: NEXT } };
  }, find: async () => ({ kind: "unknown", reason: "" }) }) });
  expect(await rotating(() => nextChat())).toContain("moved to a new chat");
  expect(started).toEqual([TITLE]);
  expect(bg()).toEqual([]);
});

test("Claude refuses to start it: the reason is printed and the crew stays", async () => {
  crew.deps.hosts = { ...crew.deps.hosts, claude: { ...claudeHostOf(() => ({ of: (id) => ({ id, facts: { runtime: "claude", job: "none", process: "none", justSent: false } }), listed: [] })), start: async () => ({ kind: "not-started", reason: "unknown permission mode" }) } };
  expect(await rotating()).toBe(`The new chat "${TITLE}" didn't start: unknown permission mode. I'm still running the alpha crew. Next: go on as before. Nothing changed for its workers`);
  expect(rows()).toMatchObject([{ stage: "cancelled" }]);
});

test("the user gives the crew to somebody else meanwhile: that one has it, and the started chat stops", async () => {
  const said = await rotating(() => as(OTHER).type("start", "--replace", OWN));
  expect(said).toContain("another session took this crew over");
  expect(crew.runs()[0]?.overseer).toBe(OTHER);
  expect(await as(NEXT, TITLE).type("overseer")).toContain("came too late");
});

test("the started chat needs no list of sessions, and is sent back when it names no crew", async () => {
  await rotating(async () => {
    const { deps } = as(NEXT, TITLE), blind = { ...deps, liveSessions: () => ({ ok: false as const, reason: "no list" }) };
    const { startOrTakeOver } = await import("../commands/crew/start-crew");
    expect(await startOrTakeOver(crew.root, [], crew.crews, blind)).toContain("Name that one with --spec");
    expect(await startOrTakeOver(crew.root, ALPHA, crew.crews, blind)).toContain("taken over from " + OWN);
  });
  expect(crew.runs()).toHaveLength(1);
});
