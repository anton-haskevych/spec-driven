import { join } from "node:path";
import { confirmedCoordinator, serveCoordinator } from "../../crew/coordinator-process";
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
  if (path && grant) {
    const parent = await confirmedCoordinator(dir, pkg);
    if (parent?.pid === process.ppid && parent.nonce === nonce)
      await scheduledTick(pkg, path, grant, () => process.ppid === parent.pid, check === "remote", trigger === "capacity", trigger === "timer" || check === "remote");
  } else if (!path) {
    await serveCoordinator(dir, pkg, nonce, (current, listen) => coordinate(dir, revision, current, async target => {
      const child = Bun.spawn([process.execPath, import.meta.path, nonce, revision, target.path, target.grant, target.remote ? "remote" : "local", target.trigger],
        { stdin: "ignore", stdout: "ignore", stderr: "ignore", timeout: 120000, detached: true });
      await child.exited;
    }, { subscribe, listen }));
  }
}
