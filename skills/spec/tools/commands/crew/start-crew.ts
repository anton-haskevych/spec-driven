import { parseArgs } from "node:util";
import { gitAt, runnerName } from "../../core/git";
import type { Result } from "../../core/result";
import type { CrewDeps } from "../../crew/deps";
import { providerFor, refillProblem } from "../../crew/rules/cloud-destination";
import { crewOn, type ProjectCrews } from "../../crew/project-crews";
import { limitsText, type CrewRun } from "../../crew/rules/crews";
import { changeRun, onTheBoardsCrew, startCrew } from "../../crew/rules/starting";
import { takeOverCrew } from "../../crew/rules/rotation";
import { handOff, pause, resumeCrew, resumeStep } from "../../crew/rules/takeover";
import { whoDirects } from "../../crew/who-directs";
import { SPEC_NAME } from "../../launch/title";
import type { Liveness } from "../../runtime/liveness";
import type { LiveSession } from "../../sessions/live";
import { loadSettings } from "../../playbook/settings";
import { listenHere } from "../../sessions/listen";
import { ownSessionId } from "../../sessions/own";
import { missingSetup } from "./cloud-objection";
import { chatStartedFor, notForThisChat } from "./started-chat";
import { systemSpecBranchStarter, type SpecBranchStarter } from "./spec-branch";

// Who directs a crew, and whether it starts new work: start, take over, pause, resume and hand off.

export const START_CREW_USAGE = "crew start [--spec <spec> [--ship-alone <group,…>]] [--replace <overseer>] [--workers <n>] [--babysitters <n>] [--cloud-workers <n> [--cloud-provider claude|codex]]";

interface Wanted {
  providers: string[];
  spec?: string;
  shipAlone: string[];
  // The overseer it is taken from because the user asked for that.
  replace?: string;
  // The rotation that this chat was started for.
  rotation?: string;
  limits: Partial<Pick<CrewRun, "workers" | "babysitters" | "cloudWorkers">>;
}

export async function startOrTakeOver(root: string, args: readonly string[], crews: ProjectCrews, deps: CrewDeps, cutBranch: SpecBranchStarter = systemSpecBranchStarter(deps)): Promise<string> {
  const wanted = parseStart(args);
  if (!wanted) return "usage: " + START_CREW_USAGE;
  const own = ownSessionId(deps.env);
  if (!own) return "crew start: cannot identify the calling overseer";
  const provider = providerFor(own, !!wanted.limits.cloudWorkers, wanted.providers);
  if (provider === "invalid") return "usage: " + START_CREW_USAGE;
  const problem = refillProblem(provider);
  const open = crewOn(crews.store.read(), crews, wanted.spec);
  if (problem) {
    const policy = open && open.state !== "finished" && open.cloudWorkers ? ` ${open.cloudWorkers} cloud workers on Claude remain configured.` : " Automatic refills are off.";
    return "crew start: " + problem + policy;
  }
  const missing = provider && missingSetup(root, deps);
  if (missing) return `crew start: ${missing}, so nothing was changed. Without --cloud-workers the crew works on this computer`;
  const chat = await chatStartedFor(crews, own, deps);
  const refused = notForThisChat(chat, open);
  if (refused) return "crew start: " + refused;
  const started = open && open.state !== "finished" ? lead(crews, open, own, { ...wanted, ...(chat?.kind === "next" && { rotation: chat.rotation.id }) }, deps) : await startNew(root, crews, own, wanted, deps, cutBranch);
  if (started.ok && wanted.spec !== undefined) listenHere(gitAt(root, deps.runner), own, { spec: wanted.spec });
  return started.ok ? started.value : "crew start: " + started.reason;
}

async function startNew(root: string, { store, project, commonDir }: ProjectCrews, own: string, wanted: Wanted, deps: CrewDeps, cutBranch: SpecBranchStarter): Promise<Result<string>> {
  const { spec, shipAlone, limits, replace } = wanted;
  if (replace !== undefined) return { ok: false, reason: "there is no crew to take over" };
  const runner = runnerName(gitAt(root, deps.runner));
  if (!runner.ok) return { ok: false, reason: runner.reason + ", then start again" };
  // Before the branch is cut, which can't be taken back.
  const busy = onTheBoardsCrew(store.read(), { commonDir, spec });
  if (busy) return { ok: false, reason: busy };
  const branch = spec === undefined ? { ok: true, lines: [] } : await cutBranch(root, spec, shipAlone);
  if (!branch.ok) return { ok: false, reason: branch.lines.join("\n") };
  const { workers, babysitters } = loadSettings(root).crew;
  const run: CrewRun = { id: crypto.randomUUID(), project, commonDir, ...(spec !== undefined && { spec }), overseer: own, home: deps.claudeHome, runner: runner.value, state: "running",
    workers, babysitters, ...limits, startedAt: deps.now().getTime() };
  const saved = store.change((crews) => startCrew(crews, run));
  return saved.ok ? { ok: true, value: [...branch.lines, describe("started", run)].join("\n") } : saved;
}

function lead({ store }: ProjectCrews, run: CrewRun, own: string, { replace, rotation, limits }: Wanted, deps: CrewDeps): Result<string> {
  const sessions = deps.liveSessions();
  // Whoever was started for this crew needs no word about its old overseer.
  if (!sessions.ok && rotation === undefined) return { ok: false, reason: `can't read sessions (${sessions.reason}); not taking over` };
  const before = run.overseer;
  if (replace !== undefined && before !== undefined && replace !== before) return { ok: false, reason: `session ${before} directs this crew now. Look again with crew overseer` };
  const overseer = before === undefined ? { kind: "ended", proof: "not-running" } as const : sessions.ok ? overseerLiveness(before, sessions.value, own) : { kind: "unknown", reason: sessions.reason } as const;
  const saved = store.change((crews) => crews.runs.find(({ id }) => id === run.id)?.overseer !== before ? { ok: false, reason: "somebody else took this crew over meanwhile" }
    : takeOverCrew(crews, run.id, { by: own, asked: replace !== undefined, overseer, ...(rotation !== undefined && { next: rotation }) }, { home: deps.claudeHome, ...limits }));
  if (!saved.ok) return saved;
  const now = saved.value.runs.find(({ id }) => id === run.id) ?? run;
  return { ok: true, value: describe(before === own ? "already yours" : before === undefined ? "taken over" : "taken over from " + before, now) };
}

// Whether the one who directs a crew still runs.
function overseerLiveness(recorded: string, sessions: readonly LiveSession[], own: string): Liveness {
  const verdict = whoDirects(recorded, sessions, own);
  if (verdict.kind === "take-over") return { kind: "ended", proof: "not-running" };
  return verdict.kind === "other" && verdict.problem ? { kind: "unknown", reason: verdict.problem } : { kind: "running" };
}

const describe = (what: string, run: CrewRun) =>
  `Crew: ${what} for ${run.runner} · overseer ${run.overseer} · ${limitsText(run)}${run.state === "paused" ? ` · paused. ${resumeStep(run)}` : ""}`;

const STEPS = {
  pause: { change: (run: CrewRun) => pause(run), said: "paused. Its workers finish, nothing new starts" },
  resume: { change: resumeCrew, said: "running" },
  handoff: { change: handOff, said: "handed off, and paused until somebody takes it over" },
} as const;

export function changeCrew(step: keyof typeof STEPS, args: readonly string[], crews: ProjectCrews, deps: CrewDeps): string {
  const flags = parsed(args, {});
  if (!flags) return `usage: crew ${step} [--spec <spec>]`;
  const run = crewOn(crews.store.read(), crews, flags.spec);
  if (!run) return `crew ${step}: ${flags.spec ? flags.spec + " has no crew" : "there is no crew for the whole board"}`;
  const own = ownSessionId(deps.env) ?? "";
  const { change, said } = STEPS[step];
  const saved = crews.store.change((now) => changeRun(now, run.id, (current) => change(current, own)));
  return saved.ok ? `Crew: ${flags.spec ?? "board"} is ${said}` : `crew ${step}: ${saved.reason}`;
}

function parseStart(args: readonly string[]): Wanted | undefined {
  const flags = parsed(args, { from: { type: "string" }, replace: { type: "string" }, workers: { type: "string" }, babysitters: { type: "string" }, "cloud-workers": { type: "string" }, "cloud-provider": { type: "string" }, "ship-alone": { type: "string" } });
  if (!flags) return undefined;
  const { spec, values: { replace, workers, babysitters, "cloud-workers": cloudWorkers, "ship-alone": alone } } = flags;
  // Groups ship alone from the branch of a spec, so without one they mean nothing.
  const shipAlone = alone?.split(",").map((group) => group.trim()).filter(Boolean) ?? [];
  if (alone !== undefined && (spec === undefined || !shipAlone.length)) return undefined;
  if ([workers, babysitters, cloudWorkers].some((given) => given !== undefined && !/^\d+$/.test(given))) return undefined;
  return { providers: flags.providers, shipAlone, limits: { ...(workers && { workers: Number(workers) }), ...(babysitters && { babysitters: Number(babysitters) }), ...(cloudWorkers && { cloudWorkers: Number(cloudWorkers) }) }, ...(spec && { spec }), ...(replace !== undefined && { replace }) };
}

// `--controller` is what an overseer was known by before the hub. One that was resumed may still say it.
function parsed(args: readonly string[], options: Record<string, { type: "string" }>): { spec?: string; providers: string[]; values: Record<string, string | undefined> } | undefined {
  try {
    const declared: typeof options = { spec: { type: "string" }, controller: { type: "string" }, ...options };
    const { values: { spec, ...values }, tokens } = parseArgs({ args: [...args], options: declared, strict: true, tokens: true });
    const providers = tokens.flatMap(t => t.kind === "option" && t.name === "cloud-provider" && t.value !== undefined ? [t.value] : []);
    return spec !== undefined && !SPEC_NAME.test(spec) ? undefined : { ...(spec && { spec }), providers, values };
  } catch {
    return undefined;
  }
}
