import { join } from "node:path";
import { readdirSync } from "node:fs";
import { readIfPresent } from "../claims/atomic-file";
import { activeGrant, storedGrant, witnessed } from "./run-authority";
import { machineIndex } from "./machine-index";
import { SPEC_RUN_FILE } from "./run-state";

interface Target { path: string; grant: string }
function targets(directory: string, revision: string) {
  const index = machineIndex(directory);
  if (!index) return [];
  return index.repositories.flatMap(repository => {
    const folder = join(repository, "spec-board", "crew");
    const rows: Target[] = [];
    try {
      for (const name of readdirSync(folder)) {
        if (!SPEC_RUN_FILE.test(name)) continue;
        const path = join(folder, name);
        const text = readIfPresent(path);
        const saved = text && storedGrant(text);
        if (!saved || !text || saved.binding.revision !== revision || !witnessed(path, text)) continue;
        if (activeGrant(text, { ...saved.binding, repository, machine: index.machine, epoch: index.epoch }))
          rows.push({ path, grant: saved.id });
      }
    } catch { return []; }
    return rows;
  });
}

export async function coordinate(directory: string, revision: string, current: () => boolean,
  launch: (target: Target) => Promise<void>) {
  const running = new Map<string, Promise<void>>();
  const due = new Map<string, number>();
  let idle = performance.now();
  while (current()) {
    const work = targets(directory, revision);
    const now = performance.now();
    if (work.length || running.size) idle = now;
    else if (now - idle > 1500) break;
    for (const target of work) {
      if (running.has(target.path) || (due.get(target.grant) ?? 0) > now) continue;
      due.set(target.grant, now + 20000);
      const pass = launch(target).catch(() => undefined).finally(() => running.delete(target.path));
      running.set(target.path, pass);
    }
    await Bun.sleep(500);
  }
  await Promise.allSettled(running.values());
}
