import { guardedWrite } from "../../runtime/write-guard";
import { workerTurn } from "./worker-turn";
import { openCrews } from "./open-crews";
import { executionDeps } from "./runtime";
import { runCoordinator, tickOnce } from "./background-ticks";

// The coordinator's process, and one tick of a crew in a process of its own.
const [, , mode, ...given] = Bun.argv;
if (mode === "--coordinate" && given[0]) {
  await runCoordinator(JSON.parse(given[0]));
  // A crew it still watched has nobody to report to.
  process.exit();
} else if (mode === "--tick" && given[0] && given[1]) {
  console.log(await tickOnce(given[0], given[1]));
}

if (mode === "--carry") {
  const root = process.cwd(), deps = executionDeps();
  const answer = await guardedWrite(() => openCrews(root, deps, undefined, crews => workerTurn(root, crews, deps, given)));
  const result = answer.ok ? answer.value?.ran ?? { kind: "busy" } : { kind: "failed", reason: answer.reason };
  console.log(JSON.stringify({ kind: result.kind, ...("reason" in result && { reason: result.reason }) }));
}
