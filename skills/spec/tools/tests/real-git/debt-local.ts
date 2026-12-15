import { checkLocal } from "./debt-check";

// Run inside the shimmed test process. Bun.spawnSync can inherit the original
// environment even after a PATH assignment in the parent.
const start = performance.now();
const { paths, errors } = checkLocal(process.cwd());
console.log(`Test debt vs lock (${paths ? paths.length + " affected" : "full"}): ${Math.round(performance.now() - start)}ms`);
if (errors.length) {
  console.error(errors.join("\n"));
  process.exit(1);
}
