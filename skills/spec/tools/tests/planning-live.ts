// Private controller fixture. Run this file from the exact isolated package in
// the native author's pilot cwd. Never point CODEX_HOME at the installer.
// bun <root>/skills/spec/tools/tests/planning-live.ts <installer-home> <unix-socket> <revision> <original> <spec>
// stdin is one JSON step. Only stdout from a brief, propose or ask question is the exact
// final answer for that turn. The next turn must supply a native text reply.
// Stop on any refusal. No launch, publication or public entry is part of this fixture.
import { isRecord } from "../core/frontmatter";
import { parseJson } from "../core/json";
import { runAuthorReviewCycle, type CycleStep, type PlanningStep } from "../runtime/codex/author-review-cycle";
import { withPlanningHost, type PlanningLocation } from "../runtime/codex/planning-host";
import { planningStep } from "../runtime/codex/planning-request";
import { withReviewReceiver } from "./review-receiver";

export type LiveScope = PlanningLocation;
type Ask = Pick<LiveScope, "spec" | "legacyProjectDir"> & { action: "ask" | "confirm" };
type Payload<T> = T extends PlanningStep ? Omit<T, keyof LiveScope> : never;
export type LiveStep = Payload<PlanningStep> | Pick<Ask, "action">;

function authorStep(scope: LiveScope, input: unknown): PlanningStep | Ask | undefined {
  if (isRecord(input) && (input.action === "ask" || input.action === "confirm") && Object.keys(input).length === 1)
    return { action: input.action, spec: scope.spec, legacyProjectDir: scope.legacyProjectDir };
  return planningStep(scope, input);
}

export async function runLive(args: string[], input: unknown, decode: (scope: LiveScope, input: unknown) => CycleStep | undefined) {
  return withPlanningHost(args, scope => decode(scope, input), (step, host) => runAuthorReviewCycle(step, {
    ...host,
    async connect(path) {
      const native = await host.connect(path);
      if (!native.ok || step.action !== "handoff") return native;
      return { ok: true, value: withReviewReceiver(native.value, args) };
    },
  }));
}

if (import.meta.main) {
  const result = await runLive(Bun.argv.slice(2), parseJson(await Bun.stdin.text()), authorStep).catch(() => undefined);
  if (result?.kind === "pending") console.log(result.message);
  else {
    console.error(result?.kind === "blocked" ? result.reason : "Cannot verify private planning fixture. Preserve the pilot.");
    process.exitCode = 1;
  }
}
