import { gitAt, stateDir, type Git } from "../../core/git";
import type { Result } from "../../core/result";
import type { Runner } from "../../core/run";
import type { Upkeep } from "../../sync/keep-current";
import { loadSettings } from "../../playbook/settings";
import type { PrView } from "../checks/types";
import { withUnlistedRuns } from "../checks/unlisted-runs";
import { externalMatcher } from "../checks/verdict";
import { shortDuration } from "../durations";
import { ghClient, type GhClient } from "../gh";
import { GH_TIMEOUT_MS } from "../gh-lists";
import { resolvePr } from "../resolve";
import { appendEvent, readEvents, type BabysitEvent } from "./log";
import { pollUntil, type PollClock } from "./poll";
import { settleLine, waitStep, type Settle, type WaitContext, type WaitStep } from "./wait-step";
import { plansOnDemandAt } from "../../plan/read-plans";

export interface WaitRequest {
  target: readonly string[];
  sha?: string;
  since?: string;
  timeoutMs: number;
  intervalMs: number;
}

export interface WaitDeps {
  runner: Runner;
  clock: PollClock;
  // Keeps the project in step while this session waits. CI itself only this wait asks about.
  upkeep?(projectDir: string): Result<Upkeep>;
}

interface Poll {
  step: WaitStep;
  head?: string;
}

const SHORT_SHA = 7;
const ROUND_EVERY_MS = 15_000;

export async function waitForPr(projectDir: string, request: WaitRequest, deps: WaitDeps): Promise<string> {
  const { runner, clock } = deps;
  const resolved = resolvePr(ghClient(projectDir, runner), projectDir, request.target, plansOnDemandAt(projectDir, { runner }, new Date(clock.now())));
  if (!resolved.ok) return `pr wait: ${resolved.reason}`;
  const { view } = resolved.value;
  const git = gitAt(projectDir, runner);
  const logDir = stateDir(git, "babysit");
  if (!logDir.ok) return `pr wait: ${logDir.reason}`;

  const log = (settle: Settle, head: string | undefined) => {
    const event: BabysitEvent = { at: new Date(clock.now()).toISOString(), event: settle.event, ...(head ? { sha: head.slice(0, SHORT_SHA) } : {}) };
    appendEvent(logDir.value, view.number, settle.detail ? { ...event, detail: settle.detail } : event);
  };
  const sha = request.sha ?? treeHead(git, view);
  const context: WaitContext = {
    ...(sha ? { sha } : {}),
    ...withSince(request.since ?? lastPushOrRerun(readEvents(logDir.value, view.number).events)),
    isExternal: externalMatcher(loadSettings(projectDir).checks.external),
    startedMs: clock.now(),
  };
  log({ event: "waiting", detail: `${view.checks.length} checks${sha ? ` · for ${sha.slice(0, SHORT_SHA)}` : ""}` }, view.headRefOid);

  const gh = pollingClient(projectDir, runner);
  const upkeep = deps.upkeep?.(projectDir);
  const poll = async (): Promise<Poll> => {
    if (upkeep?.ok) await upkeep.value.current({ every: ROUND_EVERY_MS });
    const fresh = gh.prView(view.number);
    if (!fresh.ok) return { step: { waiting: `gh: ${fresh.reason}` } };
    const listed = withUnlistedRuns(fresh.value, context.isExternal, gh.commitRuns);
    return { step: waitStep(listed, context, clock.now()), head: listed.headRefOid };
  };
  const { value: last } = await pollUntil(poll, ({ step }) => "settle" in step, { intervalMs: request.intervalMs, timeoutMs: request.timeoutMs, clock })
    .finally(() => { if (upkeep?.ok) upkeep.value.close(); });
  const settle: Settle = "settle" in last.step ? last.step.settle : { event: "timeout", detail: `after ${shortDuration(request.timeoutMs)} · ${last.step.waiting}` };
  log(settle, last.head);
  return settleLine(view.number, settle);
}

// A wait outlives the usual call budget, and one gh that hangs must not end it.
function pollingClient(cwd: string, runner: Runner): GhClient {
  const bounded: Runner = { run: (argv, options) => runner.run(argv, { ...options, timeoutMs: GH_TIMEOUT_MS }) };
  return ghClient(cwd, bounded, Number.POSITIVE_INFINITY);
}

function treeHead(git: Git, view: PrView): string | undefined {
  const branch = git.out(["branch", "--show-current"]);
  if (!branch.ok || branch.value !== view.headRefName) return undefined;
  const head = git.out(["rev-parse", "HEAD"]);
  return head.ok ? head.value : undefined;
}

function lastPushOrRerun(events: readonly BabysitEvent[]): string | undefined {
  return events.findLast((event) => event.event === "pushed" || event.event === "rerun")?.at;
}

function withSince(since: string | undefined): Pick<WaitContext, "since"> {
  return since ? { since } : {};
}
