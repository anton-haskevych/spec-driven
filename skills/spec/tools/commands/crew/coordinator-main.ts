import { join } from "node:path";
import { confirmedCoordinator, serveCoordinator, supervise } from "../../crew/coordinator-process";
import { coordinate } from "../../crew/coordinator";
import { machineDirectory } from "../../crew/machine-index";
import { inspectCandidate } from "../../runtime/codex/candidate";
import { runCoordinator, tickOnce } from "./background-ticks";
import { subscribe } from "./coordinator-signals";
import { scheduledTick } from "./scheduled-tick";

const assets = inspectCandidate(join(import.meta.dir, "../../../../.."));
const [, , nonce, revision, path, grant, check, trigger] = Bun.argv;
const dir = machineDirectory();
if (nonce === "--coordinate" && revision) {
  await runCoordinator(JSON.parse(revision));
  // A crew it still watched has nobody to report to.
  process.exit();
} else if (nonce === "--tick" && revision && path) {
  console.log(await tickOnce(revision, path));
} else if (assets.ok && nonce && assets.value.revision === revision) {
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
      const child = Bun.spawn([process.execPath, import.meta.path, nonce, revision, target.path, target.grant, target.timer ? "timer" : "hint", target.trigger],
        { stdin: "ignore", stdout: "pipe", stderr: "ignore", timeout: 120000, detached: true });
      const [code, output] = await Promise.all([child.exited, new Response(child.stdout).text()]);
      if (!code && output) return JSON.parse(output);
    }, { subscribe, listen, drain }));
  } else if (path && grant) {
    const parent = await confirmedCoordinator(dir, pkg);
    if (parent?.pid === process.ppid && parent.nonce === nonce)
      console.log(JSON.stringify(await scheduledTick(pkg, path, grant, () => process.ppid === parent.pid, { timer: check === "timer", trigger }) ?? null));
  }
}
