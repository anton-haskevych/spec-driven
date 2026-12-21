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
  spec?: string;
  home?: string;
}

interface Listeners {
  subscribe(target: Target, hint: (kind: Recheck) => void): { ready?: Promise<void>; dispose(): void };
  drain?(idle: () => boolean): boolean;
  listen?(receive: (hint: Hint) => void): void;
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
        if (name === (spec ? "run-" + spec + ".md" : "run.md")) rows.push({ path, grant: saved.id, binding: saved.binding, home: index.claudeHome,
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
  ids: string;
  dispose(): void;
  pending?: Recheck;
  local: number;
  remote: number;
}

function monitor(target: Target, listeners?: Listeners): Monitor {
  const row: Monitor = { ids: JSON.stringify(target.ids), local: 0, remote: 0, dispose() {} };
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

export interface Check extends Target { remote: boolean; trigger: Recheck | "timer" }

export async function coordinate(directory: string, revision: string, current: () => boolean,
  launch: (target: Check) => Promise<void>, listeners?: Listeners) {
  const running = new Map<string, Promise<void>>();
  const monitors = new Map<string, Monitor>();
  listeners?.listen?.(({ grant, kind }) => {
    const row = monitors.get(grant);
    if (row && row.pending !== "capacity") row.pending = kind;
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
        if (work.some(t => t.grant === grant && JSON.stringify(t.ids) === row.ids)) continue;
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
        const remote = row.remote <= now;
        const trigger = row.pending ?? "timer";
        row.pending = undefined;
        if (row.local <= now) row.local = now + 20000;
        if (remote) row.remote = now + 60000;
        const pass = launch({ ...target, remote, trigger }).catch(() => undefined).finally(() => running.delete(target.path));
        running.set(target.path, pass);
      }
      await Bun.sleep(500);
    }
  } finally {
    for (const row of monitors.values()) row.dispose();
    await Promise.allSettled(running.values());
  }
}
