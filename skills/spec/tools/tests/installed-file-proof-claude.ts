import { systemAsyncRunner, systemRunner } from "../core/run";
import { runClaudePairedContext } from "../runtime/claude/paired-context";
import { connectReadOnly } from "../runtime/codex/transport";
import { defaultClaudeHome } from "../sessions/live";
import { procStartDirs } from "../sessions/procfs";
import { noPullRequests, proofCatalogs } from "./installed-file-proof-catalogs";

async function read() {
  const env = process.env;
  const args = [env.PROOF_CODEX_HOME, env.PROOF_SOCKET, env.PROOF_CLAUDE_HOME, env.PROOF_REVISION, env.PROOF_ROOT];
  if (env.CODEX_THREAD_ID || !args.every((arg): arg is string => typeof arg === "string" && !!arg)) return;
  const bound = await proofCatalogs(args, "claude");
  if (!bound) return;
  try {
    noPullRequests();
    const { cwd, catalogs } = bound;
    const request = await Bun.stdin.text();
    const claudeHome = defaultClaudeHome({});
    return await runClaudePairedContext({ cwd, request }, {
      capture: { entry: () => ({ cwd: process.cwd(), argv: Bun.argv, main: Bun.main, env }),
        claudeHome, runner: systemRunner, marketplace: catalogs.claude },
      managed: { env, runner: systemRunner, asyncRunner: systemAsyncRunner,
        connect: connectReadOnly, claudeHome, startDirs: procStartDirs() },
      codex: catalogs.codex,
    });
  } finally { bound.close(); }
}

const result = await read().catch(() => undefined);
if (!result?.ok) {
  console.error(result?.reason ?? "Cannot verify the isolated Claude pickup.");
  process.exit(1);
}
console.log(result.value);
process.exit(0);
