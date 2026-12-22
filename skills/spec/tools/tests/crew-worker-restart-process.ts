import { writeFileSync } from "node:fs";
import { interruptPreparation } from "./crew-preparation";
import { realpathSync } from "node:fs";
import { join } from "node:path";
import { stopUnsentLaunches } from "./crew-unsent";
import { workerPassFixture } from "./crew-worker-lifecycle-fixture";
import { gitStub } from "./stub-runner";

const root = realpathSync(process.argv[2]!);
const unused = () => { throw Error("unexpected fixture write"); };
const f = workerPassFixture({ root, write: unused, spec: unused, cleanup: unused },
  { projectDir: "/work", common: root, runner: gitStub({ commonDir: root }) });
await f.approve();
const result = await f.pass();
if (!result.ok || result.value.kind !== "wait") throw Error("missing confirmed worker");
writeFileSync(1, f.state.question);
await stopUnsentLaunches(join(root, "unsent"));
await interruptPreparation(root);
