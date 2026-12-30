import { join } from "node:path";
import { askOriginOnce } from "../../core/ask-origin-once";
import { backgroundEnv } from "../../core/background-env";
import { coordinateCrews, type CoordinatorPorts } from "../../crew/coordinate-crews";
import { keepsTurn, leavesTurn, takeTurn } from "../../crew/coordinator-turn";
import { crewsAtWork, type CrewAtWork } from "../../crew/crew-store";
import type { CrewDeps } from "../../crew/deps";
import { projectCrews } from "../../crew/project-crews";
import { heardIn, withNews } from "../../crew/heard-note";
import { notesOf, remember } from "../../crew/run-notes";
import { openUpkeep } from "../../sync/keep-current";
import { watchCrew } from "../../crew/watch-crew";
import type { Lease } from "../../hub/lease";
import { openHub, read, type Hub } from "../../hub/open";
import { pluginVersion } from "../../page/process";
import { systemClock } from "../../pr/babysit/poll";
import { codexThread } from "../../runtime/identity";
import { claudeHomeEnv } from "../../sessions/live";
import { withCrews } from "./prepare-crews";
import { executionDeps } from "./runtime";
import { isCloudHeld } from "./cloud-filling";
import { crewBoards } from "./observe-board";
import { TICK_MS } from "./isolated-turn";
import { crewPass } from "./tick-crew";

// The coordinator as a process of its own: who starts it, what it asks, and the ticks it starts.

const TOOLS = join(import.meta.dir, "../..");
const ENTRY = join(import.meta.dir, "coordinator-main.ts");

type Spawn = (args: string[]) => void;

const inBackground: Spawn = (args) => Bun.spawn([process.execPath, ENTRY, ...args], { cwd: TOOLS, env: coordinatorEnv(), detached: true, stdin: "ignore", stdout: "ignore", stderr: "ignore" }).unref();

// Whoever takes the turn starts the process that keeps it. If that one never comes up, the turn runs out.
export function startCoordinator(hub: Hub, now = Date.now(), spawn: Spawn = inBackground): void {
  if (!atWork(hub).length) return;
  const turn = takeTurn(hub, pluginVersion(TOOLS), now);
  if (turn.ok && turn.value) spawn(["--coordinate", JSON.stringify(turn.value)]);
}

function coordinatorEnv(home?: string): Record<string, string | undefined> {
  const env = backgroundEnv();
  return home === undefined ? env : { ...env, ...claudeHomeEnv(home) };
}

const atWork = (hub: Hub): CrewAtWork[] => {
  const crews = read(hub, crewsAtWork);
  return crews.ok ? crews.value : [];
};

export async function runCoordinator(turn: Lease): Promise<void> {
  const hub = openHub();
  if (!hub.ok) return;
  await coordinateCrews(coordinatorPorts(hub.value, turn, { tick: tickInBackground, deps: executionDeps(), clock: systemClock }));
  hub.value.close();
}

type Means = Pick<CoordinatorPorts, "tick" | "clock"> & { deps: CrewDeps };

export function coordinatorPorts(hub: Hub, turn: Lease, { tick, clock, deps }: Means): CoordinatorPorts {
  const told = ({ id }: CrewAtWork) => { const notes = notesOf(hub, id); return notes.ok ? notes.value.told : undefined; };
  return {
    clock, tick,
    crews: () => atWork(hub),
    watch(crew) {
      const crews = projectCrews(hub, crew.mainDir, deps.runner, clock.now);
      if (!crews.ok) throw Error(crews.reason);
      const upkeep = (deps.upkeep ?? openUpkeep)(crew.mainDir, deps.runner, deps.asyncRunner, () => deps.now().getTime());
      return { watch: watchCrew(crews.value, crew.id, deps, upkeep, isCloudHeld({ ...deps, claudeHome: crew.home ?? deps.claudeHome }, hub)), close() { if (upkeep.ok) upkeep.value.close(); } };
    },
    wantsRetry: (crew) => heardIn(told(crew))?.retry === true,
    callOverseer: (crew) => void remember(hub, crew.overseer, crew.id, { told: withNews(told(crew), crew.overseer) }),
    keepsTurn: () => keepsTurn(hub, turn, clock.now()),
    leavesTurn: () => leavesTurn(hub, turn),
  };
}

// In a process of its own, with the Claude folder of that crew's overseer.
async function tickInBackground({ id, overseer, home, mainDir }: CrewAtWork): ReturnType<CoordinatorPorts["tick"]> {
  const child = Bun.spawn([process.execPath, ENTRY, "--tick", id, overseer], { cwd: mainDir, env: coordinatorEnv(home), detached: true, stdin: "ignore", stdout: "pipe", stderr: "ignore", timeout: TICK_MS });
  const [code, said] = await Promise.all([child.exited, child.stdout.text()]);
  return code ? "failed" : said.trim() === "looked" ? "looked" : "unread";
}

export async function tickOnce(id: string, by: string): Promise<"looked" | "unread"> {
  const root = folderOf(id, by);
  // It was paused or changed hands meanwhile.
  if (root === undefined) return "looked";
  const own = executionDeps(), deps = actingFor(by, { ...own, runner: askOriginOnce(own.runner) });
  return withCrews(root, deps, "every clone", async (crews) => {
    const result = await crewPass({ root, crews, deps, run: id, by, background: true, noLaunch: false, boards: crewBoards(root, deps) });
    return result.kind === "scheduled" ? "looked" : "unread";
  }, { unread: true });
}

function folderOf(id: string, by: string): string | undefined {
  const hub = openHub();
  if (!hub.ok) throw Error(hub.reason);
  try { return atWork(hub.value).find((each) => each.id === id && each.overseer === by)?.mainDir; }
  finally { hub.value.close(); }
}

// A Codex overseer's thread is not in Claude's list. By its id nobody takes that for blindness.
function actingFor(by: string, deps: CrewDeps): CrewDeps {
  const thread = codexThread(by);
  return thread === undefined ? deps : { ...deps, env: { ...deps.env, CODEX_THREAD_ID: thread } };
}
