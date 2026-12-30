import { existsSync } from "node:fs";
import { digest } from "../core/digest";
import { isRecord } from "../core/frontmatter";
import { parseJson } from "../core/json";
import { termsOf, type CrewFacts } from "./crew-facts";
import { fileFacts } from "./folder-facts";
import { isSession, occupies, type Crews, type Worker } from "./rules/crews";
import { boardFacts } from "./wait-board";
import { awaitedPulls, reviewFacts, type AwaitedPulls } from "./wait-pr";
import { decisionScope, type DecisionInputs, type WatchScope } from "./wait-scope";
import type { CrewScope } from "./scope";
import type { Facts } from "./wait-state";
import { workerFacts, type WatchedWorker } from "./watched-workers";

// What a crew's last look was decided from. A wait compares it with what is true now.
export interface LastLook {
  // When it had read everything it decided from.
  at: number;
  specs: Set<string>;
  producers: Map<string, Set<string>>;
  excluded: Set<string>;
  // What each worker needed, what this computer knew, and what the remote had.
  needs: Facts;
  here: Facts;
  board: Facts;
  claims: Facts;
  reviews: Facts;
  // Whose review it waits for, also when it doesn't know the PR yet.
  awaited: AwaitedPulls;
  // The commit of each cloud worker that was brought home, or found to be in the way, by the worker's row.
  tips: Facts;
  // When origin had last been asked about its cloud workers that say nothing when they need somebody.
  cloudReadAt?: number;
  // It found no slot when so many were free.
  slotsFree?: number;
  // Nobody knew what came of a start.
  unanswered?: true;
  // Something kept it from sending anybody to the cloud by itself.
  cloudHeld?: true;
}

interface Look {
  // The crew as it was before the board was read, with the workers this look has started since.
  facts: CrewFacts;
  workers: readonly WatchedWorker[];
  world: DecisionInputs;
  scope: CrewScope;
  at: number;
  before: LastLook | undefined;
}

export function lookOf({ facts, workers, world, scope, at, before }: Look): Omit<LastLook, "tips"> {
  const { specs, producers, excluded, ...rest } = decisionScope(termsOf(facts), ownWorkers(facts).map(({ spec }) => spec), world, scope);
  const isOurs = sessionsHere(facts.crews, facts.run.project), awaited = awaitedPulls(world, specs);
  return {
    at, specs, producers, excluded,
    needs: workerFacts(workers),
    here: factsHere(facts, specs),
    board: world.plans ? boardFacts(world.plans.published ?? world.plans, { specs, producers, excluded, ...rest }) : new Map(),
    // What could not be read is compared with what was known before.
    claims: world.knownClaims ? new Map(world.knownClaims.filter(({ spec, session }) => specs.has(spec) && !isOurs(session)).map(({ spec, phase, sha }) => [remoteClaim(spec, phase), sha ?? ""])) : before?.claims ?? new Map(),
    reviews: world.prFailure ? before?.reviews ?? new Map() : reviewFacts(world.prs, awaited),
    awaited,
  };
}

export const remoteClaim = (spec: string, phase: string) => `${spec} ${phase} remote ownership`;

const ownWorkers = ({ run, crews }: CrewFacts) => crews.workers.filter((worker) => worker.run === run.id && occupies(worker));

// Workers of this computer take and release their claims all the time. Their rows say what matters about them.
export function sessionsHere({ workers }: Pick<Crews, "workers">, project: string): (session: string) => boolean {
  const known = workers.filter((worker) => worker.project === project);
  return (session) => known.some((worker) => isSession(worker, session));
}

const workerKey = ({ title }: Pick<Worker, "title">) => title + " worker";

// What this computer knows of the specs a crew watches, without asking anybody.
export function factsHere({ run, crews, questions, instructions }: CrewFacts, specs: ReadonlySet<string>): Facts {
  const policy = run.cloudRefill ?? run.cloudWorkers;
  const facts: Facts = new Map([["crew", digest([run.state, run.overseer, run.workers, run.babysitters, ...policy === undefined ? [] : [policy]])]]);
  for (const { number, answer } of questions) facts.set(`question ${number}`, digest([answer]));
  // A note whose command died before it told the workers.
  const forWorkers = instructions.filter((row) => row.forWorkers);
  if (forWorkers.length) facts.set("instructions", digest(forWorkers.map(({ id, endedAt }) => [id, endedAt ?? 0])));
  const workers = crews.workers.filter((worker) => worker.project === run.project && (occupies(worker) || worker.astray));
  for (const worker of workers) if (worker.run === run.id || specs.has(worker.spec)) facts.set(workerKey(worker), digest([worker.id, !!worker.astray]));
  for (const { project, spec, phase, session, cwd, takenAt } of crews.claims)
    if (project === run.project && specs.has(spec) && !workers.some((worker) => isSession(worker, session))) facts.set(`${spec} ${phase} local ownership`, digest([session, cwd, takenAt]));
  for (const { cwd, spec, title } of workers.filter((worker) => worker.run === run.id)) if (cwd && existsSync(cwd)) fileFacts(facts, cwd, spec, title);
  return facts;
}

// A worker this crew started since is no news. That it leaves again is.
export function withOwnStarts(look: LastLook, facts: CrewFacts, now: Facts): LastLook {
  const started = ownWorkers(facts).filter((worker) => !look.here.has(workerKey(worker)));
  const theirs = [...now].filter(([key]) => started.some(({ title }) => key.startsWith(title + " ")));
  return { ...look, here: new Map([...look.here, ...theirs]) };
}

const MAPS = ["needs", "here", "board", "claims", "reviews", "tips"] as const;

export function lookText({ specs, excluded, producers, ...look }: LastLook): string {
  const maps = Object.fromEntries(MAPS.map((name) => [name, Object.fromEntries(look[name])]));
  return JSON.stringify({ ...look, ...maps, specs: [...specs], excluded: [...excluded], producers: Object.fromEntries([...producers].map(([spec, phases]) => [spec, [...phases]])) });
}

// Nothing for a look of another version that this one can't read. The next tick makes a new one.
export function lookIn(text: string | undefined): LastLook | undefined {
  const saved = text === undefined ? undefined : parseJson(text);
  if (!isRecord(saved) || typeof saved.at !== "number") return undefined;
  const { at, cloudReadAt, slotsFree, unanswered, cloudHeld } = saved;
  const names = (value: unknown) => new Set(Array.isArray(value) ? value.filter((each) => typeof each === "string") : []);
  const facts = (value: unknown): Facts => new Map(isRecord(value) ? Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === "string") : []);
  return { at, specs: names(saved.specs), excluded: names(saved.excluded),
    producers: new Map(isRecord(saved.producers) ? Object.entries(saved.producers).map(([spec, phases]) => [spec, names(phases)]) : []),
    needs: facts(saved.needs), here: facts(saved.here), board: facts(saved.board), claims: facts(saved.claims), reviews: facts(saved.reviews), tips: facts(saved.tips), awaited: awaitedIn(saved.awaited),
    ...(typeof cloudReadAt === "number" && { cloudReadAt }), ...(typeof slotsFree === "number" && { slotsFree }), ...(unanswered === true && { unanswered }), ...(cloudHeld === true && { cloudHeld }) };
}

function awaitedIn(saved: unknown): AwaitedPulls {
  const { branches, released } = isRecord(saved) ? saved : {};
  return { branches: Array.isArray(branches) ? branches.filter((each) => typeof each === "string") : [], released: Array.isArray(released) ? released.filter((each) => typeof each === "number") : [] };
}

export const scopeOfLook = ({ specs, producers, excluded }: LastLook, { run }: CrewFacts): WatchScope =>
  ({ specs, producers, excluded, boardRunner: run.spec === undefined ? run.runner : undefined });
