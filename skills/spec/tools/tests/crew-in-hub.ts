import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { coordinatorPorts } from "../commands/crew/background-ticks";
import { coordinateCrews } from "../crew/coordinate-crews";
import type { Lease } from "../hub/lease";
import { waitForCrew } from "../commands/crew/wait-crew";
import { NO_ORIGIN, type OpenUpkeep } from "../sync/keep-current";
import { fakeClock } from "./fake-clock";
import { launchWorker } from "../commands/crew/launch-worker";
import { messageWorker } from "../commands/crew/message-worker";
import type { Entering } from "../claims/phase-places";
import { placesInHub } from "../commands/crew/phase-places";
import { dispatchWithCrews } from "../commands/crew/arriving-worker";
import type { CrewDeps } from "../crew/deps";
import { startOrTakeOver } from "../commands/crew/start-crew";
import { selectionWorld } from "../commands/crew/tick-ports";
import type { TickBoards, TickWorld } from "../commands/crew/tick-world";
import { notesOf } from "../crew/run-notes";
import { crewBoards } from "../commands/crew/observe-board";
import { crewPass, tickCrew } from "../commands/crew/tick-crew";
import { projectCrews } from "../crew/project-crews";
import { heardIn } from "../crew/heard-note";
import type { CrewRun, Worker } from "../crew/rules/crews";
import { ended } from "../crew/rules/worker-life";
import { NOW } from "./board-factories";
import { OWN } from "./crew-tick-fast";
import { codexThread } from "../runtime/identity";
import { liveSession } from "./factories";
import { hubFolder, valueOf } from "./hub-fixture";
import { laneWorld } from "./lane-world";

const PS_SELF = `${process.pid} ${process.pid} 1 Mon Oct 12 21:00:00 2026 bun\n`;

const envOf = (session: string) => { const thread = codexThread(session); return thread === undefined ? { CLAUDE_CODE_SESSION_ID: session } : { CODEX_THREAD_ID: thread }; };

// A crew in a hub of its own that ticks and launches for real, up to `claude --bg`.
export async function crewInHub(options: Parameters<typeof laneWorld>[0] & { workers?: number } = { spec: "alpha" }) {
  const { spec, workers = 1 } = options;
  const world = laneWorld(options);
  const { root, lane, processes, jobs, deps, board, later, tree } = world;
  const { run } = deps.runner;
  mkdirSync(join(root, ".git"), { recursive: true });
  const LIST = "git --no-optional-locks worktree list --porcelain", MAIN_FOLDER = `worktree ${root}\nHEAD ${"a".repeat(40)}\nbranch refs/heads/main\n`;
  const answers: Record<string, string> = { "git config user.name": "anton", [LIST]: MAIN_FOLDER };
  deps.runner.run = (argv, given) => {
    const known = argv[0] === "ps" ? PS_SELF : answers[argv.join(" ")];
    return known === undefined ? run(argv, given) : { stdout: known, stderr: "", code: 0 };
  };
  deps.liveSessions = () => ({ ok: true, value: [liveSession({ sessionId: OWN, cwd: root, status: "busy" })] });
  const hub = hubFolder();
  const crews = valueOf(projectCrews(hub.open(), root, deps.runner, world.now));
  const started = await startOrTakeOver(root, [...spec ? ["--spec", spec] : [], "--workers", String(workers), "--babysitters", "1"], crews, deps, async () => ({ ok: true, lines: [] }));
  if (!started.startsWith("Crew: started")) throw Error(started);
  const clock = fakeClock();
  const waiting: { upkeep: OpenUpkeep } = { upkeep: () => ({ ok: false, reason: NO_ORIGIN }) };
  // What a test adds to the board.
  const extra: Partial<TickWorld> = {};
  const boards: TickBoards = {
    world: async () => ({ ok: true, value: { ...selectionWorld(board(), NOW), sessions: deps.liveSessions(), ...extra } }),
    lookup: () => ({ kind: "none" }),
  };
  const runs = () => crews.store.read().runs;
  return {
    ...world, crews, hub, extra, runs,
    // Git lists the folder of phase 1 beside the main one, until cleanup takes it.
    crewFolder: (is: "here" | "gone" = "here") => { answers[LIST] = MAIN_FOLDER + (is === "here" ? `\nworktree ${lane}\nHEAD ${world.git.head}\nbranch refs/heads/work/alpha/1\n` : ""); },
    common: join(root, ".git"),
    workers: () => crews.store.read().workers,
    heard: () => heardIn(valueOf(notesOf(crews.hub, runs()[0]!.id)).told),
    tick(...flags: string[]) {
      later();
      return tickCrew(root, [...spec ? ["--spec", spec] : [], ...flags], crews, deps, boards);
    },
    // As the coordinator does it for this crew.
    pass() {
      later();
      const { id, overseer = "" } = runs()[0]!;
      return crewPass({ root, crews, deps, run: id, by: overseer, background: true, noLaunch: false, boards: { ...crewBoards(root, deps), ...boards } });
    },
    // The coordinator with this crew's clock. The test makes its nth tick.
    coordinate(turn: Lease, tick: (n: number) => Promise<"looked" | "failed">) {
      let ticks = 0;
      const began = clock.now(), now = () => world.now() + clock.now() - began;
      return coordinateCrews(coordinatorPorts(crews.hub, turn, {
        clock: { now, sleep: async (ms) => { await clock.sleep(ms); await Bun.sleep(0); } },
        deps: { ...deps, now: () => new Date(now()), upkeep: (...given) => waiting.upkeep(...given) },
        tick: () => tick(++ticks),
      }));
    },
    launch: (...words: string[]) => launchWorker(root, words, crews, deps),
    // The overseer's wait. Each one goes on where the clock stands.
    wait(...flags: string[]) {
      const began = world.now() - clock.now();
      return waitForCrew(root, [...spec ? ["--spec", spec] : [], ...flags], crews, { ...deps, now: () => new Date(began + clock.now()), clock, upkeep: (...given) => waiting.upkeep(...given) });
    },
    clock, waiting,
    // Another session of this computer, as its own commands act.
    session(session: string, cwd = lane, name = "a talk") {
      if (!processes.some((each) => each.sessionId === session)) processes.push({ sessionId: session, state: "live", name, cwd });
      const own: CrewDeps = { ...deps, env: envOf(session), liveSessions: () => ({ ok: true, value: [liveSession({ sessionId: session, name, cwd })] }) };
      const places = placesInHub(crews, root, own);
      const who = (phase: string, more: Pick<Entering, "takesOver"> = {}) => ({ spec: "alpha", phase, session, cwd, ...more });
      return {
        deps: own,
        judge: places.judge,
        run: (args: string, act: Parameters<typeof dispatchWithCrews>[4] = async () => "ran") => dispatchWithCrews(crews, cwd, args.split(" "), own, act),
        enter: async (phase: string, more?: Pick<Entering, "takesOver">) => { const entered = await places.enter(who(phase, more)); return entered.ok ? "in" : entered.reason; },
        claimed: (phase: string) => valueOf(places.claimed(who(phase))),
        leave: (...phases: string[]) => places.leave(session, "alpha", phases),
        close() { processes.splice(processes.findIndex((each) => each.sessionId === session), 1); },
      };
    },
    message: (id: string, ...flags: string[]) => messageWorker(root, [id, "Fix the type error too", ...flags, ...spec ? ["--spec", spec] : []], crews, deps),
    // As its crew does when its host says that it ended.
    close(session: string) {
      processes.splice(0, processes.length, ...processes.filter((each) => each.sessionId !== session));
      for (const job of jobs.values()) if (job.sessionId === session) job.settled = true;
      const end = (worker: Worker): Worker => worker.session !== undefined && session.startsWith(worker.session) ? ended(worker, "job-settled", {}, world.now()) : worker;
      valueOf(crews.store.change((all) => ({ ok: true, value: { ...all, workers: all.workers.map(end) } })));
    },
    change: (run: Partial<CrewRun>) => valueOf(crews.store.change((all) => ({ ok: true, value: { ...all, runs: all.runs.map((each) => ({ ...each, ...run })) } }))),
    add: (given: { runs?: CrewRun[]; workers?: Worker[] }) => valueOf(crews.store.change((all) => ({ ok: true, value: { ...all, runs: [...all.runs, ...given.runs ?? []], workers: [...all.workers, ...given.workers ?? []] } }))),
    cleanup() { hub[Symbol.dispose](); tree.cleanup(); },
  };
}
export type CrewInHub = Awaited<ReturnType<typeof crewInHub>>;
