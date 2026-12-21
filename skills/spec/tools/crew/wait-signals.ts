import { watch, type FSWatcher } from "node:fs";
import { join } from "node:path";
import { specRoots } from "../core/spec-folders";
import { readReservations } from "./machine-participants";
import { reservationOf } from "./reservations-document";
import { stateDirIn } from "../core/git";
import type { Subscribe } from "./wait-loop";

type Listener = (name: string | null) => void;
const directories = new Map<string, { watcher: FSWatcher; listeners: Set<Listener> }>();

function listen(path: string, listener: Listener) {
  let group = directories.get(path);
  if (!group) {
    const listeners = new Set<Listener>();
    const watcher = watch(path, { persistent: false }, (_, name) => {
      for (const receive of listeners) receive(name);
    });
    watcher.on("error", () => watcher.close());
    watcher.on("close", () => {
      if (directories.get(path)?.watcher === watcher) directories.delete(path);
    });
    group = { watcher, listeners };
    directories.set(path, group);
  }
  group.listeners.add(listener);
  return () => {
    group.listeners.delete(listener);
    if (!group.listeners.size && directories.get(path) === group) {
      directories.delete(path);
      group.watcher.close();
    }
  };
}

export function watchDirectories(paths: string[], accept: (name: string | null) => boolean, wake: () => void) {
  const close: Array<() => void> = [];
  for (const path of new Set(paths)) {
    try { close.push(listen(path, name => { if (accept(name)) wake(); })); }
    catch { /* A missing parent is covered by timed observations. */ }
  }
  return () => close.forEach(stop => stop());
}

function handoffDirectories(repository: string, run: string, specs: Set<string>) {
  const paths: string[] = [];
  try {
    for (const row of readReservations(repository) ?? []) {
      const assignment = reservationOf(row);
      if (assignment.run !== run || !specs.has(assignment.target.spec)) continue;
      for (const dir of specRoots(assignment.cwd)) {
        const folder = join(assignment.cwd, dir, assignment.target.spec);
        paths.push(folder, join(folder, "in-flight"));
      }
    }
  } catch { /* A later local sample verifies a replaced checkout. */ }
  return paths;
}

export function repositorySignals(repository: string, run: string, specs: Set<string>): Subscribe {
  const root = stateDirIn(repository);
  return wake => {
    const close = [
      watchDirectories(handoffDirectories(repository, run, specs), name => !name || name === "in-flight" || name.endsWith(".md"), wake),
      watchDirectories([root], name => !name || name.startsWith("workspace.legacy-") || name === "outbox" || name === "claims", wake),
      watchDirectories([join(root, "crew")], name => !name || name === run || name === "reservations.json", wake),
      watchDirectories([join(root, "claims")], name => !name || (name.endsWith(".json") && specs.has(name.split("#")[0]!)), wake),
      watchDirectories([join(root, "outbox"), join(repository, "refs/spec-board-remote")], () => true, wake),
    ];
    return () => close.forEach(stop => stop());
  };
}
