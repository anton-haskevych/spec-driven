import { pause, resumeCrew, takeOver } from "../../crew/rules/takeover";
import type { Computer } from "./computer";
import { act, apply } from "./events";
import { wrongNow } from "./checks";
import { names } from "./fake-hosts";
import { editsIn, hasPersonsEdits, isForCrews, isPersons } from "./plan";

// The trouble is over: everything answers, and both crews have an overseer who ticks. Now everything that got stuck has to
// come loose without anybody's help.
// `eachRound`: what people and sessions go on doing. A silence takes longer to settle, so some need more time.
// `isSettling`: somebody still has a silence to sit out. They get MORE_ROUNDS at most, so whoever is stuck is still found.
export interface Calm { eachRound?(): Promise<void>; pauseMs?: number; rounds?: number; isSettling?(): boolean }
const MORE_ROUNDS = 10;

export async function calmDown(computer: Computer, { eachRound = async () => {}, pauseMs = 130_000, rounds = 3, isSettling = () => false }: Calm = {}): Promise<string[]> {
  const { store, jobs, hosts, origin, plan } = computer;
  const crews = store.read().runs.map(({ id }) => id);
  origin.offline = false;
  for (const { id } of jobs.waiting()) await jobs.finish(id);
  const paused = store.read().runs.filter(({ state }) => state === "paused").map(({ id }) => id);
  for (const id of crews) computer.editRun(id, (run) => takeOver(run, { by: "last-" + id, asked: true, overseer: { kind: "running" } }));
  const started = () => store.read().workers.filter(({ state }) => state !== "withdrawn").length;
  const before = paused.length === crews.length ? started() : undefined;
  const round = async () => {
    await eachRound();
    computer.pass(pauseMs);
    for (const crew of crews) await apply(computer, { what: "whole tick", crew });
  };
  // Longer than anything that was sent or opened may take, also to a worker in the cloud.
  computer.pass(50 * 60_000);
  for (let count = 0; count < rounds || (isSettling() && count < rounds + MORE_ROUNDS); count++) await round();
  const { workers, claims, runs } = store.read();
  // A parked turn cannot be resumed to hear an answer while its crew is paused.
  // Its worker and claim must still settle after resume, checked by finishEverything and cloud-events.
  const held = new Set(workers.filter(row => row.run && paused.includes(row.run) && row.state === "started" &&
    row.cloud?.question && !row.cloud.leaves && !row.message && computer.cloud.questions.now(row, row.cloud.question).kind === "answered").map(row => row.session));
  const problems = [
    ...wrongNow(computer),
    ...workers.filter(({ state }) => state === "starting" || state === "uncertain").map(({ id }) => `nobody ever finds out what became of ${id}`),
    ...workers.filter((worker) => worker.state === "started" && !held.has(worker.session) && !hosts.sessions.some((session) => names(worker.session, session.id) && hosts.alive(session))).map(({ id }) => `${id} keeps its place although its session ended`),
    ...claims.filter((claim) => !held.has(claim.session) && !hosts.sessions.some((session) => session.id === claim.session && hosts.alive(session)) && !(isPersons(claim.session) && editsIn(plan, claim.cwd) > 0) && !plan.some((phase) => hasPersonsEdits(phase) && phase.editedBy?.session === claim.session)).map(({ spec, phase }) => `the claim on ${spec} ${phase} is kept for no reason`),
    ...[...origin.refs.values()].filter(({ claim: { sessionId } }) => !claims.some(({ session }) => session === sessionId)).map(({ claim: { spec, phase } }) => `origin keeps the claim on ${spec} ${phase} for nobody`),
    ...runs.filter(({ id, state }) => paused.includes(id) && state !== "paused").map(({ id }) => `the pause of ${id} got lost`),
    ...(before !== undefined && started() > before ? ["a paused crew started something"] : []),
  ];
  return problems.length ? problems : finishEverything(computer, round, 5 + rounds);
}

// Every worker does its job from now on. Then every phase that crews run gets done.
async function finishEverything(computer: Computer, round: () => Promise<void>, most: number): Promise<string[]> {
  const { hosts, plan, runOf } = computer;
  for (const phase of plan) Object.assign(phase, { asked: false, edits: 0 });
  // A person who resumed something long ago closes it.
  for (const session of hosts.sessions) if (session.byHand) act(computer, session, "dies");
  for (const { id } of computer.store.read().runs) computer.editRun(id, (run) => {
    const again = pause(run);
    return again.ok ? resumeCrew(again.value, run.overseer ?? "") : again;
  });
  for (let rounds = 0; rounds < most; rounds++) {
    for (const session of hosts.sessions.filter(hosts.alive)) act(computer, session, "finishes");
    await round();
  }
  const open = plan.filter((phase) => !phase.done && isForCrews(phase)).map(({ spec, id }) => `${spec} ${id} is never finished`);
  return [...wrongNow(computer), ...open, ...["alpha", "beta"].filter((spec) => !open.length && runOf(spec).state !== "finished").map((spec) => `the PR of ${spec} never gets a babysitter`)];
}
