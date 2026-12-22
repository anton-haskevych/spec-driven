import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { readFileSync, realpathSync, unlinkSync } from "node:fs";
import { basename, join } from "node:path";
import { stateDirIn } from "../core/git";
import type { Runner } from "../core/run";
import { checkWorkerAnswer, managedCheck } from "./support/crew/managed-tick";
import { managedWait } from "./support/crew/managed-wait";
import { managedWorldReader } from "./support/crew/managed-world";
import { recoverWorkerLaunch } from "./support/crew/simulated-reservations";
import { reservationOf } from "../crew/reservations-document";
import { questionDocPath } from "../plan/kinds";
import { planSourceOf } from "../plan/read-plans";
import { serializeDoc } from "../record/document";
import { META_PATH, RECORD_LAYOUT } from "../record/layout";
import { viewWith } from "../record/view";
import { scheduleWorld } from "./support/runtime/codex/world-schedule";
import { sessionDocPath } from "../sessions/session-doc";
import { observer } from "./crew-observer-fixture";
import { unwrap } from "./crew-tick-fixture";
import { worldFixture } from "./crew-world-schedule-fixture";
import { fakeClock } from "./fake-clock";
import type { TestRepo } from "./git-repo";
import { check } from "./pr-factories";
import { questionDoc, sessionDoc } from "./record-factories";
import { runtimeSession } from "./runtime-claim-factories";
import { createTree, type Tree } from "./tree";

export function worldScheduleChecks(create: (prefix: string) => TestRepo, runner: Runner) {
  test.each(["claude", "codex"])("private %s held PR waits for release and keeps later changes visible", async host => {
    const tree = createTree("crew-review-");
    const repo = create("crew-review-");
    try {
      const branch = "feat/alpha-pr-a";
      const worker = repo.addWorktree("pr", branch);
      worker.write("feature.txt", "ready");
      worker.commitAll("complete group A");
      worker.git("push", "origin", branch);
      const refs = repo.git("ls-remote", "origin");
      const head = worker.git("rev-parse", "HEAD");
      const base = { url: repo.origin, branch: "main", head: repo.git("rev-parse", "HEAD") };
      const f = worldFixture(tree, {
        sitter: true, repo: { common: join(repo.dir, ".git"), projectDir: realpathSync(repo.dir), runner },
        checkout: { path: realpathSync(worker.dir), head, base },
      });
      f.choice.host = host;
      f.choice.hold = true;
      f.sample.projectShip = "auto";
      expect(unwrap(await f.tick())).toMatchObject([{ state: "owned" }]);
      const [saved] = await f.stored();
      if (saved?.state !== "owned") throw Error("expected one held PR worker");
      const { handle } = saved;
      expect(handle.session.source.runtime).toBe(host);
      const pr = f.sample.checkouts[0]!.pr!;
      const { prs } = f.sample.inputs;
      if (prs === "local" || !prs.ok) throw Error("missing listed PR");
      const row = prs.value[0]!;
      const completion = { handle, text: "Merged #999", facts: { kind: "babysit" as const, claimLive: false } };
      const { port } = observer(handle, {
        activity: "completed", children: { foreground: "clear", yielded: "clear", descendants: "clear" }, completion,
      });
      const observers = [port];
      f.sample.held = [f.choice.target];
      const clock = fakeClock();
      const sleep = clock.sleep;
      clock.sleep = async ms => {
        await sleep(ms);
        f.sample.held = [];
        pr.checks = [check()];
        row.labels = pr.labels = ["hold-for-review"];
      };
      const read = managedWorldReader([], f.deps.read);
      const wake = unwrap(await managedWait(f.input, { read, observers }, { clock, intervalMs: 10, timeoutMs: 30 }));
      expect(clock.sleeps).toEqual([10]);
      expect(wake).toMatchObject({ settled: true, value: { kind: "close-out", workers: [{
        capacity: "hold", verdict: { kind: "ok", report: "PR #13 held for review at " + head },
      }] } });
      f.reassign("taras");
      expect(await scheduleWorld(f.input, [f.choice], { ...f.deps, observers })).toMatchObject({
        ok: true, value: [], check: { kind: "attention", workers: [{ capacity: "hold" }] },
      });
      f.reassign("anton");
      row.review = pr.review = "changes-requested";
      pr.reviewedHead = head;
      expect(await scheduleWorld(f.input, [f.choice], { ...f.deps, observers })).toMatchObject({
        ok: true, value: [], check: { kind: "attention", reviews: [{ reason: "changes-requested", head, number: 13 }] },
      });
      expect(await f.stored()).toEqual([saved]);
      expect(repo.git("ls-remote", "origin")).toBe(refs);
    } finally {
      repo.cleanup();
      tree.cleanup();
    }
  }, 30_000);

  test.each(["claude", "codex"])("private %s crew wait, check and tick share proof across linked checkouts", async host => {
    const tree = createTree("crew-proof-");
    const repo = create("crew-proof-");
    try {
      const common = join(repo.dir, ".git");
      const linked = repo.addWorktree("linked", "next");
      const controller = (dir: string) => worldFixture(tree, { repo: { common, projectDir: realpathSync(dir), runner } });
      const first = controller(repo.dir);
      const next = controller(linked.dir);
      const refs = repo.git("ls-remote", "origin");
      first.choice.host = host;
      expect(unwrap(await first.tick())).toMatchObject([{ state: "owned" }]);
      const [owned] = await next.stored();
      if (owned?.state !== "owned") throw Error("expected a shared worker");
      const file = stateDirIn(common, "crew", "reservations.json");
      const bytes = readFileSync(file, "utf8");
      const read = managedWorldReader([], next.deps.read);
      const { port } = observer(owned.handle, {}, { attention: "input" });
      const clock = fakeClock();
      const timing = { clock, timeoutMs: 30, intervalMs: 10 };
      const wake = unwrap(await managedWait(next.input, { read, observers: [port] }, timing));
      expect(wake).toMatchObject({ settled: true, value: { kind: "attention", workers: [{ worker: owned, reason: "input" }] } });
      expect(clock.sleeps).toEqual([10]);
      const { inputs } = next.sample;
      if (inputs.plans.record.kind !== "read") throw Error("missing joined plan");
      const { session, reservation } = owned.handle;
      const question = questionDoc({ about: "alpha#1", askedBy: session.id, question: "Which labels should we keep?" });
      const path = questionDocPath("alpha", question.id);
      const actor = { ref: session, host: reservation.machine };
      const prompt = { ...question, askedBySession: actor };
      const stamp = sessionDoc({ ...actor, mode: "execute", who: reservation.user, spec: "alpha", planVersion: 1,
        branch: next.choice.assignment.branch, tree: basename(reservation.cwd) });
      const view = viewWith(inputs.plans.record.view, [
        { path: META_PATH, text: serializeDoc({ layout: RECORD_LAYOUT }) },
        { path: sessionDocPath(session), text: serializeDoc(stamp) },
        { path, text: serializeDoc(prompt) },
      ]);
      inputs.plans = planSourceOf({ kind: "read", live: true, view });
      inputs.snapshot.sessions = [...inputs.snapshot.sessions, runtimeSession(session, { cwd: reservation.cwd, status: "idle" })];
      const idle = observer(owned.handle, { activity: "completed" });
      expect(await scheduleWorld(next.input, [next.choice], { ...next.deps, observers: [idle.port] })).toMatchObject({
        ok: true, value: [], check: { kind: "attention", workers: [{ worker: owned, capacity: "hold", question: {
          spec: "alpha", phase: "1", id: question.id, version: view.version(path), question: question.question,
        } }] },
      });
      const row = unwrap(await managedCheck(next.input, { read, observers: [idle.port] })).workers[0]!;
      if (host === "claude") {
        expect(row).toMatchObject({ question: { preview: { host, request: { action: "answer", spec: "alpha", phase: "1" } } } });
        const answer = { actor, by: reservation.user, at: "2026-11-13T12:00:00Z", text: "private reply" };
        const answered = viewWith(view, [{ path, text: serializeDoc({ ...prompt, answer }) }]);
        inputs.plans = planSourceOf({ kind: "read", live: true, view: answered });
        const continued = observer(owned.handle, { newestTurn: "manual-answer" });
        const report = await checkWorkerAnswer(next.input, { read, observers: [continued.port] }, row);
        expect(report).toMatchObject({ ok: true, value: { kind: "answer-recorded", capacity: "hold",
          check: { offers: [], workers: [{ reason: "unowned continuation", worker: { state: "superseded" } }] } } });
        expect(JSON.stringify(report)).not.toContain(answer.text);
      } else expect(row).not.toHaveProperty("question.preview");
      expect(await scheduleWorld(next.input, [], next.deps)).toMatchObject({
        ok: true, value: [], check: { kind: "reconcile", workers: [{ worker: owned, capacity: "hold" }] },
      });
      expect(await first.stored()).toEqual([owned]);
      expect(readFileSync(file, "utf8")).toBe(bytes);

      const live = observer(owned.handle, {});
      clock.sleep = async () => unlinkSync(file);
      expect((await managedWait(next.input, { read, observers: [live.port] }, timing)).ok).toBeFalse();
      expect(live.calls).toEqual([owned.handle]);
      expect([...next.calls, ...next.launched]).toEqual([]);
      expect(repo.git("ls-remote", "origin")).toBe(refs);
    } finally {
      repo.cleanup();
      tree.cleanup();
    }
  }, 30_000);

  describe.each(["owned", "lost thread", "lost turn", "reconciled"])("one-spec world tick %s", scenario => {
    let repo: TestRepo;
    let linked: string;
    let tree: Tree;
    beforeAll(() => {
      tree = createTree("world-machine-");
      repo = create("world-schedule-");
      linked = repo.addWorktree("second", "second").dir;
    });
    afterAll(() => {
      repo?.cleanup();
      tree?.cleanup();
    });

    function controller(dir: string) {
      return worldFixture(tree, { repo: { common: join(repo.dir, ".git"), projectDir: realpathSync(dir), runner } });
    }

    test("a linked checkout sees the live reservation and a fresh tick cannot replay it", async () => {
      const first = controller(repo.dir);
      const second = controller(linked);
      const { request } = first.deps.codex;
      const overlap: string[] = [];
      first.deps.codex.request = async (call, signal) => {
        if (call.method === "thread/start") {
          const [worker] = await second.stored();
          if (worker) overlap.push(worker.state);
          overlap.push(...unwrap(await second.tick()).map(a => a.state));
        }
        const reply = await request(call, signal);
        if (call.method === "thread/name/set" && scenario === "reconciled") {
          const [worker] = await second.stored();
          if (worker?.state !== "outcome-unknown" || !worker.session) throw Error("missing partial start");
          unwrap(await recoverWorkerLaunch(second.ctx, worker, {
            kind: "created", reservation: worker.reservation, session: worker.session, turn: "elsewhere",
          }));
        }
        if ((call.method === "thread/start" && scenario === "lost thread")
          || (call.method === "turn/start" && scenario === "lost turn")) throw Error("reply lost");
        return reply;
      };

      const attempts = unwrap(await first.tick());
      expect(overlap).toEqual(["outcome-unknown"]);
      const restarted = controller(linked);
      const saved = await restarted.stored();
      expect(saved).toHaveLength(1);
      const reservation = reservationOf(saved[0]!);
      expect(reservation.slot).toBe(1);
      expect(attempts).toMatchObject([{ state: scenario === "owned" ? "owned" : "unconfirmed", reservation }]);
      const session = first.session;
      if (scenario === "owned" || scenario === "reconciled") {
        const turn = scenario === "owned" ? first.ack.id : "elsewhere";
        expect(saved).toEqual([{ state: "owned", handle: { reservation, session, turn } }]);
      } else {
        expect(saved).toEqual([{ state: "outcome-unknown", reservation, ...(scenario === "lost turn" ? { session } : {}) }]);
      }
      expect(unwrap(await restarted.tick())).toEqual([]);
      expect(await first.stored()).toEqual(saved);
      expect(first.calls.filter(c => c.method === "thread/start")).toHaveLength(1);
      expect(first.calls.filter(c => c.method === "turn/start")).toHaveLength(scenario === "owned" || scenario === "lost turn" ? 1 : 0);
      expect([...second.calls, ...restarted.calls, ...first.launched, ...second.launched, ...restarted.launched]).toEqual([]);
    }, 30_000);
  });
}
