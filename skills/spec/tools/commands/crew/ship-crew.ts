import { parseArgs } from "node:util";
import type { Result } from "../../core/result";
import { factsOf } from "../../crew/crew-facts";
import type { CrewDeps } from "../../crew/deps";
import { crewOn, type ProjectCrews } from "../../crew/project-crews";
import { strangerRefusal } from "../../crew/rules/takeover";
import { SPEC_NAME } from "../../launch/title";
import { ownSessionId } from "../../sessions/own";
import type { Advance } from "./advance-release";
import { continueOwned } from "./continue";
import { parseRelease, releaseAsAsked } from "./release";
import { releasingCrew } from "./releasing-crew";

// `crew release` ships what is finished, and `crew continue` goes on with the next branch after a merge.

export const RELEASE_USAGE = "crew release --spec <spec> [--stop | --attribute <commit | from..to> --by <phase | pr>]";
export const CONTINUE_USAGE = "crew continue --spec <spec>";

export async function releaseFinished(root: string, args: readonly string[], crews: ProjectCrews, deps: CrewDeps): Promise<string> {
  const request = parseRelease(args);
  if (!request) return `usage: ${RELEASE_USAGE}`;
  const at = shipping(root, request.spec, crews, deps, request.stop);
  return at.ok ? releaseAsAsked(at.value, request) : `crew release: ${at.reason}`;
}

export async function continueShipping(root: string, args: readonly string[], crews: ProjectCrews, deps: CrewDeps): Promise<string> {
  const spec = specIn(args);
  if (!spec) return `usage: ${CONTINUE_USAGE}`;
  const at = shipping(root, spec, crews, deps, false);
  if (!at.ok) return `crew continue: ${at.reason}`;
  const next = await continueOwned(root, spec, at.value.crew(), deps);
  return next.kind === "held" && next.action === "wait"
    ? `Waiting for ${next.text}. Keep supervising. Recheck crew continue --spec ${spec} after the update.` : next.text;
}

function shipping(root: string, spec: string, crews: ProjectCrews, deps: CrewDeps, whilePaused: boolean): Result<Advance> {
  const by = ownSessionId(deps.env) ?? "";
  const run = crewOn(crews.store.read(), crews, spec);
  const refused = strangerRefusal(run, by);
  if (!run || refused) return { ok: false, reason: refused ?? "" };
  if (run.state === "paused" && !whilePaused) return { ok: false, reason: `this crew is paused, so nothing would move. Next: crew resume --spec ${spec}, then ask again` };
  return { ok: true, value: { root, spec, deps, crew: () => releasingCrew(factsOf(crews, run.id), crews, by) } };
}

function specIn(args: readonly string[]): string | undefined {
  try {
    const { spec } = parseArgs({ args: [...args], options: { spec: { type: "string" }, controller: { type: "string" } }, strict: true }).values;
    return spec !== undefined && SPEC_NAME.test(spec) ? spec : undefined;
  } catch {
    return undefined;
  }
}
