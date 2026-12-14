import assert from "node:assert/strict";
import { appendFileSync, existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { systemRunner } from "../core/run";
import { runManagedInvocation } from "../runtime/codex/managed-invocation";

assert(process.env.GIT_ALLOW_PROTOCOL === "file" && process.env.GIT_CONFIG_GLOBAL === "/dev/null");
const [, , action, stop, log] = process.argv;
assert((action === "handoff" || action === "confirm-handoff") && log);
const state = join(process.cwd(), ".git/spec-board");
const original = systemRunner.run.bind(systemRunner);
let interrupted = false;
systemRunner.run = (argv, options) => {
  if (argv[0] === "git" && argv[1] === "push") appendFileSync(log, argv.join(" ") + "\n");
  if (stop === "interrupt" && !interrupted && argv[0] === "git" && !existsSync(join(state, "workspace.lock"))
    && readdirSync(state).some(name => name.endsWith(".handoff"))) {
    interrupted = true;
    return { code: 1, stdout: "", stderr: "interrupted after marker" };
  }
  return original(argv, options);
};
const result = await runManagedInvocation({ action, spec: "alpha", phase: "1" });
assert.equal(interrupted, stop === "interrupt");
console.log(JSON.stringify(result));
