import { cloudBranches } from "../crew/crew-store";
import { gitAt, gitCommonDir } from "../core/git";
import { processGone, processHolder } from "../core/pid-file";
import type { Result } from "../core/result";
import type { AsyncRunner, Runner } from "../core/run";
import { settlePublished } from "./live-policy";
import { bookkeeping, change } from "../hub/change";
import { newestEvent } from "../hub/events";
import { LEASE_LOST } from "../hub/lease";
import { openHub, read, type Hub } from "../hub/open";
import { fetchPrLists } from "../pr/gh-lists";
import { observePrs } from "../pr/observe";
import { sharedBranches } from "../plan/shared-branches";
import { recordSeenPrs } from "../plan/record-seen-prs";
import { toPrRows } from "../pr/checks/rollup";
import { storedLists } from "../pr/seen-pulls";
import { confirmedRecord } from "../record/confirmed";
import { gitHistory } from "../record/git-history";
import { gitRecordPort } from "../record/ref";
import { recordReadPortOn } from "../record/read";
import { forgetOldListeners } from "../sessions/listeners";
import { loadWorkspaces } from "../workspaces/list";
import { readRemote } from "./fetch";
import { followMain, type Clone } from "./main-folder";
import { startLook } from "./look-soon";
import { runRound, type RoundPorts } from "./round";
import { PULLS_EVERY_MS, roundDue } from "./rules";
import { sendWhatIsLeft } from "./start-sender";
import { storedMain } from "./tips";

// A little longer than its three calls to the remote can take, so it needs no renewal. Whoever comes later than that
// finds another epoch and stores nothing.
const LEASE_MS = 45_000;
const LOOK_AGAIN_MS = 50;
// A command of this clone can store its own change in the middle of a round, and then the round's read doesn't count.
const ROUNDS_FOR_ONE_NEED = 3;

export const NO_ORIGIN = "this project has no origin";

export interface Freshness {
  // When the last round began and what went wrong, since when.
  tried?: number;
  problem?: { text: string; since: number };
  // When each part was read. 0: never.
  record: number;
  claims: number;
  pulls: number;
  // Why GitHub didn't answer when it was last asked.
  pullsProblem?: string;
  releaseProblem?: string;
}

export interface Need {
  // How old the board and the claims may be.
  every: number;
  // They must have been read after this.
  after?: number;
  // How old the PRs may be, asked only in a round.
  pulls?: number;
  // How long to wait for a round that another session is doing. Otherwise it is left to that session.
  patience?: number;
  // A reader that must change nothing leaves what GitHub decided to the next session's round.
  writes?: false;
}

export interface Upkeep {
  hub: Hub;
  project: string;
  // Runs a round when one is due and nobody else is at it. Never fails. False: the hub is older than what was needed.
  refresh(need: Need): Promise<boolean>;
  // Puts what GitHub decided onto the board. It compares all of it each time, so one that was missed comes with the next.
  settle(): Promise<void>;
  // For a session that waits: also moves this clone's main folder along. A command that only looks changes no files.
  current(need: Need): Promise<void>;
  freshness(): Result<Freshness>;
  // The number of the newest event of this project.
  news(): number;
  close(): void;
}

export interface UpkeepPorts extends RoundPorts {
  follow(hub: Hub, main: { name: string; tip: string }): Promise<void>;
  pause(ms: number): Promise<void>;
  // Puts what GitHub decided about the board's PRs onto the board. Without the lease of a round, because it takes as long as
  // the remote does.
  settle(hub: Hub, at: number): Promise<void | string>;
  // Starts a process that does it. Whoever found the news goes on.
  settleSoon(): void;
  // Starts whoever sends what this computer still has to send, unless somebody does already.
  sendWhatIsLeft(hub: Hub): void;
}

export type OpenUpkeep = (projectDir: string, runner: Runner, network: AsyncRunner, now?: () => number) => Result<Upkeep>;

export const openUpkeep: OpenUpkeep = (projectDir, runner, network, now = Date.now) => {
  const git = gitAt(projectDir, runner);
  const common = gitCommonDir(git);
  if (!common.ok) return common;
  const origin = git.out(["remote", "get-url", "origin"]);
  if (!origin.ok) return { ok: false, reason: NO_ORIGIN };
  const trees = loadWorkspaces(git);
  const mainDir = (trees.ok && trees.value.find(({ isMain }) => isMain)?.path) || projectDir;
  const hub = openHub();
  if (!hub.ok) return hub;
  const project = bookkeeping.rememberClone(hub.value, { commonDir: common.value, mainDir, origin: origin.value });
  if (!project.ok) {
    hub.value.close();
    return project;
  }
  bookkeeping.pruneEvents(hub.value, now());
  bookkeeping.pruneInstructions(hub.value, now());
  forgetOldListeners(hub.value, now());
  return { ok: true, value: upkeepOn(hub.value, project.value, gitPorts(hub.value, project.value, { commonDir: common.value, cwd: mainDir, runner, network }, now)) };
};

function gitPorts(hub: Hub, project: string, clone: Clone, now: () => number): UpkeepPorts {
  const { cwd, runner, network } = clone;
  const git = gitAt(cwd, runner);
  const port = gitRecordPort(git);
  if (!port) throw Error("no origin");
  // Those that lanes are merged into may be open in no folder.
  const branches = () => {
    const trees = loadWorkspaces(git), record = confirmedRecord(hub, project);
    return [...new Set([...trees.ok ? trees.value.flatMap(({ branch }) => branch ?? []) : [], ...record.ok ? sharedBranches(record.value) : []])];
  };
  return {
    now,
    history: gitHistory(git, port),
    pause: (ms) => Bun.sleep(ms),
    async settle(hub, at) {
      const main = storedMain(hub, project), lists = storedLists(hub, project), record = confirmedRecord(hub, project);
      if (!main.ok || !main.value || !lists.ok || !record.ok) return "incomplete published board";
      await recordSeenPrs(cwd, runner, record.value, toPrRows(lists.value.open, lists.value.recent), main.value.name);
      return settlePublished(hub, project, clone, port, main.value, at, now);
    },
    settleSoon: () => void startLook(cwd, { settle: true }),
    sendWhatIsLeft: (hub) => sendWhatIsLeft(hub, project, clone.commonDir, now()),
    pulls: { lists: () => fetchPrLists(cwd, network, undefined, true), observe: (numbers) => observePrs(network, cwd, numbers) },
    async remote(known) {
      const began = new Date(now());
      const cloud = cloudBranches(hub, project);
      // Without them a worker that pushed would look as if it never came.
      if (!cloud.ok) return cloud;
      const state = await readRemote({ cwd, git, network }, { folders: branches(), cloud: cloud.value }, known);
      if (state.ok && state.value.tracked) recordReadPortOn(git, port).markFetched(began);
      return state;
    },
    follow: (hub, main) => followMain(hub, project, clone, main),
  };
}

export function upkeepOn(hub: Hub, project: string, ports: UpkeepPorts): Upkeep {
  const holder = processHolder(process.pid);
  const freshness = () => freshnessOf(hub, project);
  // Main as this clone's folder last followed it. Another session's round moves main without telling this clone.
  let followed: { tip: string | undefined; at: number } = { tip: undefined, at: 0 };
  async function refresh(need: Need): Promise<boolean> {
    const before = freshness();
    const newEnough = await rounds(need);
    const now = freshness();
    if (need.writes !== false && before.ok && now.ok && isSettleable(now.value) && now.value.pulls > before.value.pulls) ports.settleSoon();
    if (need.writes !== false) ports.sendWhatIsLeft(hub);
    return newEnough;
  }
  async function settle(): Promise<void> {
    const seen = freshness();
    if (!seen.ok || !isSettleable(seen.value)) return;
    const at = seen.value.pulls;
    const reason = await ports.settle(hub, at).catch(() => "release observation failed");
    change(hub, db => {
      db.run("UPDATE synced SET release_problem = ? WHERE project = ? AND prs_at = ?", [reason ?? null, project, at]);
      return { ok: true, value: undefined, events: "bookkeeping" };
    });
  }
  async function rounds({ every, after, pulls = PULLS_EVERY_MS, patience = 0 }: Need): Promise<boolean> {
    const began = ports.now();
    const newEnough = ({ record, claims }: Freshness) => record > 0 && claims > 0 && (after === undefined ? Math.min(record, claims) >= began - every : Math.min(record, claims) > after);
    for (let done = 0; ;) {
      const seen = freshness();
      if (!seen.ok) return false;
      const { tried, problem, record, claims } = seen.value;
      const due = roundDue({ now: ports.now(), every, tried, problem: !!problem, read: Math.min(record, claims), ...(after !== undefined && { after }) });
      if (!due || done === ROUNDS_FOR_ONE_NEED || (done > 0 && newEnough(seen.value))) return newEnough(seen.value);
      if (await oneRound(hub, project, holder, ports, pulls)) done++;
      else if (ports.now() - began >= patience) return newEnough(seen.value);
      else await ports.pause(LOOK_AGAIN_MS);
    }
  }
  return {
    hub, project, freshness, refresh, settle,
    news() {
      const newest = newestEvent(hub, project);
      return newest.ok ? newest.value : 0;
    },
    async current(need) {
      await refresh(need);
      const main = storedMain(hub, project);
      const tip = main.ok ? main.value?.tip : undefined;
      if (!main.ok || !main.value || (tip === followed.tip && ports.now() - followed.at < need.every)) return;
      followed = { tip, at: ports.now() };
      await ports.follow(hub, main.value);
    },
    close: () => hub.close(),
  };
}

// Never by old answers.
const isSettleable = ({ problem, pullsProblem, pulls }: Freshness) => !problem && !pullsProblem && pulls > 0;

// False: somebody else is at it.
async function oneRound(hub: Hub, project: string, holder: string, ports: RoundPorts, pullsEvery: number): Promise<boolean> {
  const at = ports.now();
  // One whose process was killed keeps nobody waiting.
  const lease = bookkeeping.takeLease(hub, `sync ${project}`, holder, at, LEASE_MS, processGone);
  if (!lease.ok || !lease.value) return !lease.ok;
  try {
    const problem = await runRound(hub, project, lease.value, ports, pullsEvery).catch((error: unknown) => (error instanceof Error ? error.message : String(error)));
    if (problem !== LEASE_LOST) bookkeeping.markTried(hub, project, at, problem);
  } finally {
    bookkeeping.giveBackLease(hub, lease.value);
  }
  return true;
}

interface Row {
  tried: number | null;
  problem: string | null;
  since: number | null;
  record: number | null;
  claims: number | null;
  pulls: number | null;
  pullsProblem: string | null;
  releaseProblem: string | null;
}

export function freshnessOf(hub: Hub, project: string): Result<Freshness> {
  const found = read(hub, (db) => db.query<Row, [string]>(`SELECT tried_at AS tried, problem, problem_since AS since, record_at AS record,
    claims_at AS claims, prs_at AS pulls, prs_problem AS pullsProblem, release_problem AS releaseProblem FROM synced WHERE project = ?`).get(project));
  if (!found.ok) return found;
  const { tried, problem, since, record, claims, pulls, pullsProblem, releaseProblem } = found.value ?? {};
  return { ok: true, value: { ...(tried && { tried }), ...(problem && { problem: { text: problem, since: since ?? 0 } }), record: record ?? 0, claims: claims ?? 0, pulls: pulls ?? 0, ...(pullsProblem && { pullsProblem }), ...(releaseProblem && { releaseProblem }) } };
}
