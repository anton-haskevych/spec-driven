import { monitorHealth, type Observation } from "./monitor-status";
import { handledChanges } from "./wait-state";
import { capacityTurns, recheckOffers } from "./slot-recheck";
import { join } from "node:path";
import { existsSync, readdirSync } from "node:fs";
import { readIfPresent } from "../claims/atomic-file";
import { activeGrant, storedGrant, witnessed } from "./run-authority";
import { machineIndex, reconcileEnrollment } from "./machine-index";
import type { Hint, Recheck } from "./coordinator-process";
import { parseRunFile, SPEC_RUN_FILE } from "./run-state";
import type { Binding } from "./run-authority";

export interface Target {
  path: string;
  grant: string;
  binding: Binding;
  ids: string[];
  membership: string;
  scope: string[];
  spec?: string;
  home?: string;
}

interface Listeners {
  subscribe(target: Target, hint: (kind: Recheck) => void): { ready?: Promise<void>; dispose(): void };
  drain?(idle: () => boolean): boolean;
  listen?(receive: (hint: Hint) => void, report: (grant: string) => string | undefined): void;
}

function targets(directory: string, revision: string) {
  if (!reconcileEnrollment(directory)) return;
  const index = machineIndex(directory);
  if (!index) return existsSync(join(directory, "crew-members.json")) ? undefined : [];
  let unavailable = false;
  const work = index.repositories.flatMap(repository => {
    const folder = join(repository, "spec-board", "crew");
    const rows: Target[] = [];
    try {
      for (const name of readdirSync(folder)) {
        if (name !== "run.md" && !SPEC_RUN_FILE.test(name)) continue;
        const path = join(folder, name);
        const text = readIfPresent(path);
        const saved = text && storedGrant(text);
        if (!saved || !text || saved.binding.revision !== revision || !witnessed(path, text)) continue;
        if (!activeGrant(text, { ...saved.binding, repository, machine: index.machine, epoch: index.epoch })) continue;
        const { spec, launched } = parseRunFile(text);
        if (name === (spec ? "run-" + spec + ".md" : "run.md")) rows.push({ path, membership: index.revision, grant: saved.id, binding: saved.binding, home: index.claudeHome,
          scope: spec ? [spec] : [...handledChanges(text, saved.binding.generation).keys()].filter(key => key.startsWith("watch ")),
          ids: launched.map(row => row.id), spec });
      }
    } catch (error) {
      if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) unavailable = true;
    }
    return rows;
  });
  return work.length || !unavailable ? work : undefined;
}

interface Monitor {
  offer?: string;
  starting?: boolean;
  busy?: boolean;
  identity: string;
  health: ReturnType<typeof monitorHealth>;
  dispose(): void;
  pending?: Recheck;
  local: number;
  remote: number;
}

const identity = (t: Target) => JSON.stringify([t.membership, t.binding, t.path, t.ids, t.scope]);

function monitor(target: Target, listeners?: Listeners): Monitor {
  const row: Monitor = { identity: identity(target), health: monitorHealth(), local: 0, remote: 0, dispose() {} };
  if (listeners) {
    const source = listeners.subscribe(target, kind => {
      if (row.pending !== "capacity") row.pending = kind;
    });
    row.dispose = source.dispose;
    if (source.ready) {
      row.starting = true;
      void source.ready.finally(() => { row.starting = false; });
    }
  }
  return row;
}

export interface Check extends Target { local: boolean; remote: boolean; trigger: Recheck | "timer" }

type Launch = (target: Check) => Promise<void | Observation>;

async function dispatch(row: Monitor, target: Target, now: number, launch: Launch) {
  const local = row.local <= now;
  const remote = row.remote <= now;
  const trigger = row.pending ?? "timer";
  row.pending = undefined;
  if (local) row.local = now + 20000;
  if (remote) row.remote = now + 60000;
  row.busy = true;
  const result = await launch({ ...target, local, remote, trigger }).catch(() => undefined);
  row.health.record(result || undefined, performance.now());
  row.busy = false;
}

export async function coordinate(directory: string, revision: string, current: () => boolean,
  launch: Launch, listeners?: Listeners) {
  const running = new Map<string, Promise<void>>();
  const monitors = new Map<string, Monitor>();
  listeners?.listen?.(({ grant, kind }) => {
    const row = monitors.get(grant);
    if (row && row.pending !== "capacity") row.pending = kind;
  }, grant => {
    const row = monitors.get(grant);
    return row?.health.line(performance.now(), row.local, row.remote, !!row.busy);
  });
  let idle = performance.now();
  let capacity = 0;

  let turns: ReturnType<typeof capacityTurns> = new Map();
  try {
    while (current()) {
      const work = targets(directory, revision);
      if (!work) throw Error("Cannot reconcile crew enrollment");
      const now = performance.now();
      if (now >= capacity) {
        recheckOffers(directory);
        try { turns = capacityTurns(directory); }
        catch { turns.clear(); }
        capacity = now + 2000;
      }
      for (const [grant, row] of monitors) {
        if (work.some(t => t.grant === grant && identity(t) === row.identity)) continue;
        row.dispose();
        monitors.delete(grant);
      }
      if (work.length || running.size) idle = now;
      else if (now - idle > 1500 && (!listeners?.drain || listeners.drain(() => targets(directory, revision)?.length === 0))) break;
      for (const target of work) {
        const row = monitors.get(target.grant) ?? monitor(target, listeners);
        monitors.set(target.grant, row);
        const waiter = turns.get(target.grant);
        const offer = waiter?.offer?.id;
        if (waiter && (row.local <= now || (offer && offer !== row.offer))) row.pending = "capacity";
        row.offer = offer;
        if (row.starting || running.has(target.path) || (!row.pending && row.local > now && row.remote > now)) continue;
        const pass = dispatch(row, target, now, launch).finally(() => running.delete(target.path));
        running.set(target.path, pass);
      }
      await Bun.sleep(500);
    }
  } finally {
    for (const row of monitors.values()) row.dispose();
    await Promise.allSettled(running.values());
  }
}
