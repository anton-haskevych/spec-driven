import { writeFileSync } from "node:fs";
import { checkLocal } from "./debt-check";

// Run inside the shimmed test process. Bun.spawnSync can inherit the original
// environment even after a PATH assignment in the parent.
const start = performance.now();
const { paths, errors, inputs } = checkLocal(process.cwd());
console.log(`Test debt vs lock (${paths ? paths.length + " affected" : "full"}): ${Math.round(performance.now() - start)}ms`);
if (errors.length) {
  console.error(errors.join("\n"));
  process.exit(1);
}

// Capture the pre-test inputs privately. Only the parent knows whether both
// the tests and the Git tripwire passed.
if (process.env.SPEC_FEEDBACK_INPUTS) {
  try {
    writeFileSync(process.env.SPEC_FEEDBACK_INPUTS, JSON.stringify(inputs), { flag: "wx" });
  } catch {
    console.warn("Agent feedback snapshot unavailable.");
  }
}
