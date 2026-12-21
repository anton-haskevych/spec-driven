import { join } from "node:path";
import { serveCoordinator } from "../../crew/coordinator-process";
import { machineDirectory } from "../../crew/machine-index";
import { inspectCandidate } from "../../runtime/codex/candidate";

const assets = inspectCandidate(join(import.meta.dir, "../../../../.."));
const [, , nonce, revision] = Bun.argv;
if (assets.ok && nonce && assets.value.revision === revision) {
  await serveCoordinator(machineDirectory(), assets.value, nonce, async () => { await Bun.sleep(1200); });
}
