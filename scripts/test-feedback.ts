import { isDeepStrictEqual } from "node:util";
import { join } from "node:path";
import { selectFeedback } from "../skills/spec/tools/tests/real-git/feedback";
import { lastPass, rememberPass, snapshot } from "../skills/spec/tools/tests/real-git/test-inputs";

const root = join(import.meta.dir, "..");
const current = snapshot(root);
const baseline = lastPass(root);
const plan = selectFeedback(root, baseline?.inputs, current);
const owed = [...new Set([...(baseline?.owed ?? []), ...(plan.git ?? [])])].filter(name => Object.hasOwn(current, name)).sort();
console.log("Static import feedback only. Full test:fast and pre-PR bun test are still required.");
console.log("Real Git impact history (existing files, coverage unverified)", owed.length, owed.join(" "));
if ("reason" in plan) {
  console.log(plan.reason + ". No tests run.");
  process.exit(plan.reason === "No changed inputs" ? 0 : 2);
}

const show = (label: string, names: string[]) => console.log(label, names.length, names.join(" "));
show("Changed", plan.changed);
show("Fast selection", plan.selected);
if (plan.unknown.length) show("Incomplete scope (runtime loads, subprocesses, unresolved inputs or guard changes)", plan.unknown);
if (plan.untested.length) show("No known tests", plan.untested);
if (plan.deferred.length) show("Deferred fast", plan.deferred);
if (!plan.selected.length) {
  console.log("No affected fast tests. Baseline unchanged.");
  process.exit(2);
}

const run = Bun.spawnSync([process.execPath, "run", "test:fast", ...plan.selected.map(name => "./" + name)], {
  cwd: root, stdio: ["inherit", "inherit", "inherit"],
});
if (run.exitCode !== 0) process.exit(run.exitCode ?? 1);
if (plan.unknown.length || plan.deferred.length || plan.untested.length || !isDeepStrictEqual(snapshot(root), current)) {
  console.log("Partial selection or concurrent edits. Baseline unchanged.");
  process.exit(2);
}
rememberPass(root, current, plan.git);
