import { confirmedController } from "../runtime/codex/interactive-controller-run";

// Historical challenge and receipt compatibility only. CP1 exercises interactive-controller.ts.
const result = await confirmedController(process.argv.slice(2));
console.log(JSON.stringify(result));
if (!result.ok) process.exitCode = 1;
