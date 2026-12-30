import { existsSync } from "node:fs";
import { clock, stamp } from "../board/cells";
import type { BoardNeed } from "../core/board-need";
import { gitAt, gitCommonDir } from "../core/git";
import { systemAsyncRunner, systemRunner, type AsyncRunner, type Runner } from "../core/run";
import { inHub, read } from "../hub/open";
import { projectHere } from "../workspaces/clone-hub";
import { freshnessOf, type Freshness } from "./freshness";
import { openUpkeep, type OpenUpkeep, type Need } from "./keep-current";
import { lookDied, lookSoon, readFoldersSoon, OLD_FOR_A_READER_MS, type StartLook } from "./look-soon";

// What a command that has to be sure reads is at most this old when it begins.
const EVERY_MS = 15_000;
// GitHub is slow and counts its calls, and a crew that waits keeps the PRs newer than this.
const PULLS_EVERY_MS = 120_000;
// Another session's round takes a second or two. One that hangs isn't waited for.
const PATIENCE_MS = 5_000;

interface Runners {
  upkeep?: OpenUpkeep;
  runner: Runner;
  asyncRunner: AsyncRunner;
}

const SYSTEM: Runners = { runner: systemRunner, asyncRunner: systemAsyncRunner };

// The one place where a command asks the remote before it looks. Everything it then shows or decides comes from the hub.
// `after`: it confirms an earlier look, so what it reads has to be newer than that. False: it isn't.
export async function bringUpToDate(projectDir: string, { runner, asyncRunner, upkeep: open = openUpkeep }: Runners = SYSTEM,
  { now, ...need }: Partial<Need> & { now?: () => number } = {}): Promise<boolean> {
  const upkeep = open(projectDir, runner, asyncRunner, now);
  if (!upkeep.ok) return false;
  try {
    return await upkeep.value.refresh({ every: EVERY_MS, pulls: PULLS_EVERY_MS, patience: PATIENCE_MS, ...need });
  } finally {
    upkeep.value.close();
  }
}

// For whoever looks at the folders without passing by a command, like the ticks nobody asked for.
export function readFoldersBehind(projectDir: string, { runner, startLook }: { runner: Runner; startLook?: StartLook }, now: number): void {
  const common = gitCommonDir(gitAt(projectDir, runner));
  if (common.ok) inHub((hub) => ({ ok: true, value: void readFoldersSoon(hub, common.value, now, startLook) }));
}

type Before = Runners & { now?: () => Date; startLook?: StartLook };

// Makes ready what a command needs of the board. Whoever only shows or saves waits for GitHub once in a project, until there is
// something to show. Answers with what to say when GitHub doesn't answer.
export async function beforeCommand(projectDir: string, need: BoardNeed, { now: today = () => new Date(), startLook, ...runners }: Before = SYSTEM, { writes }: Pick<Need, "writes"> = {}): Promise<string | undefined> {
  if (need === "none") return undefined;
  const wait = () => bringUpToDate(projectDir, runners, { ...(writes === false && { writes }) });
  if (need === "fresh") return void await wait();
  const here = projectHere(gitAt(projectDir, runners.runner));
  if (!here) return undefined;
  const now = today().getTime();
  const looked = inHub((hub) => {
    const ready = read(hub, (db) => {
      const clone = db.query<{ main: string }, [string]>("SELECT main_dir AS main FROM clones WHERE common_dir = ?").get(here.commonDir);
      const isRead = db.query("SELECT 1 FROM synced WHERE project = ? AND record_at > 0 AND claims_at > 0 AND main_at > 0").get(here.project) !== null;
      return isRead && clone !== null && existsSync(clone.main) && !lookDied(db, here.project, now);
    });
    if (ready.ok && ready.value) void lookSoon(hub, here, now, { olderThan: OLD_FOR_A_READER_MS, folders: true, ...(startLook && { start: startLook }) });
    return ready;
  });
  if (!looked.ok || !looked.value) await wait();
  const freshness = inHub((hub) => freshnessOf(hub, here.project));
  return freshness.ok ? silenceLine(freshness.value, today()) : undefined;
}

// How Git and curl say that nobody answered. Whatever else went wrong happened on this computer.
const NO_ANSWER = /resolve host|unable to access|unreachable|connect|timed out|could not read from remote|hung up|early eof|git (?:ls-remote|fetch) exit|\b(?:ssl|tls|http|rpc|network)\b/i;

export function silenceLine({ problem, record, claims }: Pick<Freshness, "problem" | "record" | "claims">, now: Date): string | undefined {
  if (!problem) return undefined;
  const last = Math.min(record, claims), at = new Date(last || problem.since);
  const when = at.toDateString() === now.toDateString() ? clock(at) : stamp(at);
  const yours = "Your own changes are saved here and go out when it's back.";
  return NO_ANSWER.test(problem.text) ? `GitHub hasn't answered since ${when}. ${last ? "This is the last known state. " : ""}${yours}`
    : `The board could not be read again since ${when}: ${problem.text}. This is the last known state.`;
}
