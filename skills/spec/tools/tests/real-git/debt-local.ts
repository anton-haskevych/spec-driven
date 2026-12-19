import { join } from "node:path";
import { checkLocal } from "./debt-check";
import { TRIPWIRE_LOG_ENV } from "./tripwire";

// Bun resolves subprocesses against the PATH it inherited at startup.
const log = process.env[TRIPWIRE_LOG_ENV];
if (!log || Bun.which("git") !== join(import.meta.dir, "tripwire/git"))
  throw Error("Run bun run test:fast to arm the Git tripwire");
const start = performance.now();
const { paths, errors } = checkLocal(process.cwd());
console.log(`Test debt vs lock (${paths ? paths.length + " affected" : "full"}): ${Math.round(performance.now() - start)}ms`);
if (errors.length) throw Error(errors.join("\n"));
