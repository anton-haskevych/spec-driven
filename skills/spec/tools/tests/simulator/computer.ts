import type { ClaimRow } from "../../claims/claim-row";
import { releaseOfEnded } from "../../claims/release-rules";
import { releaseClaim } from "../../claims/release";
import type { RemotePort } from "../../claims/remote-take";
import type { Result } from "../../core/result";
import { runAction, type RowStore } from "../../core/run-action";
import { launch } from "../../crew/actions/launch";
import { lookAfter, type LookAfterPorts } from "../../crew/actions/look-after";
import { tell } from "../../crew/actions/message";
import { workerRow, type CrewStore } from "../../crew/actions/worker-row";
import { isSession, nameOf, occupies, type Crews, type CrewRun, type Worker } from "../../crew/rules/crews";
import { admit, lastOn, type Admission } from "../../crew/rules/slots";
import { livenessOf, type ClaimFact, type Liveness } from "../../runtime/liveness";
import { fakeRemote } from "../fake-remote";
import { crewsInMemory } from "./crews-in-memory";
import { fakeHosts, type Sent, type Session } from "./fake-hosts";
import { folderOf, newPlan, PROJECT, sitterTitle, titleOf, wanted, type Phase } from "./plan";
import { processes, type Luck, type Process } from "./processes";

const HOUR = 3_600_000;
const HERE = "mac", PERSON = "anton";

export const newRuns = (): CrewRun[] => ["alpha", "beta"].map((spec, at) =>
  ({ id: "crew-" + spec, project: PROJECT, commonDir: "/crm/.git", spec, overseer: `o${at + 1}`, runner: PERSON, state: "running", workers: 4 - at, babysitters: 1, startedAt: at }));

export interface Start { runs: readonly CrewRun[]; workers?: readonly Worker[] }

// One computer with two crews: real rules and actions, everything around them made up. `violations` holds what was seen
// going wrong at the moment it happened.
export function computer(crewsOf: (initial: Start, claims: () => readonly ClaimRow[]) => CrewStore = crewsInMemory, start: Start = { runs: newRuns() }) {
  const plan = newPlan();
  let claims: readonly ClaimRow[] = [];
  const store = crewsOf(start, () => claims);
  const origin = fakeRemote();
  const jobs = processes();
  const violations: string[] = [];
  const reached = new Set<string>();
  let now = Date.parse("2026-12-23T10:00:00Z");
  let made = 0;

  const hosts = fakeHosts({ now: () => now, kill: jobs.kill, reached: (moment) => reached.add(moment), accepted: ({ by }, sent) => violations.push(...wrongToSend(by, sent)) });
  const phaseOf = (title: string) => plan.find((phase) => titleOf(phase) === title);
  const runOf = (spec: string) => store.read().runs.find((run) => run.spec === spec)!;

  // Judged from the sessions that really exist, not from our rows.
  function wrongToSend(by: string, { title, cwd, wakes, tells }: Sent): string[] {
    const run = runOf(title.split(" ")[0]!);
    if (tells) return run.overseer === by ? [] : [`${by} told ${title} something, and ${run.overseer ?? "nobody"} directs that crew`];
    const { workers, queue, runs } = store.read();
    const placed = workers.filter((worker) => worker.kind === "execute" && ["starting", "uncertain", "started"].includes(worker.state));
    const canTake = ({ id, state, overseer, workers: most }: CrewRun) => state === "running" && overseer !== undefined && placed.filter((worker) => worker.run === id).length < most;
    const promised = queue.places.filter(({ demand, offeredUntil }) => (offeredUntil ?? 0) > now && runs.some((other) => other.id === demand.crew && other.id !== run.id && canTake(other))).length;
    // What a person resumes takes a slot whatever we promised or allowed.
    const everByHand = hosts.sessions.some(({ resumed }) => resumed);
    const phase = phaseOf(title);
    const others = [...hosts.sessions.filter((session) => hosts.alive(session) && !session.byHand), ...hosts.onItsWay()];
    const astray = store.read().workers.some((worker) => worker.astray && worker.cwd === cwd && worker.title !== title);
    return [
      ...(run.overseer !== by ? [`${by} started ${title}, and ${run.overseer ?? "nobody"} directs that crew`] : []),
      ...(run.state !== "running" ? [`${title} was started in a crew that is ${run.state}`] : []),
      ...(phase?.asked && !wakes ? [`${title} was started with a question open`] : []),
      ...(phase && phase.needs.some((need) => !plan.find(({ spec, id }) => spec === phase.spec && id === need)?.done) ? [`${title} was started before what it needs`] : []),
      ...(!everByHand && placed.length + promised > 6 ? [`${title} took a slot that was promised to another crew`] : []),
      ...(!everByHand && placed.filter((worker) => worker.run === run.id).length > run.workers ? [`${title} is one worker too many for ${run.id}`] : []),
      ...(others.some((other) => other.title === title) ? [`${title} was started twice`] : []),
      ...(astray ? [`${title} was started in the folder of a worker that came back`] : []),
    ];
  }

  function claimFact(worker: Worker): ClaimFact {
    const claim = claims.find(({ session }) => isSession(worker, session));
    return claim ? "held" : phaseOf(worker.title)?.done || phaseOf(worker.title)?.asked ? "released" : "none";
  }

  async function liveness(self: Process, worker: Worker): Promise<Liveness> {
    const [reading] = await hosts.hostFor(self, worker.host).list([{ id: worker.session ?? "", title: worker.title }]);
    const { facts } = reading!;
    return livenessOf(facts.runtime === "claude" ? { ...facts, claim: claimFact(worker) } : facts);
  }

  function ports(self: Process): LookAfterPorts {
    const claude = hosts.hostFor(self, "claude"), codex = hosts.hostFor(self, "codex");
    return {
      me: self.id, hosts: { claude, codex }, isGone: jobs.isGone, now: () => now, crews: () => store.read(),
      liveness: (worker) => liveness(self, worker),
      async measure({ title }) {
        await self.outside(`measure ${title}`);
        return { doneTasks: phaseOf(title)?.done ? ["1"] : [] };
      },
      known: ({ session, title }) => ({ id: session ?? "", title }),
      async place(worker) {
        return await self.outside(`place ${worker.title}`) === "good" ? { ok: true, value: { cwd: folderOf(plan, worker), branch: "feat/" + worker.spec, launch: { head: "c0ffee" } } } : { ok: false, reason: "its folder can't be made" };
      },
      request: async ({ title, cwd }) => ({ ok: true, value: { title, cwd: cwd ?? "", prompt: title } }),
      async lateSession({ host, title, cwd, sentAt, thread, digest }) {
        if (sentAt === undefined) return undefined;
        const found = await { claude, codex }[host].find({ title, cwd: cwd ?? "", sentAt: new Date(sentAt).toISOString(), ...(thread && digest && { thread: { id: thread, digest } }) }, true);
        return found.kind === "found" ? found.worker.id : undefined;
      },
    };
  }

  // Origin during one call. Unreachable, or it does what it is told and the answer gets lost.
  function originWith(luck: Luck): Pick<RemotePort, "remove" | "fetch"> {
    const offline = { kind: "offline", reason: "no answer" } as const;
    if (luck === "refused") return { remove: () => offline, fetch: () => ({ ok: false, reason: "no answer" }) };
    return { fetch: origin.fetch, remove: (...claim) => luck === "good" ? origin.remove(...claim) : (origin.remove(...claim), offline) };
  }

  const claimRow = ({ spec, phase }: ClaimRow): RowStore<ClaimRow> => {
    const same = (claim: ClaimRow) => claim.spec === spec && claim.phase === phase;
    return {
      read: () => claims.find(same),
      save(from, to) {
        if ((to || claims.some(same)) && JSON.stringify(claims.find(same)) !== JSON.stringify(from)) return "changed";
        claims = [...claims.filter((claim) => !same(claim)), ...(to ? [to] : [])];
        return undefined;
      },
    };
  };

  async function settleClaims(self: Process) {
    for (const claim of claims) {
      const session = hosts.sessions.find(({ id }) => id === claim.session);
      if (!session) continue;
      const seen = claim.releasing ? undefined : await liveness(self, { session: session.id, host: session.host, title: session.title } as Worker);
      const luck = await self.outside(`release ${session.title}`);
      const returning = store.read().workers.some((worker) => occupies(worker) && isSession(worker, session.id));
      const release = releaseOfEnded(claim, { machine: HERE, liveness: seen ?? { kind: "unknown", reason: "" }, left: { files: phaseOf(session.title)?.edits ?? 0, commits: 0 }, returning });
      const row = claimRow(claim);
      if (release.ok && (claim.releasing || row.save(claim, release.value) === undefined)) await runAction(row, releaseClaim(originWith(luck)));
    }
  }

  // Also the workers of other crews and of nobody. A crew whose overseer is gone would keep its slots otherwise.
  async function lookAfterAll(self: Process) {
    const recent = store.read().workers.filter((worker) => occupies(worker) || worker.astray || now - (worker.leftAt ?? 0) < HOUR);
    for (const { id } of recent) await runAction(workerRow(store, self.by, id), lookAfter(ports(self)));
  }

  function take(edit: (crews: Crews) => Admission): Result<Worker> {
    let admission: Admission | undefined;
    store.change((crews) => {
      admission = edit(crews);
      return admission.kind === "refused" ? { ok: false, reason: admission.reason } : { ok: true, value: admission.crews };
    });
    return admission?.kind === "admitted" ? { ok: true, value: admission.worker } : { ok: false, reason: admission?.reason ?? "" };
  }

  async function startWork(self: Process, runId: string) {
    const seen = store.read();
    const run = seen.runs.find(({ id }) => id === runId)!;
    const spec = run.spec!;
    const phases = wanted(plan, seen, run).map((target) => ({ kind: "execute" as const, target, title: titleOf({ spec, id: target }) }));
    const finished = plan.filter((phase) => phase.spec === spec).every(({ done }) => done);
    for (const work of finished ? [{ kind: "babysit" as const, target: "default", title: sitterTitle(spec) }] : phases) {
      await self.outside(`take a slot for ${work.title}`);
      const host = made % 2 ? "codex" : "claude";
      const taken = take((crews) => admit(crews, self.by, { id: `w${++made}`, project: PROJECT, run: runId, host, spec, sender: self.id, previous: lastOn(seen, { project: PROJECT, spec, ...work }), ...work }, now));
      if (taken.ok) await runAction(workerRow(store, self.by, taken.value.id), launch(ports(self)));
    }
  }

  const tick = (runId: string, by = store.read().runs.find(({ id }) => id === runId)!.overseer ?? "nobody") => jobs.start(by, async (self) => {
    await lookAfterAll(self);
    await settleClaims(self);
    await startWork(self, runId);
  });

  const message = (runId: string, workerId: string, resume: boolean) => {
    const by = store.read().runs.find(({ id }) => id === runId)!.overseer ?? "nobody";
    return jobs.start(by, async (self) => { await runAction(workerRow(store, by, workerId), tell(ports(self), { text: "go on", resume })); });
  };

  // What a session does with the claim on its phase, on origin and here.
  function takeClaim(session: Session): boolean {
    const phase = phaseOf(session.title);
    if (!phase || origin.offline) return false;
    if (claims.some((claim) => claim.session === session.id && !claim.releasing)) return true;
    const pushed = origin.push({ claim: { spec: phase.spec, phase: phase.id, sessionId: session.id, workspace: session.cwd, claimedAt: "" }, holder: { user: PERSON, host: HERE } }, { kind: "absent" });
    if (pushed.kind !== "pushed") return false;
    claims = [...claims.filter((claim) => claim.spec !== phase.spec || claim.phase !== phase.id),
      { project: PROJECT, spec: phase.spec, phase: phase.id, session: session.id, person: PERSON, machine: HERE, cwd: session.cwd, takenAt: "", sha: pushed.sha }];
    return true;
  }

  function giveClaimBack(session: Session) {
    const claim = claims.find((each) => each.session === session.id);
    if (!claim) return;
    if (claim.sha) origin.remove(claim.spec, claim.phase, claim.sha);
    claimRow(claim).save(claim, undefined);
  }

  return {
    plan, store, origin, jobs, hosts, violations, reached, runOf, phaseOf, take, tick, message, takeClaim, giveClaimBack,
    now: () => now,
    pass(ms: number) {
      now += ms;
      hosts.arriveOverdue();
    },
    editRun(id: string, change: (run: CrewRun) => Result<CrewRun>) {
      return store.change((crews) => {
        const changed = change(crews.runs.find((run) => run.id === id)!);
        return changed.ok ? { ok: true, value: { ...crews, runs: crews.runs.map((run) => run.id === id ? changed.value : run) } } : changed;
      });
    },
    describe: () => [
      ...store.read().runs.map(({ id, state, overseer }) => `  ${id} ${state}, directed by ${overseer ?? "nobody"}`),
      ...store.read().workers.map((worker) => `  ${worker.id} ${nameOf(worker)} · ${worker.state}${worker.astray ? " astray" : ""} · slot ${worker.slot ?? "-"} · ${worker.session ?? "no session"} · ${worker.leftWhy ?? ""}`),
      ...hosts.sessions.map(({ id, title, life, byHand }) => `  session ${id} ${title} ${life}${byHand ? " by hand" : ""}`),
      ...hosts.onItsWay().map(({ title }) => `  on its way: ${title}`),
    ].join("\n"),
  };
}
export type Computer = ReturnType<typeof computer>;
export type { Phase };
