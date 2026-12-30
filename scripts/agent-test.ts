import { mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { PACKAGE } from "../skills/spec/tools/core/from-source";
import { checked, isolatedRun } from "./agent-test/isolated-run";
import { nextSteps } from "./agent-test/next-steps";
import { restarts } from "./agent-test/restarts";

// Run by hand: bun scripts/agent-test.ts [messages|restarts] [--times 3] [--only <name>] [--model <model>] [--home <folder with a login>]
// Fresh agents follow the committed guides and messages.

const { values, positionals: [part] } = parseArgs({ args: Bun.argv.slice(2), allowPositionals: true, options: {
  times: { type: "string", default: "1" }, only: { type: "string" }, model: { type: "string" }, home: { type: "string" } } });
const folder = realpathSync(mkdtempSync(join(tmpdir(), "agent-test-")));
const commit = checked(["git", "rev-parse", "HEAD"], PACKAGE).trim();
const run = isolatedRun(folder, values.home);
// The crews that print the messages live in this process.
process.env.SPEC_HUB = run.env.SPEC_HUB;
const asked = { times: Number(values.times), ...(values.only && { only: values.only }), ...(values.model && { model: values.model }) };
const outcomes = [...part === "restarts" ? [] : await nextSteps(run, asked), ...part === "messages" ? [] : await restarts(run, asked)];
writeFileSync(join(folder, "outcomes.json"), JSON.stringify(outcomes, null, 2));
for (const { name, mistake } of outcomes) console.log(`${mistake ? "WRONG" : "right"} · ${name}${mistake ? ` · ${mistake}` : ""}`);
const wrong = outcomes.filter(({ mistake }) => mistake).length;
console.log(`${commit} · ${outcomes.length - wrong} of ${outcomes.length} right · answers in ${join(folder, "outcomes.json")}`);
process.exit(wrong || !outcomes.length ? 1 : 0);
