import { claimOfRow, type ClaimRow } from "../../claims/claim-row";
import { releaseOfEnded } from "../../claims/release-rules";
import { releaseOnRemote } from "../../claims/release";
import type { RemotePort } from "../../claims/remote";
import type { Result } from "../../core/result";
import { runAction, type RowStore } from "../../core/run-action";
import { carryAll } from "../../crew/actions/carry-cloud";
import { askToLeave } from "../../crew/actions/leave-cloud";
import { closedWork } from "../../crew/closed-work";
import type { LookAfterPorts } from "../../crew/actions/look-after";
import { tell } from "../../crew/actions/message";
import { lookAfterAll, take as takePlace, tick as tickOf, type Choice } from "../../crew/actions/tick";
import { workerRow, type CrewStore } from "../../crew/actions/worker-row";
import { claimantOf } from "../../crew/claimant";
import { holderOf, waitsForBoard } from "../../crew/rules/claim-holder";
import { hostKey, isSession, nameOf, occupies, sameWork, type Crews, type CrewRun, type Worker } from "../../crew/rules/crews";
import { claimed, enter, enterInstead, takenOver, type Entrant } from "../../crew/rules/entering";
import { livenessOfWorker } from "../../crew/worker-liveness";
import { appOf } from "../../runtime/identity";
import type { Liveness } from "../../runtime/liveness";
import { fakeRemote, pushTo } from "../fake-remote";
import { launch } from "../../crew/actions/launch";
import { observedCloud } from "../../crew/cloud-observer";
import { admit, lastOn, type Admission } from "../../crew/rules/slots";
import { cloudPlaces } from "./cloud-launch";
import { cloudPorts } from "./cloud-ports";
import { cloudWorld } from "./cloud-world";
import { crewsInMemory } from "./crews-in-memory";
import { fakeHosts, names, type Session } from "./fake-hosts";
import { editsIn, folderOf, newPlan, PROJECT, sitterTitle, titleOf, wanted, type Phase } from "./plan";
import { processes, type Luck, type Process } from "./processes";
import { wrongToSend } from "./wrong-to-send";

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
  let now = Date.parse("2026-12-23T10:00:00Z");
  const cloud = cloudWorld(plan, () => store.read().workers, violations, () => now);
  const reached = new Set<string>();
  // The rows of those that a person asked for.
  const named = new Set<string>();
  let made = 0;

  const hosts = fakeHosts({ now: () => now, cloud: () => cloud, kill: jobs.kill, reached: (moment) => reached.add(moment), accepted: ({ by }, sent) => violations.push(...wrongToSend({ store, hosts, plan, now }, by, sent)) });
  const phaseOf = (title: string) => plan.find((phase) => titleOf(phase) === title);
  const runOf = (spec: string) => store.read().runs.find((run) => run.spec === spec)!;

  // As crew/worker-ports.ts picks and joins them.
  function hostOf(self: Process, worker: Worker) {
    const key = hostKey(worker);
    switch (key) {
      case "claude": case "codex": return hosts.hostFor(self, key);
      case "claude-cloud": return observedCloud(hosts.cloudHost(self), worker, cloud.sight);
    }
  }

  async function liveness(self: Process, worker: Worker): Promise<Liveness> {
    const [reading] = await hostOf(self, worker).list([{ id: worker.session ?? "", title: worker.title }]);
    return livenessOfWorker(worker, reading!, claims, now);
  }

  function ports(self: Process): LookAfterPorts {
    const inCloud = cloudPlaces(self, { cloud, plan, store, now: () => now, isOffline: () => origin.offline, claimFor: ({ session = "", cwd = "" }, phase) => pushClaim({ id: session, cwd, turns: 1 }, phase) });
    return {
      me: self.id, hostOf: (worker) => hostOf(self, worker), isGone: jobs.isGone, now: () => now, crews: () => store.read(),
      liveness: (worker) => liveness(self, worker),
      async measure({ title }) {
        await self.outside(`measure ${title}`);
        return { doneTasks: phaseOf(title)?.done ? ["1"] : [] };
      },
      known: ({ session, title }) => ({ id: session ?? "", title }),
      async place(worker) {
        if (worker.cloud) return inCloud.place(worker);
        return await self.outside(`place ${worker.title}`) === "good" ? { ok: true, value: { cwd: folderOf(plan, worker), branch: "feat/" + worker.spec, launch: { head: "c0ffee" } } } : { ok: false, reason: "its folder can't be made" };
      },
      request: async (worker) => worker.cloud ? inCloud.request(worker) : { ok: true, value: { title: worker.title, cwd: worker.cwd ?? "", prompt: worker.title } },
      async lateSession(worker) {
        const { title, cwd, sentAt, thread, digest } = worker;
        if (sentAt === undefined) return undefined;
        const found = await hostOf(self, worker).find({ title, cwd: cwd ?? "", sentAt: new Date(sentAt).toISOString(), ...(thread && digest && { thread: { id: thread, digest } }) }, true);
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
      if (waitsForBoard(cloud.unsent(), ({ by, spec }) => by === claim.session && spec === claim.spec)) continue;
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
    const { stoodDown, movesToCloud } = closedWork({ ok: true, value: crews.workers }, []);
    if (await self.outside("read the board") === "good" && !origin.offline) cloud.round();
    const run = crews.runs.find(({ id }) => id === runId)!;
    const spec = run.spec!;
    const finished = plan.filter((phase) => phase.spec === spec).every(({ done }) => done);
    const works = finished ? [{ kind: "babysit" as const, target: "default", title: sitterTitle(spec) }]
      : wanted(plan, crews, run).filter((phase) => !stoodDown({ spec, phase }) && !movesToCloud({ spec, phase })?.isHeld)
        .map((target) => ({ kind: "execute" as const, target, title: titleOf({ spec, id: target }), ...(movesToCloud({ spec, phase: target }) && { cloud: true as const }) }));
    // Time passes between reading the board and the first start.
    await self.outside("look at the folders");
    // Those need no slot, so they come first.
    const inCloud = (work: object) => "cloud" in work;
    return works.toSorted((a, b) => Number(inCloud(b)) - Number(inCloud(a))).map((work) => ({ project: PROJECT, spec, host: made++ % 2 && !inCloud(work) ? "codex" : "claude", ...work }));
  }

  const tick = (runId: string, by = store.read().runs.find(({ id }) => id === runId)!.overseer ?? "nobody") => jobs.start(by, async (self) => {
    const workers = ports(self);
    await tickOf({ by, store, workers, carry: async () => void await carryAll(cloudPorts(self, { cloud, jobs, store, reached, workers }), { store, by, run: runId }), settle: () => settleClaims(self), choose: (crews) => choose(self, runId, crews), newId: () => `w${++made}`, atOnce: 1 }, runId);
  });

  // `crew launch execute …`: the overseer names a phase because a person asked for it.
  const launchInCloud = (runId: string, which: number) => launchNamed(runId, which, true);
  const launchNamed = (runId: string, which: number | string, cloud: boolean, by = store.read().runs.find(({ id }) => id === runId)!.overseer ?? "nobody") => jobs.start(by, async (self) => {
    const workers = ports(self);
    await lookAfterAll({ by, store, workers });
    await settleClaims(self);
    const seen = store.read(), run = seen.runs.find(({ id }) => id === runId)!, free = wanted(plan, seen, run);
    const target = typeof which === "string" ? free.find((id) => id === which) : free[which % Math.max(1, free.length)];
    if (target === undefined || seen.claims.some((claim) => claim.spec === run.spec && claim.phase === target)) return;
    const work = { project: PROJECT, kind: "execute", spec: run.spec!, target } as const;
    const id = `${String(++made).padStart(8, "0")}-named`;
    const taken = take((crews) => admit(crews, by, { ...work, id, run: runId, host: "claude", title: titleOf({ spec: work.spec, id: target }), sender: self.id, previous: lastOn(seen, work), ...(cloud && { cloud }) }, now));
    named.add(id);
    if (taken.kind === "admitted") await runAction(workerRow(store, by, id), launch(workers));
  });
  // `crew give-up` or `crew launch` without --cloud, for a worker in the cloud. Without an overseer nobody ticks for that crew.
  const leaveCloud = (id: string, why: "stopped" | "back") => {
    const { run = "" } = store.read().workers.find((worker) => worker.id === id)!, by = store.read().runs.find((each) => each.id === run)?.overseer;
    return jobs.start(by ?? "nobody", async (self) => {
      const workers = ports(self), row = workerRow(store, by ?? "nobody", id), { mind } = cloud.lineOf(row.read()!);
      await askToLeave(workers, row, { why }, { confirmed: Math.max(0, ...mind.known), atOnce: by === undefined });
      if (by === undefined) await carryAll(cloudPorts(self, { cloud, jobs, store, reached, workers }), { store, by: "nobody", run });
    });
  };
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

  function pushClaim(session: Pick<Session, "id" | "cwd" | "turns" | "claimedIn">, phase: Phase): boolean {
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
    plan, store, origin, cloud, jobs, hosts, violations, reached, runOf, phaseOf, take, tick, launchInCloud, launchNamed, leaveCloud, named, message, takeClaim, claimFor: pushClaim, takeAway, giveClaimBack,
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
