import { join } from "node:path";
import { confirmedCoordinator, serveCoordinator, supervise } from "../../crew/coordinator-process";
import { coordinate } from "../../crew/coordinator";
import { machineDirectory } from "../../crew/machine-index";
import { inspectCandidate } from "../../runtime/codex/candidate";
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
    await serveCoordinator(dir, pkg, nonce, (current, listen, drain) => coordinate(dir, revision, current, async target => {
      const child = Bun.spawn([process.execPath, import.meta.path, nonce, revision, target.path, target.grant, target.remote ? "remote" : "local", target.trigger],
        { stdin: "ignore", stdout: "ignore", stderr: "ignore", timeout: 120000, detached: true });
      await child.exited;
    }, { subscribe, listen, drain }));
  } else if (path && grant) {
    const parent = await confirmedCoordinator(dir, pkg);
    if (parent?.pid === process.ppid && parent.nonce === nonce)
      await scheduledTick(pkg, path, grant, () => process.ppid === parent.pid, { remote: check === "remote", trigger });
  }
}
