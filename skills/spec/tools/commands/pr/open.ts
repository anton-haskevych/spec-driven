import { parseArgs } from "node:util";
import { systemRunner } from "../../core/run";
import { systemClock } from "../../pr/babysit/poll";
import { checkRelease } from "../../crew/read-release-contents";
import { unfinishedReleaseLines } from "../../crew/release-lines";
import { sealedOpening } from "../../crew/open-sealed-release";
import { pushGate } from "../../plan/push-gate";
import { readPlansNow } from "../../plan/read-plans";
import { openPr, type OpenDeps } from "../../pr/actions/open";

export const PR_OPEN_USAGE = "pr open <spec-name> [<group>] [--draft]";

type PrOpenDeps = Omit<OpenDeps, "plans" | "gate" | "unfinished" | "release">;

const systemDeps: PrOpenDeps = { runner: systemRunner, clock: systemClock, now: () => new Date(), env: process.env };

export async function prOpen(projectDir: string, args: readonly string[], deps: PrOpenDeps = systemDeps): Promise<string> {
  const parsed = parseOpenArgs(args);
  if (!parsed) return `usage: ${PR_OPEN_USAGE}`;
  return openPr(projectDir, parsed, { ...deps, plans: () => readPlansNow(projectDir, deps, deps.now()), gate: pushGate(projectDir, deps), release: (spec) => sealedOpening(projectDir, spec, deps), unfinished: (spec) => {
    const check = checkRelease(projectDir, spec, deps, { sends: true });
    return check && check.open.length > 0 ? unfinishedReleaseLines(check) : undefined;
  } });
}

function parseOpenArgs(args: readonly string[]): { spec: string; group?: string; draft: boolean } | undefined {
  try {
    const { values, positionals } = parseArgs({ args: [...args], options: { draft: { type: "boolean" } }, allowPositionals: true, strict: true });
    const [spec, group, ...extra] = positionals;
    if (spec === undefined || extra.length > 0) return undefined;
    return { spec, ...(group === undefined ? {} : { group }), draft: values.draft ?? false };
  } catch {
    return undefined;
  }
}
