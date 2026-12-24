import { parseArgs } from "node:util";
import { changeIfUnchanged, readIfPresent, removeIfUnchanged } from "../../claims/atomic-file";
import { digest } from "../../core/digest";
import { durationMs } from "../../core/duration";
import { stateDirIn } from "../../core/git";
import { probeProcess } from "../../core/pid-file";
import type { Result } from "../../core/result";
import { isCoordinated } from "../../crew/coordinator-turn";
import { factsOf } from "../../crew/crew-facts";
import { STILL_IN_FILES } from "../../crew/move/old-folder";
import type { NotMoved, ProjectCrews } from "../../crew/project-crews";
import type { CrewRun } from "../../crew/rules/crews";
import { heardIn } from "../../crew/heard-note";
import { strangerRefusal } from "../../crew/rules/takeover";
import { HEARTBEAT, waitLoop, type WaitRequest } from "../../crew/wait-loop";
import { watchCrew, type CrewWatch } from "../../crew/watch-crew";
import type { CrewDeps } from "../../crew/deps";
import { openUpkeep } from "../../sync/keep-current";
import type { PollClock } from "../../pr/babysit/poll";
import { SPEC_NAME } from "../../launch/title";
import { callerContext } from "../../runtime/caller-context";
import { ownSessionId } from "../../sessions/own";

// `crew wait`: ends when the overseer has something to do.

export const WAIT_USAGE = "crew wait [--spec <spec>] [--timeout 30m] [--interval 20s]";

type CrewWaitDeps = CrewDeps & { clock: PollClock };

export async function waitForCrew(root: string, args: readonly string[], crews: ProjectCrews, deps: CrewWaitDeps): Promise<string> {
  const request = parseWait(args);
  if (!request.ok) return request.reason;
  if (crews.notMoved) return waitForOldWorkers(crews.notMoved, request.value, deps.clock);
  const by = ownSessionId(deps.env);
  if (!by) return "crew wait: cannot identify the calling overseer";
  const run = crewOf(crews, by, request.value.spec ?? callerContext()?.waitScope?.spec);
  if (!run.ok) return `crew wait: ${run.reason}`;
  const upkeep = (deps.upkeep ?? openUpkeep)(root, deps.runner, deps.asyncRunner, () => deps.now().getTime());
  try {
    const watch = forOverseer(watchCrew(crews, run.value.id, deps, upkeep), { crews, run: run.value.id, by, deps });
    return await onlyOne(crews.commonDir, by, () => waitLoop(request.value, deps.clock, watch, watch));
  } catch (error) {
    return "crew wait: " + (error instanceof Error ? error.message : String(error));
  } finally { if (upkeep.ok) upkeep.value.close(); }
}

// Until they end, the crews of this clone stay in the files of the older version. Whoever waits knows who stands still
// already, or it would be sent here and back again. One that stops from now on is news.
async function waitForOldWorkers({ lookAgain, ...first }: NonNullable<ProjectCrews["notMoved"]>, { timeoutMs, intervalMs }: WaitRequest, clock: PollClock): Promise<string> {
  const deadline = clock.now() + timeoutMs;
  let before: NotMoved = first;
  for (;;) {
    const now = await lookAgain();
    if (!now || now.why === STILL_IN_FILES) return "No older worker is seen at work here any more. Run crew tick";
    if (!now.waits) return now.why;
    if (now.standing?.some((id) => !before.standing?.includes(id))) return `${now.why} Then: crew wait`;
    if (clock.now() >= deadline) return `${HEARTBEAT} · ${now.why}`;
    before = now;
    await clock.sleep(intervalMs);
  }
}

function crewOf({ store, commonDir }: ProjectCrews, by: string, spec: string | undefined): Result<CrewRun> {
  const mine = store.read().runs.filter((run) => run.commonDir === commonDir && run.overseer === by && run.state !== "finished" && (spec === undefined || run.spec === spec));
  const [run, another] = mine;
  if (!run) return { ok: false, reason: `you direct no crew${spec ? ` on ${spec}` : " here"}. Look with crew overseer` };
  return another ? { ok: false, reason: "you direct several crews. Name one with --spec" } : { ok: true, value: run };
}

// While the coordinator looks after this crew, the overseer hears only what is left for it. It leaves a paused crew alone.
function forOverseer(watch: CrewWatch, { crews, run, by, deps }: { crews: ProjectCrews; run: string; by: string; deps: CrewWaitDeps }): CrewWatch {
  const isLookedAfter = () => isCoordinated(crews.hub, deps.now().getTime()) && factsOf(crews, run).run.state === "running";
  return {
    get handled() { return watch.handled; },
    isNew: watch.isNew,
    renew: watch.renew,
    stamp: watch.stamp,
    read: async () => isLookedAfter() ? [] : watch.read(),
    local(workers) {
      const facts = factsOf(crews, run);
      const refused = strangerRefusal(facts.run, by);
      if (refused) return `Crew changed: ${refused}`;
      const heard = heardIn(facts.notes.told);
      // Only a tick notes that the overseer heard it.
      if (heard?.news) return `${heard.standstill ?? "Something waits for you."} Run crew tick`;
      return isLookedAfter() ? undefined : watch.local(workers);
    },
    remote: () => isLookedAfter() ? undefined : watch.remote(),
  };
}

async function onlyOne(commonDir: string, by: string, wait: () => Promise<string>): Promise<string> {
  const path = stateDirIn(commonDir, "wait-" + digest(by));
  const prior = readIfPresent(path), own = String(process.pid);
  if ((prior && probeProcess(Number(prior)) !== "gone") || !changeIfUnchanged(path, prior, own)) return "crew wait: already waiting for this overseer";
  try { return await wait(); } finally { removeIfUnchanged(path, own); }
}

// Worker ids and `--controller` are what an overseer from before the hub may still pass. Every worker of its crew counts.
function parseWait(args: readonly string[]): Result<WaitRequest & { spec?: string }> {
  const text = { type: "string" } as const;
  try {
    const { spec, timeout = "30m", interval = "20s" } = parseArgs({ args: [...args], options: { spec: text, controller: text, timeout: text, interval: text }, allowPositionals: true, strict: true }).values;
    if (spec !== undefined && !SPEC_NAME.test(spec)) return { ok: false, reason: `usage: ${WAIT_USAGE}` };
    const timeoutMs = durationMs(timeout), intervalMs = durationMs(interval);
    if (!timeoutMs || !intervalMs) return { ok: false, reason: "crew wait: --timeout and --interval take a duration like 30m, 20s or 1h" };
    return { ok: true, value: { timeoutMs, intervalMs, ...(spec && { spec }) } };
  } catch {
    return { ok: false, reason: `usage: ${WAIT_USAGE}` };
  }
}
