import { closeCheckReport } from "../commands/close-check";
import type { Runner } from "../core/run";
import { openUpkeep } from "../sync/keep-current";
import { valueOf } from "./hub-fixture";
import { cannedGh } from "./stub-runner";

interface Pull { number?: number; headRefName: string; headRefOid?: string }

// `close-check` as a session types it: one look at origin and GitHub, then the verdict from what was seen. `runner`: Git
// during the verdict.
export async function closeAfterLook(dir: string, spec: string, { git, pulls = [], runner = git, now, env }: { git: Runner; pulls?: readonly Pull[]; runner?: Runner; now?: Date; env?: Record<string, string> }) {
  const lists = JSON.stringify(pulls.map((pull) => ({ number: 12, state: "OPEN", baseRefName: "main", isDraft: false, url: "", ...pull })));
  const upkeep = valueOf(openUpkeep(dir, git, cannedGh({ run: async (argv, options) => git.run(argv, options) }, [[["gh"], { stdout: lists }]]), () => Date.now() + 61_000));
  try { await upkeep.refresh({ every: 0, pulls: 0 }); } finally { upkeep.close(); }
  return JSON.parse(closeCheckReport(dir, [spec, "--json"], runner, now, env)).verdict;
}
