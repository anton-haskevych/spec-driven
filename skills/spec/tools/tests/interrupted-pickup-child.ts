import assert from "node:assert/strict";
import { appendFileSync } from "node:fs";
import { systemRunner } from "../core/run";
import { runManagedInvocation } from "../runtime/codex/managed-invocation";

assert(process.env.GIT_ALLOW_PROTOCOL === "file" && process.env.GIT_CONFIG_GLOBAL === "/dev/null");
const [, , mode, log] = process.argv;
assert(log && mode);
const run = systemRunner.run.bind(systemRunner);
systemRunner.run = (argv, options) => {
  if (argv[1] !== "push") return run(argv, options);
  if (argv.includes("--atomic") && mode === "before") process.exit(86);
  appendFileSync(log, argv.join(" ") + "\n");
  const result = run(argv, options);
  if (argv.includes("--atomic") && mode === "after") {
    assert.equal(result.code, 0, result.stderr);
    process.exit(86);
  }
  return result;
};
const result = await runManagedInvocation({
  action: mode === "proposal" ? "handoff" : "confirm-handoff", spec: "alpha", phase: "1",
});
console.log(JSON.stringify(result));
