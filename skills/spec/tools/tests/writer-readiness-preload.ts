import { writeSync } from "node:fs";
import { systemAsyncRunner, systemRunner } from "../core/run";
import { asyncStubRunner, stubRunner } from "./stub-runner";

const sync = stubRunner([]);
const asyncRunner = asyncStubRunner([]);
let spawns = 0;

function rejectSpawn(): never {
  spawns++;
  throw Error("Unexpected subprocess during writer readiness check");
}

Bun.spawn = rejectSpawn;
Bun.spawnSync = rejectSpawn;
systemRunner.run = sync.run;
systemAsyncRunner.run = asyncRunner.run;
if (Bun.spawn !== rejectSpawn || Bun.spawnSync !== rejectSpawn
  || systemRunner.run !== sync.run || systemAsyncRunner.run !== asyncRunner.run) {
  throw Error("Writer readiness guards unavailable");
}

// Discovery converts runner errors to an unavailable report, so verify the calls in the parent.
process.on("exit", () => {
  const trace = { sync: sync.calls, async: asyncRunner.calls, spawns };
  writeSync(2, "writer-readiness " + JSON.stringify(trace) + "\n");
});
