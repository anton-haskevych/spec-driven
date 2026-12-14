import { runIdeaRequest } from "../runtime/codex/idea-request";

const [cwd, root, revision, legacyProjectDir, ...args] = Bun.argv.slice(2);
if (!cwd || !root || !revision || !legacyProjectDir) throw Error("Missing controller scope");
const result = await runIdeaRequest({ cwd, root, revision, legacyProjectDir }, args);
if (result.ok) console.log(result.value);
else {
  console.error(result.reason);
  process.exitCode = 1;
}
