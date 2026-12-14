import { runQuestionRequest } from "../runtime/codex/question-request";
import { guardPublication, noPullRequests, proofCatalogs, ProofRefusal } from "./installed-file-proof-catalogs";

const blocked = { ok: false, reason: "Verify the registered writer and isolated board before continuing." } as const;

async function run(args: string[]) {
  const setup = args.slice(0, 5);
  const root = setup[4];
  if (!root || !process.env.CODEX_THREAD_ID) return blocked;
  const pilot = await proofCatalogs(setup, "codex");
  if (!pilot) return blocked;
  try {
    noPullRequests();
    guardPublication(root, pilot.key, false);
    return await runQuestionRequest(args.slice(5), pilot.catalogs);
  } finally { pilot.close(); }
}

if (import.meta.main) {
  const result = await run(Bun.argv.slice(2)).catch(error => error instanceof ProofRefusal
    ? { ...blocked, reason: error.message } : blocked);
  console.log(JSON.stringify(result));
  if (!result.ok) process.exitCode = 1;
}
