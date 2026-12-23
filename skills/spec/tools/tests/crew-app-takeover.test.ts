import { expect, test } from "bun:test";
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { crewOverseer, crewStart } from "../commands/crew/overseer";
import { setPaused } from "../commands/crew/pause";
import { crewTick, scheduleCrew } from "../commands/crew/tick";
import { crewWait } from "../commands/crew/wait";
import { admitBackground } from "../crew/background-admission";
import { runFileStore } from "../crew/deps";
import { readReservations } from "../crew/machine-participants";
import { activeGrant, issueGrant } from "../crew/run-authority";
import { controllerToken, newRunFile, parseRunFile, withOverseer, withState } from "../crew/run-state";
import { withCaller, type CallerContext } from "../runtime/caller-context";
import { LOCAL_CODEX } from "../runtime/sessions";
import { fastCrewDeps, noCodex, stoppedCodex } from "./crew-fake-deps";
import { agent, crewTree, tickPorts, type RunSetup } from "./crew-tick-fast";
import { unwrap } from "./crew-tick-fixture";
import { liveSession } from "./factories";
import { fakeClock } from "./fake-clock";

const CLAUDE = "48777164-0d07-4950-a27e-f5187ba29739";
const THREAD = "4efef1e3-0f75-4623-beeb-95b1e6509824";
const CODEX = "codex-" + THREAD;
const QUESTION = "- [q1] alpha 2 · Which colour?";
const STOPPED = "- alpha 1 · tree /work · paused";

type App = "Claude" | "Codex";
const idIn = { Claude: CLAUDE, Codex: CODEX };
const other = { Claude: "Codex", Codex: "Claude" } as const;

const codexHost: CallerContext = {
  own: { source: LOCAL_CODEX, id: THREAD }, sessions: [], revision: "sha256:" + "a".repeat(64),
  crew: true, refresh: async () => {},
};

function pausedCrew(owner: App, setup: RunSetup = {}) {
  const tree = crewTree();
  const root = realpathSync(tree.root);
  const path = tree.run({ spec: "alpha", workers: 4, overseer: idIn[owner], ...setup });
  const read = () => readFileSync(path, "utf8");
  writeFileSync(path, withState(read(), "stood-down").replace("runner: anton-haskevych", "runner: spec-tests")
    .replace("## Questions\n", "## Questions\n" + QUESTION + "\n").replace("## Stood down\n", "## Stood down\n" + STOPPED + "\n"));
  const machine = { automatic: true, host: "mac", directory: () => join(root, "machine") };
  // Claude lists its own sessions only. Codex lists its own and Claude's.
  const depsIn = (app: App) => fastCrewDeps(root, { machine,
    env: app === "Claude" ? { CLAUDE_CODE_SESSION_ID: CLAUDE } : { CODEX_THREAD_ID: THREAD },
    gitAnswers: ["heads/", "remotes/origin/"].map(place => [["git", "rev-parse", "--verify", "--quiet", "refs/" + place + "feat/alpha"], { code: 1 }] as const),
    observeBoard: async () => ({ ok: false, reason: "offline" }),
    sessions: [liveSession({ sessionId: idIn[app], cwd: root, status: "busy" })] });
  const as = <T>(app: App, act: (deps: ReturnType<typeof depsIn>) => Promise<T>) =>
    app === "Codex" ? withCaller(codexHost, () => act(depsIn(app))) : act(depsIn(app));
  const take = (app: App, flag: "--replace" | "--from" = "--replace") => as(app, async deps => {
    const token = /^Observed controller: (\S+)$/m.exec(await crewOverseer(root, ["--spec", "alpha"], deps))![1]!;
    return crewStart(root, ["--spec", "alpha", flag, token], deps);
  });
  return { root, path, read, as, take, depsIn, store: unwrap(runFileStore(root, depsIn("Claude").runner, "alpha")), [Symbol.dispose]: () => tree.cleanup() };
}

test.each(["Claude", "Codex"] as const)("a paused crew moves from %s to the other app and can start a worker there", async from => {
  using crew = pausedCrew(from);
  const before = crew.read();
  const to = other[from];
  expect(await crew.take(to)).toContain("taken over from " + idIn[from]);
  expect(parseRunFile(crew.read())).toMatchObject({ overseer: idIn[to], state: "stood-down", caps: parseRunFile(before).caps });
  expect(crew.read()).toContain(QUESTION);
  expect(crew.read()).toContain(STOPPED);

  await crew.as(to, async deps => {
    expect(await setPaused(crew.root, "resume", ["--spec", "alpha", "--controller", controllerToken(crew.read())], deps)).toContain("running");
    expect(await admitBackground(crew.store, deps, crew.read(), { kind: "execute", spec: "alpha", id: "1" })).toMatchObject({ ok: true });
  });
  expect(readReservations(join(crew.root, ".git"))).toHaveLength(1);
});

test.each(["Claude", "Codex"] as const)("the old %s overseer can start nothing after the move", async from => {
  using crew = pausedCrew(from);
  const binding = { repository: join(crew.root, ".git"), checkout: crew.root, machine: "mac", epoch: "epoch",
    runtime: from === "Claude" ? "claude" as const : "codex" as const, revision: "sha256:" + "a".repeat(64), generation: "b".repeat(64) };
  const to = other[from];
  const old = controllerToken(crew.read());
  const granted = issueGrant(withState(crew.read(), "running").replace("state:", "controller-machine: mac\nstate:"), binding);
  const grant = activeGrant(granted, binding)!;
  expect(grant).toBeDefined();
  const wait = (deps: ReturnType<typeof crew.depsIn>, controller: string) =>
    crewWait(crew.root, ["--controller", controller, "--timeout", "1m"], { ...deps, clock: fakeClock() });
  writeFileSync(crew.path, withState(granted, "stood-down"));
  expect(await crew.take(to)).toContain("taken over");
  await crew.as(to, deps => setPaused(crew.root, "resume", ["--spec", "alpha", "--controller", controllerToken(crew.read())], deps));

  const moved = crew.read();
  expect(parseRunFile(moved).state).toBe("running");
  expect(activeGrant(moved, binding)).toBeUndefined();
  expect(await crew.as(to, deps => wait(deps, controllerToken(moved)))).not.toContain("verify the overseer");
  const { fake, calls } = tickPorts({}, []);
  const args = ["--spec", "alpha", "--controller", old];
  await crew.as(from, async deps => {
    expect(await crewTick(crew.root, args, deps, fake)).toContain("controller changed");
    expect(await wait(deps, old)).toContain("verify the overseer");
    deps.pass = { grant, currentPackage: () => true, authorized: text => activeGrant(text, binding)?.id === grant.id };
    expect(await scheduleCrew(crew.root, ["--spec", "alpha"], deps, fake)).toMatchObject({ message: expect.stringContaining("controller changed") });
  });
  expect(calls.launched).toEqual([]);
  expect(crew.read()).toBe(moved);
});

test("without a handoff only the person's word moves a crew, after one the new app just takes it", async () => {
  using crew = pausedCrew("Claude");
  const before = crew.read();
  expect(await crew.take("Codex", "--from")).toContain("--replace");
  expect(crew.read()).toBe(before);
  await crew.as("Claude", deps => setPaused(crew.root, "handoff", ["--spec", "alpha", "--controller", controllerToken(before)], deps));
  expect(await crew.as("Codex", deps => crewOverseer(crew.root, ["--spec", "alpha"], deps))).toEndWith("handed off control");
  expect(await crew.take("Codex", "--from")).toContain("taken over");
});

test.each([
  { title: "alpha execute 4", names: "phase 4 of alpha" },
  { title: "alpha babysit A", names: "PR group A of alpha" },
])("a crew with $title launched stays with its app", async ({ title, names }) => {
  using crew = pausedCrew("Codex", { launched: [{ id: "codex-worker", title, at: "2026-10-12T21:00:00-07:00" }] });
  const before = crew.read();
  const refusal = await crew.take("Claude");
  expect(refusal).toContain("belongs to a Codex session");
  expect(refusal).toContain(names);
  expect(crew.read()).toBe(before);
});

const worker = { Claude: "job1", Codex: "codex-worker" };

// A crew with one worker of its own app that works on phase 4, and has no row in the run file yet.
async function crewWithWorker(from: App) {
  const crew = pausedCrew(from);
  const paused = crew.read();
  const cwd = join(crew.root, "lane");
  const claudeHome = join(crew.root, "home");
  mkdirSync(claudeHome);
  let running = true;
  const depsIn = (app: App) => {
    const deps = Object.assign(crew.depsIn(app), { claudeHome });
    deps.agents = () => ({ ok: true, value: from === "Claude" ? [{ ...agent("job1", running ? "working" : "done", "alpha execute 4"), cwd }] : [] });
    deps.hosts.codex = { ...noCodex, list: async known => (running ? known.map(({ id }) => ({ id, facts: { runtime: "codex", turn: "running" } })) : stoppedCodex.list(known)) };
    return deps;
  };
  writeFileSync(crew.path, withState(paused, "running"));
  await crew.as(from, async () => {
    const saved = unwrap(await admitBackground(crew.store, depsIn(from), crew.read(), { kind: "execute", spec: "alpha", id: "4" }));
    await saved.bind(cwd, { branch: "feat/alpha", head: "a".repeat(40), hold: false });
    if (from === "Codex") expect(await saved.saveRoot("worker", "d".repeat(64))).toBeTrue();
    expect(await saved.receipt(worker[from], from === "Codex" ? { thread: "worker", turn: "first" } : undefined)).toBeTrue();
  });
  writeFileSync(crew.path, paused);
  return { ...crew, depsIn, end: () => { running = false; } };
}

test.each(["Claude", "Codex"] as const)("a %s worker keeps its crew in that app while it runs. Once it ended, the other app takes the crew and closes it", async from => {
  using crew = await crewWithWorker(from);
  const to = other[from];
  const paused = crew.read();
  const take = () => crew.as(to, async () => crewStart(crew.root, ["--spec", "alpha", "--replace", controllerToken(paused)], crew.depsIn(to)));
  expect(await take()).toContain("phase 4 of alpha is still running");
  expect(crew.read()).toBe(paused);

  crew.end();
  expect(await take()).toContain("taken over from " + idIn[from]);
  const deps = crew.depsIn(to);
  const { fake, calls } = tickPorts({ sessions: deps.liveSessions() }, []);
  const report = await crew.as(to, () => crewTick(crew.root, ["--spec", "alpha", "--no-launch", "--controller", controllerToken(crew.read())], deps, fake));
  expect(report).toContain("alpha execute 4 · worker not running");
  expect(readReservations(join(crew.root, ".git"))).toEqual([]);
  // A Codex worker that ended has nothing left to stop.
  expect(calls.stopped).toEqual(from === "Claude" ? ["job1"] : []);
});

test("a Codex crew closes what a Claude overseer left behind, once that overseer is gone", async () => {
  using crew = await crewWithWorker("Claude");
  crew.end();
  const board = crew.path.replace("run-alpha.md", "run.md");
  writeFileSync(board, newRunFile({ runner: "spec-tests", started: "then", overseer: CODEX, caps: { workers: 1, babysitters: 1 } }));
  const deps = crew.depsIn("Codex");
  const own = unwrap(deps.liveSessions());
  const tick = (sessions: typeof own) => {
    const { fake, calls } = tickPorts({ sessions: { ok: true, value: sessions } }, []);
    return crew.as("Codex", () => crewTick(crew.root, ["--no-launch", "--controller", controllerToken(readFileSync(board, "utf8"))], deps, fake)).then(() => calls.stopped);
  };
  expect(await tick([...own, liveSession({ sessionId: CLAUDE, cwd: crew.root })])).toEqual([]);
  expect(readReservations(join(crew.root, ".git"))).toHaveLength(1);
  expect(await tick(own)).toEqual(["job1"]);
  expect(readReservations(join(crew.root, ".git"))).toEqual([]);
});

test("a crew that moved apps in an older version keeps the identity its workers were reserved with", () => {
  const moved = "---\nspec: alpha\noverseer: " + CODEX + "\nrunner: me\nstarted: then\ngeneration-owner: " + CLAUDE + "\n---\n";
  expect(parseRunFile(moved).identity).toBe("codex");
  expect(parseRunFile(withOverseer(moved, "another-claude")).identity).toBe("codex");
  const fresh = moved.replace(/generation-owner: .*\n/, "");
  const chain = [CLAUDE, "another-claude", CODEX, "third-claude"];
  const first = fresh.replace(CODEX, "first-claude");
  expect(new Set(chain.map((_, i) => parseRunFile(chain.slice(0, i + 1).reduce(withOverseer, first)).identity))).toEqual(new Set(["first-claude"]));
});

test("Codex reads the conversation of the Claude overseer it replaces", async () => {
  using crew = pausedCrew("Claude");
  const project = join(crew.root, "home/projects/repo");
  mkdirSync(project, { recursive: true });
  writeFileSync(join(project, CLAUDE + ".jsonl"), JSON.stringify({ type: "user", cwd: crew.root, sessionId: CLAUDE, message: { content: "Leave PR A for me" } }));
  const report = await crew.as("Codex", deps => crewOverseer(crew.root, ["--spec", "alpha"], { ...deps, claudeHome: join(crew.root, "home") }));
  expect(report).toContain("Leave PR A for me");
});

test("a crew whose overseer works in another checkout is taken over from there", async () => {
  using crew = pausedCrew("Claude");
  const before = crew.read();
  const refusal = await crew.as("Codex", deps => {
    const caller = unwrap(deps.liveSessions());
    deps.liveSessions = () => ({ ok: true, value: [...caller, liveSession({ sessionId: CLAUDE, cwd: "/elsewhere" })] });
    return crewStart(crew.root, ["--spec", "alpha", "--replace", controllerToken(before)], deps);
  });
  expect(refusal).toContain("/elsewhere");
  expect(crew.read()).toBe(before);
});

test("a running crew stays with its app", async () => {
  using crew = pausedCrew("Codex");
  writeFileSync(crew.path, withState(crew.read(), "running"));
  const before = crew.read();
  expect(await crew.take("Claude")).toContain("belongs to a Codex session and is running");
  expect(crew.read()).toBe(before);
});
