import { gitAt, gitCommonDir } from "../core/git";
import type { Result } from "../core/result";
import type { AsyncRunner, Runner } from "../core/run";
import { bookkeeping } from "../hub/change";
import { newestEvent } from "../hub/events";
import { LEASE_LOST } from "../hub/lease";
import { openHub, read, type Hub } from "../hub/open";
import { observePrs } from "../pr/observe";
import { gitHistory } from "../record/git-history";
import { gitRecordPort } from "../record/ref";
import { recordReadPortOn } from "../record/read";
import { loadWorkspaces } from "../workspaces/list";
import { readRemote } from "./fetch";
import { followMain, type Clone } from "./main-folder";
import { runRound, type RoundPorts } from "./round";
import { roundDue } from "./rules";
import { storedMain } from "./tips";

// A little longer than its three calls to the remote can take, so it needs no renewal. Whoever comes later than that
// finds another epoch and stores nothing.
const LEASE_MS = 45_000;

export const NO_ORIGIN = "this project has no origin";

export interface Freshness {
  // When the last round began and what went wrong, since when.
  tried?: number;
  problem?: { text: string; since: number };
  // When each part was read. 0: never.
  record: number;
  claims: number;
  pulls: number;
}

export interface Upkeep {
  hub: Hub;
  project: string;
  // Runs a round when one is due and nobody else is at it. Never fails: `freshness` says how it went.
  current(need: { every: number; after?: number }): Promise<void>;
  freshness(): Result<Freshness>;
  // The number of the newest event of this project.
  news(): number;
  close(): void;
}

export interface UpkeepPorts extends RoundPorts {
  follow(hub: Hub, main: { name: string; tip: string }): Promise<void>;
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
  return { ok: true, value: upkeepOn(hub.value, project.value, gitPorts(project.value, { commonDir: common.value, cwd: mainDir, runner, network }, now)) };
};

function gitPorts(project: string, clone: Clone, now: () => number): UpkeepPorts {
  const { cwd, runner, network } = clone;
  const git = gitAt(cwd, runner);
  const port = gitRecordPort(git);
  if (!port) throw Error("no origin");
  const branches = () => {
    const trees = loadWorkspaces(git);
    return trees.ok ? trees.value.flatMap(({ branch, isMain }) => (branch && !isMain ? [branch] : [])) : [];
  };
  return {
    now,
    history: gitHistory(git, port),
    pulls: (numbers) => observePrs(network, cwd, numbers),
    async remote(known) {
      const began = new Date(now());
      const state = await readRemote({ cwd, git, network }, branches(), known);
      if (state.ok) recordReadPortOn(git, port).markFetched(began);
      return state;
    },
    follow: (hub, main) => followMain(hub, project, clone, main),
  };
}

export function upkeepOn(hub: Hub, project: string, ports: UpkeepPorts): Upkeep {
  const holder = crypto.randomUUID();
  const freshness = () => freshnessOf(hub, project);
  // Main as this clone's folder last followed it. Another session's round moves main without telling this clone.
  let followed: { tip: string | undefined; at: number } = { tip: undefined, at: 0 };
  return {
    hub, project, freshness,
    news() {
      const newest = newestEvent(hub, project);
      return newest.ok ? newest.value : 0;
    },
    async current({ every, after }) {
      const seen = freshness();
      if (!seen.ok) return;
      const { tried, problem, record, claims } = seen.value;
      if (roundDue({ now: ports.now(), every, tried, problem: !!problem, read: Math.min(record, claims), ...(after !== undefined && { after }) }))
        await oneRound(hub, project, holder, ports);
      const main = storedMain(hub, project);
      const tip = main.ok ? main.value?.tip : undefined;
      if (!main.ok || !main.value || (tip === followed.tip && ports.now() - followed.at < every)) return;
      followed = { tip, at: ports.now() };
      await ports.follow(hub, main.value);
    },
    close: () => hub.close(),
  };
}

async function oneRound(hub: Hub, project: string, holder: string, ports: RoundPorts): Promise<void> {
  const at = ports.now();
  const lease = bookkeeping.takeLease(hub, `sync ${project}`, holder, at, LEASE_MS);
  if (!lease.ok || !lease.value) return;
  try {
    const problem = await runRound(hub, project, lease.value, ports).catch((error: unknown) => (error instanceof Error ? error.message : String(error)));
    if (problem !== LEASE_LOST) bookkeeping.markTried(hub, project, at, problem);
  } finally {
    bookkeeping.giveBackLease(hub, lease.value);
  }
}

interface Row {
  tried: number | null;
  problem: string | null;
  since: number | null;
  record: number | null;
  claims: number | null;
  pulls: number | null;
}

function freshnessOf(hub: Hub, project: string): Result<Freshness> {
  const found = read(hub, (db) => db.query<Row, [string]>(`SELECT tried_at AS tried, problem, problem_since AS since, record_at AS record,
    claims_at AS claims, prs_at AS pulls FROM synced WHERE project = ?`).get(project));
  if (!found.ok) return found;
  const { tried, problem, since, record, claims, pulls } = found.value ?? {};
  return { ok: true, value: { ...(tried && { tried }), ...(problem && { problem: { text: problem, since: since ?? 0 } }), record: record ?? 0, claims: claims ?? 0, pulls: pulls ?? 0 } };
}
