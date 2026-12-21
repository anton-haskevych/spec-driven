import { join } from "node:path";
import { confirmedCoordinator, serveCoordinator, supervise } from "../../crew/coordinator-process";
import { coordinate } from "../../crew/coordinator";
import { machineDirectory } from "../../crew/machine-index";
import { inspectCandidate } from "../../runtime/codex/candidate";
import { monitorBatch } from "./monitor-batch";
import { subscribe } from "./coordinator-signals";
import { scheduledTick } from "./scheduled-tick";

const assets = inspectCandidate(join(import.meta.dir, "../../../../.."));
const [, , nonce, revision, path, grant, check, trigger] = Bun.argv;
const dir = machineDirectory();
if (assets.ok && nonce && assets.value.revision === revision) {
  const pkg = assets.value;
  if (path === "--supervise") {
    await supervise(dir, pkg, nonce, Number(check), Number(grant));
  } else if (path === "--serve") {
    if (Number(grant) > 0) {
      const watcher = Bun.spawn([process.execPath, import.meta.path, nonce, revision, "--supervise", grant!, String(process.pid)],
        { stdin: "ignore", stdout: "ignore", stderr: "ignore", detached: true });
      watcher.unref();
    }
    const groups = new Map<string, { count: number; ipc: ReturnType<typeof monitorBatch> }>();
    await serveCoordinator(dir, pkg, nonce, (current, listen, drain) => coordinate(dir, revision, current, async target => {
      const { repository, checkout, runtime } = target.binding;
      const key = JSON.stringify([target.membership, repository, checkout, runtime, target.home]);
      const group = groups.get(key) ?? { count: 0, ipc: monitorBatch() };
      groups.set(key, group);
      group.count++;
      // Collect only children already due on this sweep. A lone check needs no IPC.
      await Promise.resolve();
      groups.delete(key);
      const ipc = group.count > 1 ? group.ipc : undefined;
      const child = Bun.spawn([process.execPath, import.meta.path, nonce, revision, target.path, target.grant, target.remote ? "remote" : target.local ? "local" : "hint", target.trigger],
        { ipc, stdin: "ignore", stdout: "pipe", stderr: "ignore", timeout: 120000, detached: true });
      const [code, output] = await Promise.all([child.exited, new Response(child.stdout).text()]);
      if (!code && output) return JSON.parse(output);
    }, { subscribe, listen, drain }));
  } else if (path && grant) {
    try {
      const parent = await confirmedCoordinator(dir, pkg);
      if (parent?.pid === process.ppid && parent.nonce === nonce)
        console.log(JSON.stringify(await scheduledTick(pkg, path, grant, () => process.ppid === parent.pid, { local: check === "local", remote: check === "remote", trigger }) ?? null));
    } finally { if (process.connected) process.disconnect?.(); }
  }
}
