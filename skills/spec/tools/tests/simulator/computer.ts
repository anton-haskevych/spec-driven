import { claimOfRow, type ClaimRow } from "../../claims/claim-row";
import { releaseOfEnded } from "../../claims/release-rules";
import { releaseOnRemote } from "../../claims/release";
import type { Lease, RemotePort } from "../../claims/remote";
import type { Result } from "../../core/result";
import { runAction, type RowStore } from "../../core/run-action";
import { carryAll } from "../../crew/actions/carry-cloud";
import { closedWork } from "../../crew/closed-work";
import type { TickPorts } from "../../crew/actions/tick";
import { tell } from "../../crew/actions/message";
import { take as takePlace, tick as tickOf, type Choice } from "../../crew/actions/tick";
import { workerRow, type CrewStore } from "../../crew/actions/worker-row";
import { claimantOf } from "../../crew/claimant";
import { holderOf, waitsForBoard } from "../../crew/rules/claim-holder";
import { hostKey, nameOf, occupies, type Crews, type CrewRun, type Worker } from "../../crew/rules/crews";
import { enterInstead, takenOver, type Entrant } from "../../crew/rules/entering";
import { livenessOfWorker } from "../../crew/worker-liveness";
import { appOf } from "../../runtime/identity";
import type { Liveness } from "../../runtime/liveness";
import { fakeRemote, pushTo } from "../fake-remote";
import { observedCloud } from "../../crew/cloud-observer";
import type { Admission } from "../../crew/rules/slots";
import { cloudPlaces } from "./cloud-launch";
import { overseerAsks } from "./overseer-asks";
import { cloudPorts } from "./cloud-ports";
import { cloudWorld } from "./cloud-world";
import { crewsInMemory } from "./crews-in-memory";
import { claimPlaces, otherWorker } from "./claim-places";
import { fakeHosts, type Session } from "./fake-hosts";
import { editsIn, folderOf, isForCrews, newPlan, PROJECT, sitterTitle, titleOf, wanted, type Phase } from "./plan";
import { fillingChoices } from "./filling-choices";
import { outsideChanges, RESTART_RULES, type RestartRules } from "./outside-changes";
import { processes, type Luck, type Process } from "./processes";
import { wrongToSend } from "./wrong-to-send";

const HERE = "mac", PERSON = "anton";
export const newRuns = (): CrewRun[] => ["alpha", "beta"].map((spec, at) =>
  ({ id: "crew-" + spec, project: PROJECT, commonDir: "/crm/.git", spec, overseer: `o${at + 1}`, runner: PERSON, state: "running", workers: 4 - at, babysitters: 1, startedAt: at }));

type Claimant = Pick<Session, "id" | "cwd" | "turns" | "claimedIn">;
export interface Start { runs: readonly CrewRun[]; workers?: readonly Worker[] }

// One computer with two crews: real rules and actions, everything around them made up. `violations` holds what was seen
// going wrong at the moment it happened.
export function computer(crewsOf: (initial: Start, claims: () => readonly ClaimRow[]) => CrewStore = crewsInMemory, start: Start = { runs: newRuns() }, rules: RestartRules = RESTART_RULES) {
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
  const outside = outsideChanges({ store, now: () => now, rules, violations, named });

  const hosts = fakeHosts({ now: () => now, cloud: () => cloud, runs: () => store.read().runs, kill: jobs.kill, reached: (moment) => reached.add(moment),
    accepted: ({ by }, sent) => violations.push(...wrongToSend({ store, hosts, plan, now }, by, sent), ...outside.wrongToStart(sent)) });
  const phaseOf = (title: string) => plan.find((phase) => titleOf(phase) === title);
  const kindOf = ({ title }: Worker) => { const work = phaseOf(title)?.work; return work && { work }; };
  const runOf = (spec: string) => store.read().runs.find((run) => run.spec === spec)!;

  // As crew/worker-ports.ts picks and joins them.
  function hostOf(self: Process, worker: Worker) {
    const key = hostKey(worker);
    switch (key) {
      case "claude": case "codex": return hosts.hostFor(self, key);
      case "codex-cloud": throw Error("the picker cannot start Codex Cloud yet");
      case "claude-cloud": return observedCloud(hosts.cloudHost(self), worker, cloud.sight);
    }
  }

  async function liveness(self: Process, worker: Worker): Promise<Liveness> {
    const [reading] = await hostOf(self, worker).list([{ id: worker.session ?? "", title: worker.title }]);
    return livenessOfWorker(worker, reading!, claims, now);
  }

  function ports(self: Process): TickPorts["workers"] {
    const inCloud = cloudPlaces(self, { cloud, plan, store, now: () => now, isOffline: () => origin.offline, claimFor: ({ session = "", cwd = "" }, phase) => pushClaim({ id: session, cwd, turns: 1 }, phase) });
    return {
      me: self.id, hostOf: (worker) => hostOf(self, worker), isGone: jobs.isGone, now: () => now, crews: () => store.read(),
      liveness: (worker) => liveness(self, worker),
      reconcile({ spec, target, cloud: attempt, branch }) {
        if (origin.offline || origin.refs.has(spec + "/" + target) || !attempt || cloud.branches.has(attempt.branch)
          || (attempt.base && (!branch || cloud.branches.get(branch) !== attempt.base)))
          return { ok: false, reason: "origin has not cleared the launch" };
        return { ok: true, value: undefined };
      },
      async measure(worker) {
        await self.outside(`measure ${worker.title}`);
        const phase = phaseOf(worker.title);
        return (phase && outside.foundAtEnd(phase, worker)) ?? { doneTasks: phase?.done ? ["1"] : [] };
      },
      known: ({ session, title }) => ({ id: session ?? "", title }),
      async place(worker) {
        if (worker.cloud) return inCloud.place(worker);
        return await self.outside(`place ${worker.title}`) === "good" ? { ok: true, value: { cwd: folderOf(plan, worker), branch: "feat/" + worker.spec, launch: { head: "c0ffee", ...kindOf(worker) } } } : { ok: false, reason: "its folder can't be made" };
      },
      instructionsFor: () => ({ ok: true, value: { ids: [], lines: [] } }),
      request: async (worker) => worker.cloud ? inCloud.request(worker, []) : { ok: true, value: { title: worker.title, cwd: worker.cwd ?? "", prompt: worker.title } },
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
      // It goes by the exact claim. Somebody else's can be there by now.
      if (now?.session === claim.session && releaseOnRemote(originWith(luck), now).kind === "gone") row.save(now, undefined);
    }
  }

  const take = (ask: (crews: Crews) => Admission) => takePlace(store, ask);

  async function choose(self: Process, runId: string, crews: Crews): Promise<Iterable<Choice>> {
    const { stoodDown, movesToCloud } = closedWork({ ok: true, value: crews.workers }, []);
    if (await self.outside("read the board") === "good" && !origin.offline) cloud.round();
    const run = crews.runs.find(({ id }) => id === runId)!;
    const spec = run.spec;
    // As in deliveryNotices, the last task can land before its worker hands back the phase.
    const finished = !!spec && plan.filter((phase) => phase.spec === spec && isForCrews(phase)).every(({ done }) => done)
      && !crews.claims.some(claim => claim.spec === spec)
      && !crews.workers.some(worker => worker.spec === spec && worker.kind === "execute" && occupies(worker));
    const works = finished ? [{ spec, kind: "babysit" as const, target: "default", title: sitterTitle(spec) }]
      : wanted(plan, crews, run).filter(work => !stoodDown(work) && !movesToCloud(work)?.isHeld && !outside.isStopped(crews.workers, phaseOf(titleOf({ spec: work.spec, id: work.phase }))!))
        .map(({ spec, phase: target }) => ({ spec, kind: "execute" as const, target, title: titleOf({ spec, id: target }), ...(movesToCloud({ spec, phase: target }) && { cloud: true as const }) }));
    // Time passes between reading the board and the first start.
    await self.outside("look at the folders");
    const inCloud = (work: object) => "cloud" in work;
    const choices = works.toSorted((a, b) => Number(inCloud(b)) - Number(inCloud(a))).map((work) => ({ project: PROJECT, host: made++ % 2 && !inCloud(work) ? "codex" as const : "claude" as const, ...work }));
    return (run.cloudWorkers || run.cloudRefill) && !finished ? fillingChoices({ plan, store, cloud, crews, run, now: () => now, moves: choices.filter(inCloud), hostHere: () => made++ % 2 ? "codex" : "claude" }) : choices;
  }

  const tick = (runId: string, by = store.read().runs.find(({ id }) => id === runId)!.overseer ?? "nobody") => jobs.start(by, async (self) => {
    const workers = ports(self);
    await tickOf({ by, store, workers, carry: async onClosed => void await carryAll(cloudPorts(self, { cloud, jobs, store, reached, workers }), { store, by, run: runId }, onClosed), settle: () => settleClaims(self), choose: (crews) => choose(self, runId, crews), newId: () => `w${++made}`, atOnce: 1 }, runId);
  });

  const asks = overseerAsks({ store, plan, jobs, cloud, reached, ports, settleClaims, named, now: () => now, newId: () => `${String(++made).padStart(8, "0")}-named` });
  const message = (runId: string, workerId: string, resume: boolean) => {
    const by = store.read().runs.find(({ id }) => id === runId)!.overseer ?? "nobody";
    return jobs.start(by, async (self) => { await runAction(workerRow(store, by, workerId), tell(ports(self), { text: "go on", resume })); });
  };

  const entrantOf = (session: Session, { spec, id }: Phase): Entrant =>
    ({ project: PROJECT, kind: "execute", spec, target: id, id: `w${++made}`, host: appOf(session.id), title: titleOf({ spec, id }), listedAs: session.title, session: session.id, cwd: session.cwd });

  const places = claimPlaces(store, hosts, () => now);
  const workOf = (session: Session) => session.pendingPhase ?? phaseOf(session.title);

  // A person tells a session to take a phase over from one that runs. Its process can die at every step.
  const takeAway = (session: Session, phase: Phase) => jobs.start(session.id, async (self) => {
    const by = entrantOf(session, phase);
    const from = otherWorker(store.read(), by);
    const observed = claimOn(phase)?.sha;
    if (from?.state !== "started" || (await liveness(self, from)).kind !== "running" || enterInstead(store.read(), takenOver(from, {}, now), by, now).kind !== "admitted") return;
    if (await self.outside(`take ${titleOf(phase)} away`) !== "good" || origin.offline) return;
    const sha = pushWithLease(session, phase, observed ? { kind: "at", sha: observed } : { kind: "absent" });
    if (!sha) return;
    session.pendingPhase = phase;
    await self.outside("change the rows");
    places.complete(session, by, from, sha);
  });

  function takeClaim(session: Session): boolean {
    const phase = workOf(session);
    if (!phase || origin.offline) return false;
    return places.request(session, entrantOf(session, phase), () => pushClaim(session, phase));
  }

  const claimOn = (phase: Phase) => claims.find(claim => claim.spec === phase.spec && claim.phase === phase.id);
  function pushClaim(session: Claimant, phase: Phase): boolean {
    const current = claimOn(phase);
    return current ? current.session === session.id && !current.releasing : pushWithLease(session, phase, { kind: "absent" }) !== undefined;
  }

  function pushWithLease(session: Claimant, phase: Phase, lease: Lease): string | undefined {
    const pushed = pushTo(origin, { claim: { spec: phase.spec, phase: phase.id, sessionId: session.id, workspace: session.cwd, claimedAt: "" }, holder: { user: PERSON, host: HERE } }, lease);
    if (pushed.kind !== "pushed") return undefined;
    claims = [...claims.filter((claim) => claim.spec !== phase.spec || claim.phase !== phase.id),
      { project: PROJECT, spec: phase.spec, phase: phase.id, session: session.id, person: PERSON, machine: HERE, cwd: session.cwd, takenAt: "", sha: pushed.sha }];
    session.claimedIn = session.turns;
    return pushed.sha;
  }

  function giveClaimBack(session: Session) {
    delete session.claimedIn;
    const claim = claims.find((each) => each.session === session.id);
    if (!claim) return;
    if (claim.sha) origin.remove(claim.spec, claim.phase, claim.sha);
    claimRow(claim).save(claim, undefined);
  }

  return {
    plan, store, origin, cloud, jobs, hosts, violations, reached, runOf, workOf, take, tick, ...asks, named, outside, message, takeClaim, claimFor: pushClaim, takeAway, giveClaimBack,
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
