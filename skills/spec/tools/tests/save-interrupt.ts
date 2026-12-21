import { appendFileSync, existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { systemRunner } from "../core/run";

// Preloaded only in the disposable author processes. Exit after the real push,
// skipping the dispatcher's finally as a process interruption would.
const run = systemRunner.run;
const root = process.env.HOME!;
systemRunner.run = (argv, opts) => {
  if (argv[0] !== "git" || argv[1] !== "push") return run(argv, opts);
  appendFileSync(join(root, "pushes"), argv.at(-1) + "\n");
  if (!process.env.INTERRUPT_SAVE) return run(argv, opts);
  writeFileSync(join(root, "ready"), "");
  const deadline = Date.now() + 10000;
  while (!existsSync(join(root, "continue")) && Date.now() < deadline) Bun.sleepSync(10);
  const result = run(argv, opts);
  if (!result.code) process.exit(86);
  return result;
};
