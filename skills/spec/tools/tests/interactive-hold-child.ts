import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { systemAsyncRunner } from "../core/run";
import { githubHeldPrReader } from "../launch/held-pr-reader";
import { parseHeldRequest } from "../launch/interactive-hold";
import { runInteractiveRequest } from "../launch/interactive-request";
import { stubRunner } from "./stub-runner";

const [mode, ...args] = process.argv.slice(2);
const held = parseHeldRequest(args);
if (!held || mode !== "stub" || held.host !== "claude"
  || Bun.which("gh") !== join(homedir(), "bin/gh") || Bun.which("git") !== join(homedir(), "bin/git")
  || process.env.GIT_ALLOW_PROTOCOL !== "file" || process.env.TMPDIR !== homedir()
  || process.env.CODEX_THREAD_ID !== "namesake" || !existsSync(join(homedir(), "r.sock"))
  || !existsSync(join(dirname(process.cwd()), "origin.git/HEAD"))
  || !import.meta.path.startsWith(join(homedir(), "codex-package/skills/spec/tools/tests/"))) process.exit(2);
const terminal = stubRunner([[["tmux"], {}]]);
const reader = githubHeldPrReader(process.cwd(), systemAsyncRunner);
const result = await runInteractiveRequest(args, undefined, terminal, reader);
console.log(JSON.stringify({ result, calls: terminal.calls }));
