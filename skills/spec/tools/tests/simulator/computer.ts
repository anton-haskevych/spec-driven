import { claimOfRow, type ClaimRow } from "../../claims/claim-row";
import { releaseOfEnded } from "../../claims/release-rules";
import { releaseOnRemote } from "../../claims/release";
import type { RemotePort } from "../../claims/remote";
import type { Result } from "../../core/result";
import { runAction, type RowStore } from "../../core/run-action";
import type { LookAfterPorts } from "../../crew/actions/look-after";
import { tell } from "../../crew/actions/message";
import { take as takePlace, tick as tickOf, type Choice } from "../../crew/actions/tick";
import { workerRow, type CrewStore } from "../../crew/actions/worker-row";
import { claimantOf } from "../../crew/claimant";
import { holderOf } from "../../crew/rules/claim-holder";
import { hostKey, isSession, nameOf, occupies, sameWork, type Crews, type CrewRun, type Worker } from "../../crew/rules/crews";
import { claimed, enter, enterInstead, takenOver, type Entrant } from "../../crew/rules/entering";
import type { Admission } from "../../crew/rules/slots";
import { livenessOfWorker } from "../../crew/worker-liveness";
import { appOf } from "../../runtime/identity";
import type { Liveness } from "../../runtime/liveness";
import { fakeRemote, pushTo } from "../fake-remote";
import { crewsInMemory } from "./crews-in-memory";
import { fakeHosts, names, type Sent, type Session } from "./fake-hosts";
import { editsIn, folderOf, newPlan, PROJECT, sitterTitle, titleOf, wanted, type Phase } from "./plan";
import { processes, type Luck, type Process } from "./processes";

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
    const placed = workers.filter((worker) => worker.kind === "execute" && !worker.cloud && ["starting", "uncertain", "started"].includes(worker.state));
    const canTake = ({ id, state, overseer, workers: most }: CrewRun) => state === "running" && overseer !== undefined && placed.filter((worker) => worker.run === id).length < most;
    const promised = queue.places.filter(({ demand, offeredUntil }) => (offeredUntil ?? 0) > now && runs.some((other) => other.id === demand.crew && other.id !== run.id && canTake(other))).length;
    // What a person resumes takes a slot whatever we promised or allowed.
    const everByHand = hosts.sessions.some(({ resumed }) => resumed);
    const phase = phaseOf(title);
    // A message starts nobody when its session runs, and a second one goes to the same session. That can only be needed
    // when a person woke it before the first one did.
    const isNote = (other: Sent) => other.tells ?? (other.wakes && wakes && everByHand);
    const others = [...hosts.sessions.filter((session) => hosts.alive(session) && !session.byHand), ...hosts.onItsWay().filter((other) => !isNote(other))];
    const astray = store.read().workers.some((worker) => worker.astray && worker.cwd === cwd && worker.title !== title);
    return [
      ...(run.overseer !== by ? [`${by} started ${title}, and ${run.overseer ?? "nobody"} directs that crew`] : []),
      ...(run.state !== "running" ? [`${title} was started in a crew that is ${run.state}`] : []),
      ...(phase?.done && !wakes ? [`${title} was started again after it was done`] : []),
      ...(phase?.asked && !wakes ? [`${title} was started with a question open`] : []),
      ...(phase && phase.needs.some((need) => !plan.find(({ spec, id }) => spec === phase.spec && id === need)?.done) ? [`${title} was started before what it needs`] : []),
      ...(!everByHand && placed.length + promised > 6 ? [`${title} took a slot that was promised to another crew`] : []),
      ...(!everByHand && placed.filter((worker) => worker.run === run.id).length > run.workers ? [`${title} is one worker too many for ${run.id}`] : []),
      ...(others.some((other) => other.title === title) ? [`${title} was started twice`] : []),
      ...(astray ? [`${title} was started in the folder of a worker that came back`] : []),
    ];
  }

  async function liveness(self: Process, worker: Worker): Promise<Liveness> {
    const [reading] = await hosts.hostFor(self, hostKey(worker)).list([{ id: worker.session ?? "", title: worker.title }]);
    return livenessOfWorker(worker, reading!, claims, now);
  }

  function ports(self: Process): LookAfterPorts {
    const hostOf = (worker: Worker) => hosts.hostFor(self, hostKey(worker));
    return {
      me: self.id, hostOf, isGone: jobs.isGone, now: () => now, crews: () => store.read(),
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
      async lateSession(worker) {
        const { title, cwd, sentAt, thread, digest } = worker;
        if (sentAt === undefined) return undefined;
        const found = await hostOf(worker).find({ title, cwd: cwd ?? "", sentAt: new Date(sentAt).toISOString(), ...(thread && digest && { thread: { id: thread, digest } }) }, true);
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
      const holder = claimantOf(store.read().workers, PROJECT, claimOfRow(claim));
      const seen: Liveness = claim.releasing ? { kind: "unknown", reason: "" } : await liveness(self, holder);
      const luck = await self.outside(`release ${holder.title}`);
      const release = releaseOfEnded(claim, { machine: HERE, left: { files: editsIn(plan, claim.cwd), commits: 0 }, ...holderOf(store.read(), claim, holder, seen) });
      const row = claimRow(claim);
      if (!release.ok || (!claim.releasing && row.save(claim, release.value) !== undefined)) continue;
      const now = row.read();
      if (now && releaseOnRemote(originWith(luck), now).kind === "gone") row.save(now, undefined);
    }
  }

  const take = (ask: (crews: Crews) => Admission) => takePlace(store, ask);

  // What this crew would start, with the board as it is after it was read.
  async function choose(self: Process, runId: string, crews: Crews): Promise<Choice[]> {
    await self.outside("read the board");
    const run = crews.runs.find(({ id }) => id === runId)!;
    const spec = run.spec!;
    const finished = plan.filter((phase) => phase.spec === spec).every(({ done }) => done);
    const works = finished ? [{ kind: "babysit" as const, target: "default", title: sitterTitle(spec) }]
      : wanted(plan, crews, run).map((target) => ({ kind: "execute" as const, target, title: titleOf({ spec, id: target }) }));
    // Time passes between reading the board and the first start.
    await self.outside("look at the folders");
    return works.map((work) => ({ project: PROJECT, spec, host: made++ % 2 ? "codex" : "claude", ...work }));
  }

  const tick = (runId: string, by = store.read().runs.find(({ id }) => id === runId)!.overseer ?? "nobody") => jobs.start(by, async (self) => {
    await tickOf({ by, store, workers: ports(self), settle: () => settleClaims(self), choose: (crews) => choose(self, runId, crews), newId: () => `w${++made}`, atOnce: 1 }, runId);
  });

  const message = (runId: string, workerId: string, resume: boolean) => {
    const by = store.read().runs.find(({ id }) => id === runId)!.overseer ?? "nobody";
    return jobs.start(by, async (self) => { await runAction(workerRow(store, by, workerId), tell(ports(self), { text: "go on", resume })); });
  };

  const entrantOf = (session: Session, { spec, id }: Phase): Entrant =>
    ({ project: PROJECT, kind: "execute", spec, target: id, id: `w${++made}`, host: appOf(session.id), title: titleOf({ spec, id }), listedAs: session.title, session: session.id, cwd: session.cwd });

  const othersRow = (by: Entrant) => store.read().workers.find((worker) => occupies(worker) && sameWork(worker, by) && !isSession(worker, by.session));

  // It has the claim, so whoever is on the phase leaves. A command changes only the row it saw before it asked origin.
  function changeRows(session: Session, phase: Phase, seen?: Worker) {
    const by = entrantOf(session, phase), from = othersRow(by);
    if ((from && from.state !== "started") || (seen && from?.id !== seen.id)) return;
    if (take((crews) => from ? enterInstead(crews, takenOver(from, {}, now), by, now) : enter(crews, by, now)).kind !== "admitted") return;
    delete session.halfWay;
    for (const other of hosts.sessions) if (from?.session !== undefined && names(from.session, other.id)) other.gaveBack = true;
  }

  // A person tells a session to take a phase over from one that runs. Its process can die at every step.
  const takeAway = (session: Session, phase: Phase) => jobs.start(session.id, async (self) => {
    const by = entrantOf(session, phase), from = othersRow(by);
    if (from?.state !== "started" || (await liveness(self, from)).kind !== "running" || enterInstead(store.read(), takenOver(from, {}, now), by, now).kind !== "admitted") return;
    if (await self.outside(`take ${titleOf(phase)} away`) !== "good" || origin.offline) return;
    const had = claims.find((claim) => claim.spec === phase.spec && claim.phase === phase.id);
    const pushed = pushTo(origin, { claim: { spec: phase.spec, phase: phase.id, sessionId: session.id, workspace: session.cwd, claimedAt: "" }, holder: { user: PERSON, host: HERE } }, had?.sha ? { kind: "at", sha: had.sha } : { kind: "absent" });
    if (pushed.kind !== "pushed") return;
    claims = [...claims.filter((claim) => claim !== had), { project: PROJECT, spec: phase.spec, phase: phase.id, session: session.id, person: PERSON, machine: HERE, cwd: session.cwd, takenAt: "", sha: pushed.sha }];
    // Whoever lost it hears that and works on nothing of it any more.
    for (const other of hosts.sessions) if (other.title === titleOf(phase)) {
      other.title = "a talk about what it lost";
      delete other.claimedIn;
    }
    Object.assign(session, { title: titleOf(phase), halfWay: true, claimedIn: session.turns });
    await self.outside("change the rows");
    changeRows(session, phase, from);
  });

  // What a session does with the claim on its phase, on origin and here.
  function takeClaim(session: Session): boolean {
    const phase = phaseOf(session.title);
    if (!phase || origin.offline) return false;
    if (session.halfWay) changeRows(session, phase);
    const entered = take((crews) => enter(crews, entrantOf(session, phase), now));
    if (entered.kind !== "admitted") return false;
    const worker = entered.worker.id;
    const holds = pushClaim(session, phase);
    if (holds) store.change((crews) => ({ ok: true, value: { ...crews, workers: crews.workers.map((each) => each.id === worker ? claimed(each, now) : each) } }));
    return holds;
  }

  function pushClaim(session: Session, phase: Phase): boolean {
    if (claims.some((claim) => claim.session === session.id && !claim.releasing)) return true;
    const pushed = pushTo(origin, { claim: { spec: phase.spec, phase: phase.id, sessionId: session.id, workspace: session.cwd, claimedAt: "" }, holder: { user: PERSON, host: HERE } }, { kind: "absent" });
    if (pushed.kind !== "pushed") return false;
    claims = [...claims.filter((claim) => claim.spec !== phase.spec || claim.phase !== phase.id),
      { project: PROJECT, spec: phase.spec, phase: phase.id, session: session.id, person: PERSON, machine: HERE, cwd: session.cwd, takenAt: "", sha: pushed.sha }];
    session.claimedIn = session.turns;
    return true;
  }

  function giveClaimBack(session: Session) {
    delete session.claimedIn;
    const claim = claims.find((each) => each.session === session.id);
    if (!claim) return;
    if (claim.sha) origin.remove(claim.spec, claim.phase, claim.sha);
    claimRow(claim).save(claim, undefined);
  }

  return {
    plan, store, origin, jobs, hosts, violations, reached, runOf, phaseOf, take, tick, message, takeClaim, claimFor: pushClaim, takeAway, giveClaimBack,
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
