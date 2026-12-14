import { runPlanApply } from "../runtime/codex/plan-apply";
import { guardPublication, noPullRequests, proofCatalogs } from "./installed-file-proof-catalogs";

const blocked = { ok: false, reason: "Verify the isolated new-plan checkout and both installations." } as const;

async function run(args: string[]) {
  const root = args[4];
  if (!root || !process.env.CODEX_THREAD_ID) return blocked;
  const pilot = await proofCatalogs(args.slice(0, 5), "codex");
  if (!pilot) return blocked;
  try {
    noPullRequests();
    guardPublication(root, pilot.key, false);
    return await runPlanApply(args.slice(5), pilot.catalogs);
  } finally { pilot.close(); }
}

if (import.meta.main) {
  const result = await run(Bun.argv.slice(2)).catch(() => blocked);
  console.log(JSON.stringify(result));
  if (!result.ok) process.exitCode = 1;
}
