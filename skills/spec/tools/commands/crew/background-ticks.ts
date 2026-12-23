import { join } from "node:path";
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
import { inspectCandidate } from "../../runtime/codex/candidate";
import { withScheduledHost } from "../../runtime/codex/scheduled-crew";
import { codexThread } from "../../runtime/identity";
import { defaultClaudeHome } from "../../sessions/live";
import { withCrews } from "./open-crews";
import { executionDeps } from "./runtime";
import { crewBoards, crewPass } from "./tick-crew";

// The coordinator as a process of its own: who starts it, what it asks, and the ticks it starts.

const TOOLS = join(import.meta.dir, "../..");
const ENTRY = join(import.meta.dir, "coordinator-main.ts");
// It places folders and starts workers. One that hangs holds up only its own crew.
const TICK_MS = 5 * 60_000;

type Spawn = (args: string[]) => void;

const inBackground: Spawn = (args) => Bun.spawn([process.execPath, ENTRY, ...args], { cwd: TOOLS, env: coordinatorEnv(), detached: true, stdin: "ignore", stdout: "ignore", stderr: "ignore" }).unref();

// Whoever takes the turn starts the process that keeps it. If that one never comes up, the turn runs out.
export function startCoordinator(hub: Hub, now = Date.now(), spawn: Spawn = inBackground): void {
  if (!atWork(hub).length) return;
  const turn = takeTurn(hub, pluginVersion(TOOLS), now);
  if (turn.ok && turn.value) spawn(["--coordinate", JSON.stringify(turn.value)]);
}

// Nothing of the session that starts it, so nobody takes a tick for that session's own.
function coordinatorEnv(home?: string): Record<string, string | undefined> {
  const keep = ["HOME", "USER", "LOGNAME", "PATH", "TMPDIR", "LANG", "LC_ALL", "TZ", "SSH_AUTH_SOCK", "CLAUDE_CONFIG_DIR", "SPEC_HUB",
    "GIT_CONFIG_GLOBAL", "GIT_CONFIG_NOSYSTEM", "GIT_ALLOW_PROTOCOL", "GIT_TERMINAL_PROMPT", "GIT_AUTHOR_EMAIL", "GIT_AUTHOR_NAME",
    "GIT_COMMITTER_NAME", "GIT_COMMITTER_EMAIL", "XDG_CONFIG_HOME", "XDG_CACHE_HOME", "NO_PROXY", "ALL_PROXY", "HTTP_PROXY", "HTTPS_PROXY"];
  const env = Object.fromEntries(keep.flatMap((name) => process.env[name] ? [[name, process.env[name]]] : []));
  // Naming the usual folder isn't the same to Claude as naming none.
  return home === undefined ? env : { ...env, CLAUDE_CONFIG_DIR: home === defaultClaudeHome({}) ? undefined : home };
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
      return { watch: watchCrew(crews.value, crew.id, deps, upkeep), close() { if (upkeep.ok) upkeep.value.close(); } };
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
  const deps = executionDeps();
  return withCrews(root, deps, "every clone", async (crews) => {
    const tick = () => crewPass({ root, crews, deps, run: id, by, background: true, noLaunch: false, boards: crewBoards(root, deps) });
    const thread = codexThread(by);
    const result = thread === undefined ? await tick() : await asCodex(thread, root, tick);
    return result?.kind === "scheduled" ? "looked" : "unread";
  }, { unread: true });
}

function folderOf(id: string, by: string): string | undefined {
  const hub = openHub();
  if (!hub.ok) throw Error(hub.reason);
  try { return atWork(hub.value).find((each) => each.id === id && each.overseer === by)?.mainDir; }
  finally { hub.value.close(); }
}

async function asCodex<T>(thread: string, checkout: string, tick: () => Promise<T>): Promise<T | undefined> {
  const plugin = inspectCandidate(join(TOOLS, "../../.."));
  if (!plugin.ok) throw Error(plugin.reason);
  return withScheduledHost({ checkout, revision: plugin.value.revision }, thread, tick);
}
