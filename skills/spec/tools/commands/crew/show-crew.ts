import { parseArgs } from "node:util";
import { isoTimestamp } from "../../core/schedule";
import { isCoordinated } from "../../crew/coordinator-turn";
import { factsOf, type CrewFacts } from "../../crew/crew-facts";
import type { CrewDeps } from "../../crew/deps";
import { overseerLine } from "../../crew/overseer";
import { whoDirects } from "../../crew/who-directs";
import { crewOn, workersOfRun, type ProjectCrews } from "../../crew/project-crews";
import { occupies, type CrewRun, type Worker } from "../../crew/rules/crews";
import { freeSlots } from "../../crew/rules/slots";
import { MACHINE_WORKERS } from "../../crew/machine";
import { knownWorker } from "../../crew/worker-ports";
import { SPEC_NAME } from "../../launch/title";
import { ownSessionId } from "../../sessions/own";
import { betweenWrites } from "../../workspaces/admission";
import { transferContext } from "./transfer-context";

// `crew overseer`: who directs a crew and how it stands. For whoever may take it over it also shows what the crew was
// doing. It changes nothing.

export const OVERSEER_USAGE = "crew overseer [--spec <spec>]";

export async function showCrew(root: string, args: readonly string[], crews: ProjectCrews, deps: CrewDeps): Promise<string> {
  const flags = parse(args);
  if (!flags) return `usage: ${OVERSEER_USAGE}`;
  const { spec } = flags;
  const rows = crews.store.read();
  const run = crewOn(rows, crews, spec);
  const start = `crew start${spec ? ` --spec ${spec}` : ""}`;
  if (!run || run.state === "finished") return `Overseer: none. ${spec ? `The crew on ${spec}` : "The crew of the whole board"} ${run ? "is finished" : "was never started"}. Next: ${start}`;
  const facts = factsOf(crews, run.id, rows);
  const saved = crewLines(facts).join("\n"), now = standing(crews, facts, deps.now().getTime());
  const own = ownSessionId(deps.env);
  if (run.overseer !== undefined && run.overseer === own) return [saved, now, "Overseer: this session"].join("\n");
  const sessions = deps.liveSessions();
  if (!sessions.ok) return `crew overseer: can't read sessions (${sessions.reason})`;
  const context = await betweenWrites(() => transferContext(root, deps, { text: saved, ...(spec !== undefined && { spec }), specs: specsOf(facts) }, run.overseer));
  return [context, now, directedBy(run, start, whoDirects(run.overseer, sessions.value, own))].join("\n");
}

function directedBy({ overseer }: CrewRun, start: string, verdict: ReturnType<typeof whoDirects>): string {
  if (overseer === undefined) return `Overseer: none, it was handed off. Next: ${start}`;
  return `${overseerLine(verdict)}. Next: ${verdict.kind === "take-over" ? start : `${start} --replace ${overseer}, only when the user asks for it`}`;
}

const LAST_LEFT = 10;

// What its overseer would have to know, from the rows alone.
function crewLines({ run, crews, questions }: CrewFacts): string[] {
  const { spec, state, runner, workers, babysitters, startedAt } = run;
  const own = workersOfRun(crews, run);
  return [
    `Crew on ${spec ?? "the whole board"} · ${state} · for ${runner} · started ${at(startedAt)} · ${workers} workers, ${babysitters} babysitters`,
    ...own.filter(occupies).map(workerLine),
    ...own.filter((worker) => !occupies(worker)).slice(-LAST_LEFT).map(workerLine),
    ...questions.map(({ number, spec: on, phase, text, answer }) => `Question ${number}${on ? ` · ${[on, phase].filter(Boolean).join(" ")}` : ""} · ${text} · ${answer === undefined ? "open" : `answered: ${answer}`}`),
  ];
}

function workerLine(worker: Worker): string {
  const { title, state, cwd, leftAt, leftWhy, claimedAt, astray } = worker;
  const left = leftAt !== undefined && !occupies(worker) ? `${state} ${at(leftAt)}${leftWhy ? ` (${leftWhy})` : ""}` : state;
  return [title, knownWorker(worker).id, left, claimedAt !== undefined && occupies(worker) && "has its claim", astray && "runs again, its place was taken", cwd].filter(Boolean).join(" · ");
}

function standing({ hub }: ProjectCrews, { run, crews }: CrewFacts, now: number): string {
  const place = crews.queue.places.findIndex(({ demand }) => demand.crew === run.id);
  const scheduling = run.state === "running" && (isCoordinated(hub, now) ? "routine scheduling is on" : "routine scheduling is off, the next crew tick starts it");
  return [`${MACHINE_WORKERS - freeSlots(crews).length} of ${MACHINE_WORKERS} slots busy`, place >= 0 && `waits for a slot, place ${place + 1}`, scheduling].filter(Boolean).join(" · ");
}

function specsOf({ run, crews, questions }: CrewFacts): string[] {
  return [...new Set([...workersOfRun(crews, run).filter(occupies).map(({ spec }) => spec), ...questions.flatMap(({ spec }) => spec ?? [])])];
}

const at = (ms: number) => isoTimestamp(new Date(ms));

function parse(args: readonly string[]): { spec?: string } | undefined {
  try {
    const { spec } = parseArgs({ args: [...args], options: { spec: { type: "string" }, controller: { type: "string" } }, strict: true }).values;
    return spec !== undefined && !SPEC_NAME.test(spec) ? undefined : { ...(spec && { spec }) };
  } catch {
    return undefined;
  }
}
