import { AsyncLocalStorage } from "node:async_hooks";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { readIfPresent, removeIfUnchanged } from "../claims/atomic-file";
import { stateDirIn } from "../core/git";
import { systemRunner } from "../core/run";
import { writeAtomically } from "../core/session-state";
import { exitedPreparation, identifyLauncher, retireLauncher } from "./interrupted-launch";
import { scopedLegacyWriter } from "./coordination";

const pass = new AsyncLocalStorage<() => void>();

export function recordPassWriter() {
  pass.getStore()?.();
}

function recover(repository: string, prefix: string) {
  const dir = stateDirIn(repository);
  if (!existsSync(dir)) return;
  for (const name of readdirSync(dir)) {
    if (!name.startsWith(prefix)) continue;
    const file = join(dir, name);
    const saved = readIfPresent(file);
    if (!saved) continue;
    try {
      const { launcher, scope } = JSON.parse(saved);
      if (name !== prefix + launcher.nonce || typeof scope !== "string") continue;
      const current = () => readIfPresent(file) === saved;
      if (retireLauncher(repository, launcher, systemRunner, current, scope ? [scope] : [])
        || (exitedPreparation(repository, launcher, systemRunner) && current()))
        removeIfUnchanged(file, saved);
    } catch { continue; }
  }
}

export function recoverPassWriters(repository: string, run: string) {
  const prefix = "pass-" + Bun.SHA256.hash(run, "hex") + "-";
  recover(repository, prefix);
  return prefix;
}

// A pass can exit with no reservation at all. Keep the exact legacy
// acquisition through each lease suspension, including before placement.
export async function withPassWriters<T>(repository: string, run: string, work: () => Promise<T>) {
  const prefix = recoverPassWriters(repository, run);
  const leases = new Map<string, string>();
  function record() {
    const launcher = identifyLauncher(repository, run, systemRunner);
    if (!launcher) throw Error("Unable to verify scheduling writer");
    const path = stateDirIn(repository, prefix + launcher.nonce);
    const scope = scopedLegacyWriter()?.replace(/^prepare:/, "") ?? "";
    const bytes = JSON.stringify({ launcher, scope });
    writeAtomically(path, bytes);
    leases.set(path, bytes);
  }
  try { return await pass.run(record, work); }
  finally {
    for (const [file, bytes] of leases) {
      const { launcher } = JSON.parse(bytes);
      if (!existsSync(join(stateDirIn(repository), "workspace.legacy-" + launcher.pid + "-" + launcher.nonce)))
        removeIfUnchanged(file, bytes);
    }
  }
}

const foreground = "foreground:preparation";

export function recoverPreparations(repository: string) {
  recoverPassWriters(repository, foreground);
}

export function withPreparationWriter<T>(repository: string, work: () => Promise<T>) {
  return pass.getStore() ? work() : withPassWriters(repository, foreground, work);
}
