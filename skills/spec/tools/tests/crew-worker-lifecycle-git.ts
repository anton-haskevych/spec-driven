import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, readFileSync, realpathSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadRuntimeBoardInputs } from "../board/load";
import { readOriginClaims } from "../claims/remote-read";
import { claimOriginKey } from "../claims/managed-store";
import { isRecord } from "../core/frontmatter";
import { gitAt } from "../core/git";
import type { Result } from "../core/result";
import type { AsyncRunner, Runner } from "../core/run";
import { reservationDocument } from "../crew/reservations-document";
import { workerAuthority } from "../crew/worker-authority";
import { planSourceOf } from "../plan/read-plans";
import { joinedSpecState } from "../plan/state-source";
import { SETTINGS_FILE } from "../playbook/settings";
import { RECORD_LAYOUT, RECORD_TRACKING_REF } from "../record/layout";
import { gitRecordPort } from "../record/ref";
import { readRecordSnapshot } from "../record/view";
import { runInstalledCrewWorker, observeInstalledCrewWorker } from "./support/runtime/codex/crew-worker";
import { installedFixture } from "./installed-worker-fixture";
import { recordDelegation } from "./crew-delegation-fixture";
import { pairedRegistry, registryGit } from "./crew-capacity-fixture";
import { deliveryOrigin, noPullRequests } from "./support/runtime/codex/crew-delivery";
import { archiveCrewDelivery, observeCrewDelivery } from "./support/runtime/codex/crew-delivery-archive";
import { CLAUDE_CODE_SOURCE } from "../sessions/session-doc";
import { crewWorkerReader, workerCheckout } from "./support/runtime/codex/crew-worker-read";
import { workerPublication } from "./support/runtime/codex/worker-publication";
import { observeRestartedWorker } from "./support/runtime/codex/worker-restart";
import { loadProtectedWorkspaces } from "../workspaces/list";
import { lease, registryFixture } from "./crew-registry-fixture";
import { runtimeSession } from "./runtime-claim-factories";
import { unwrap } from "./crew-tick-fixture";
import { runText, workerPassFixture } from "./crew-worker-lifecycle-fixture";
import { deliveryArchiveFixture, deliveryNativeFixture } from "./crew-delivery-archive-fixture";
import { checkDeliveryArchive } from "./crew-worker-delivery-archive";
import { publishWorker } from "./crew-worker-publication";
import type { TestRepo, WorkingCopy } from "./git-repo";
import { joinedDocs, phaseDoc } from "./record-factories";
import { checkWorkerProof } from "./worker-proof-fixture";
import { supervisedWorker } from "./supervised-worker-fixture";
import { createTree, joinedFiles, type Tree } from "./tree";

export function crewWorkerLifecycleChecks(create: (prefix: string) => TestRepo, runner: Runner, asyncRunner: AsyncRunner) {
  describe("installed crew worker evidence", () => {
    let repo: TestRepo;
    const attempts: string[] = [];
    let worker: WorkingCopy;
    let tree: Tree;
    // The next phase keeps this PR group open. A final phase with no PR must still fail close-out.
    const phases = [phaseDoc({ pr: "A" }), phaseDoc({ id: "2", pr: "A", needs: ["1"] })];
    const run = ".git/spec-board/crew/run-alpha.md";
    beforeEach(() => {
      tree = createTree("crew-worker-machine-");
      repo = create("crew-worker-controller-");
      joinedFiles(repo, phases);
      repo.write("docs/specs/alpha/reviews/trial.md", "# Trial review\n");
      repo.write(SETTINGS_FILE, "---\ndocs: main\nboard:\n  record: on\n---\n");
      repo.commitAll("Joined phase files");
      repo.git("push", "-q", "origin", "main");
      repo.write(run, runText);
      worker = repo.addWorktree("worker", "feat/alpha-pr-a");
    });
    afterEach(() => { repo?.cleanup(); tree?.cleanup(); expect(attempts).toEqual([]); });

    const fixture = (dir: string) => workerPassFixture(tree, {
      common: realpathSync(join(repo.dir, ".git")), projectDir: realpathSync(dir), runner,
    });

    async function registeredPass(delivery?: string, plan = phases) {
      const f = fixture(repo.dir);
      const linked = fixture(worker.dir);
      const { controller, sample: { inputs } } = f;
      const registry = registryFixture(controller.cwd, controller.common);
      const { record } = inputs.plans;
      if (record.kind !== "read") throw Error("missing plan");
      for (const path of record.view.paths()) registry.documents[path] = record.view.doc(path);
      Object.assign(registry.documents, joinedDocs("alpha", plan, { layout: RECORD_LAYOUT, owner: "anton", status: "active" }));
      const port = gitRecordPort(gitAt(controller.cwd, runner))!;
      const absent = { kind: "absent" } as const;
      const changes = [...registry.texts()].map(([path, text]) => ({ path, text }));
      const sha = unwrap(port.commit(absent, changes, "Register the trial controller"));
      expect(port.push(sha, absent).kind).toBe("pushed");
      inputs.plans = planSourceOf({ kind: "read", live: true, view: unwrap(readRecordSnapshot(port, sha)) });
      const node = inputs.nodes.get("alpha")!;
      node.phases = inputs.plans.marks("alpha")!;
      inputs.baseStates = inputs.states = new Map(inputs.states).set("alpha", joinedSpecState(node.spec, () => undefined, inputs.plans.joined("alpha")!));
      const registryRunner = registryGit(runner, attempts, { GIT_AUTHOR_NAME: controller.owner.user });
      f.authority.read = pairedRegistry(registry, "alpha", controller, registryRunner);
      const registered = unwrap(await f.authority.read("registered", lease)).controllers[0]!;
      linked.ctx.generation = registered.generation;
      linked.ctx.refresh = workerAuthority(registered, crewWorkerReader(controller, "alpha", f.authority, f.world));
      const refs = repo.git("ls-remote", "origin");
      const cwd = realpathSync(worker.dir);
      const { assignment } = f.choice;
      assignment.path = cwd;
      assignment.head = worker.git("rev-parse", "HEAD");
      assignment.base = { ...assignment.base, head: repo.git("rev-parse", "origin/main"), url: repo.origin };
      f.controller.originUrl = repo.origin;
      f.controller.origin = unwrap(claimOriginKey(gitAt(repo.dir, runner)))!;
      inputs.base.sha = assignment.base.head;
      inputs.worktrees = unwrap(loadProtectedWorkspaces(gitAt(repo.dir, runner)));
      inputs.worktreePaths = inputs.worktrees.map(w => w.path);
      inputs.workspaces = inputs.workspaces.map(w => ({ ...w, path: cwd }));
      f.world.checkout = async (board, publication) => workerCheckout(repo.dir, runner, f.choice, f.controller.installation, board, publication);
      function atWorker(reply: Result<unknown>) {
        if (!reply.ok || !isRecord(reply.value) || !isRecord(reply.value.thread)) return reply;
        return { ok: true, value: { ...reply.value, cwd, thread: { ...reply.value.thread, cwd } } } as const;
      }
      const start = f.ports.codex.request;
      const observe = f.native.ports.request;
      f.ports.codex.request = async (...args) => atWorker(await start(...args));
      f.native.ports.request = async (...args) => atWorker(await observe(...args));
      expect(f.world.run()).toEqual(linked.world.run());
      if (delivery) {
        const origin = deliveryOrigin(controller.cwd, f.request, delivery, runner);
        if (!origin || !noPullRequests(inputs, f.request.spec)) throw Error("unverified delivery fixture");
        controller.delivery = delivery;
        const current = controller.current;
        controller.current = async () => origin.current() && await current();
      }
      if (!delivery) recordDelegation(f);
      await f.approve();
      return { f, linked, registry, cwd, refs, registryRunner, registered };
    }

    function markDelivery() {
      const generation = crypto.randomUUID();
      repo.origin = realpathSync.native(repo.origin);
      repo.git("remote", "set-url", "origin", repo.origin);
      writeFileSync(join(repo.origin, "spec-driven-worker-trial"), generation);
      return generation;
    }

    test("controller recovers and archives a marked delivery without a publication or second launch", async () => {
      const generation = markDelivery();
      const { f, registry, refs, registryRunner } = await registeredPass(generation);
      const origin = deliveryOrigin(f.controller.cwd, f.request, generation, runner)!;
      const trial = await deliveryArchiveFixture(f, origin.verified, () => {
        registry.live.snapshot.sessions = f.sample.inputs.snapshot.sessions;
      });
      const { controller } = f;
      const read = pairedRegistry(registry, "alpha", controller, registryRunner);
      const host = { ...trial.host, authority: { ...f.authority, read } };
      const recovered = unwrap(await observeCrewDelivery(f.request, host));
      expect(recovered).toEqual(trial.received);
      expect(trial.saved()).toEqual([{ state: "owned", handle: trial.handle }]);
      expect(trial.calls.some(c => c.method === "thread/archive")).toBeFalse();
      expect(await archiveCrewDelivery(f.request, recovered, host)).toEqual({
        ok: true, value: { kind: "archived", capacity: "release", handle: trial.handle },
      });
      expect(trial.state.intent).toMatchObject([{ state: "archive-pending", handle: trial.handle }]);
      expect(existsSync(trial.file)).toBeFalse();
      expect(repo.git("ls-remote", "origin")).toBe(refs);
      expect(worker.git("status", "--porcelain")).toBe("");
      expect(readFileSync(join(repo.dir, run), "utf8")).toBe(runText);
      expect(f.calls.filter(c => c.method === "turn/start")).toHaveLength(1);
      expect(f.interrupts).toBeEmpty();
    }, 60_000);

    test("later crew ticks discover the same slot after a lost delivery acknowledgement and reuse it only after reconciliation", async () => {
      const generation = markDelivery();
      const { f, linked, registry, cwd, refs, registryRunner } = await registeredPass(generation, [
        phaseDoc({ pr: "A" }), phaseDoc({ id: "2", pr: "A" }),
      ]);
      const start = f.ports.codex.request;
      f.ports.codex.request = async (call, signal) => {
        const reply = await start(call, signal);
        if (call.method === "turn/start") throw Error("delivery acknowledgement lost");
        return reply;
      };
      expect(await f.pass()).toMatchObject({ ok: false, capacity: "hold" });
      const [partial] = await linked.stored();
      if (partial?.state !== "outcome-unknown" || !partial.session) throw Error("missing partial delivery");
      expect(partial.reservation).toMatchObject({ target: f.choice.target, cwd, slot: 1 });
      const turns = f.calls.filter(c => c.method === "turn/start");
      expect(turns).toHaveLength(1);
      expect(turns[0]?.input[0].text).toContain(partial.reservation.launchKey);
      expect(turns[0]?.input[0].text).toContain("Do not execute the phase");
      const file = join(f.controller.common, "spec-board/crew/reservations.json");
      const before = readFileSync(file, "utf8");
      const handle = { session: partial.session, reservation: partial.reservation, turn: f.ack.id };
      const trial = deliveryNativeFixture(f, handle);
      function restart(turn: string) {
        const next = fixture(repo.dir);
        const { controller } = next;
        controller.delivery = generation;
        controller.origin = f.controller.origin;
        controller.originUrl = repo.origin;
        controller.originalTurn = controller.selectionId = turn;
        Object.assign(next.choice, structuredClone(f.choice));
        const origin = deliveryOrigin(controller.cwd, next.request, generation, runner);
        if (!origin) throw Error("missing delivery origin");
        controller.current = async () => origin.current();
        next.world.board = f.world.board;
        next.world.checkout = async inputs => workerCheckout(repo.dir, runner, next.choice, controller.installation, inputs);
        next.authority.read = pairedRegistry(registry, "alpha", controller, registryRunner);
        return next;
      }
      for (const status of ["busy", "idle"] as const) {
        const next = restart("later-" + status);
        registry.live.snapshot.sessions = f.sample.inputs.snapshot.sessions =
          [registry.row, { ...trial.live, status }];
        const result = await next.pass();
        expect(result).toEqual({ ok: true, value: { kind: "reconcile", capacity: "hold", remaining: [partial], attempts: [] } });
        expect(next.calls).toBeEmpty();
        expect(next.native.calls).toBeEmpty();
        expect(next.interrupts).toBeEmpty();
        expect(await linked.stored()).toEqual([partial]);
        expect(readFileSync(file, "utf8")).toBe(before);
        if (status === "busy") {
          expect(await next.pass(trial.host.rpc)).toEqual(result);
          expect(trial.calls).toBeEmpty();
          continue;
        }
        trial.user.content[0].text += " changed";
        expect(await next.pass(trial.host.rpc)).toEqual(result);
        expect(readFileSync(file, "utf8")).toBe(before);
        trial.user.content[0].text = turns[0]!.input[0].text;
        const owned = { state: "owned", handle } as const;
        expect(await next.pass(trial.host.rpc)).toEqual({ ok: true, value: {
          kind: "reconcile", capacity: "hold", remaining: [owned], attempts: [],
        } });
        expect(await linked.stored()).toEqual([owned]);
        expect(next.calls).toBeEmpty();
        expect(next.interrupts).toBeEmpty();
        expect(trial.calls.some(c => c.method === "thread/archive")).toBeFalse();
        expect(f.calls.filter(c => c.method === "turn/start")).toHaveLength(1);
      }
      const resumed = restart("later-idle");
      const waiting = restart("next-target");
      waiting.choice.target.id = "2";
      const held = readFileSync(file, "utf8");
      const reconcile = () => resumed.pass(trial.host.rpc, "reconcile");
      const stillHeld = async () => {
        expect(await waiting.pass()).toMatchObject({ ok: false, capacity: "hold" });
        expect(waiting.calls).toBeEmpty();
        expect(readFileSync(file, "utf8")).toBe(held);
      };
      await stillHeld();
      registry.live.snapshot.sessions = f.sample.inputs.snapshot.sessions = [registry.row];
      expect(await reconcile()).toMatchObject({ value: { capacity: "hold" } });
      trial.state.archived = true;
      expect(await resumed.pass(trial.host.rpc)).toMatchObject({ value: { capacity: "hold", remaining: [{ state: "owned", handle }] } });
      repo.write(".git/spec-board/outbox/1.json", "{}");
      expect(await reconcile()).toMatchObject({ ok: false, capacity: "hold" });
      unlinkSync(join(repo.dir, ".git/spec-board/outbox/1.json"));
      await stillHeld();
      expect(await reconcile()).toMatchObject({ value: { kind: "reconciled", capacity: "release", attempts: [], handle } });
      expect(await linked.stored()).toBeEmpty();
      expect(resumed.calls).toBeEmpty();
      expect(resumed.interrupts).toBeEmpty();
      expect(trial.calls.some(call => call.method === "thread/archive")).toBeFalse();
      await waiting.approve();
      expect(waiting.state.question).toContain('"id":"2"');
      waiting.ports.codex.request = async () => ({ ok: false, reason: "stop at reservation" });
      expect(await waiting.pass()).toMatchObject({ ok: false, capacity: "hold" });
      const [second] = await linked.stored();
      if (second?.state !== "outcome-unknown") throw Error("expected second reservation");
      expect(second.reservation).toMatchObject({ slot: 1, target: waiting.choice.target });
      expect(second.reservation.launchKey).not.toBe(partial.reservation.launchKey);
      expect(waiting.calls).toBeEmpty();
      expect(readFileSync(join(repo.dir, run), "utf8")).toBe(runText);
      expect(repo.git("ls-remote", "origin")).toBe(refs);
      expect(worker.git("status", "--porcelain")).toBe("");
    }, 120_000);

    // Real publication and a stale receiver before the send. Wrong acknowledgements
    // and post-send continuations exercise the same caller in crew-worker-control.test.ts.
    test.each(["acknowledged", "changed turn"] as const)(
      "marked receipt-only archive with %s evidence", async outcome => {
        const generation = markDelivery();
        const { f, registry, registered } = await registeredPass(generation);
        await checkDeliveryArchive(f, registry, registered, worker, outcome);
        expect(readFileSync(join(repo.dir, run), "utf8")).toBe(runText);
      }, 60_000);

    test("only a marked file origin with live plans and no PRs can ask for a delivery check", async () => {
      worker.write("fixture.txt", "worker branch\n");
      worker.commitAll("Keep the worker branch ahead of the base");
      repo.origin = realpathSync.native(repo.origin);
      repo.git("remote", "set-url", "origin", repo.origin);
      const { f, registry, refs } = await registeredPass();
      const { controller, request } = f;
      const { cwd } = controller;
      request.action = "resume";
      controller.selectionId = controller.originalTurn;
      const generation = crypto.randomUUID();
      const marker = join(repo.origin, "spec-driven-worker-trial");
      const inspect = () => deliveryOrigin(cwd, request, generation, runner);
      expect(inspect()).toBeUndefined();
      writeFileSync(marker, crypto.randomUUID());
      expect(inspect()).toBeUndefined();
      writeFileSync(marker, generation);
      const origin = inspect();
      if (!origin) throw Error("expected marked local project");
      const { snapshot } = registry.live;
      const inputs = unwrap(await loadRuntimeBoardInputs(cwd, { local: false }, {
        runner, asyncRunner: origin.prFixture(asyncRunner),
        readers: snapshot.coverage.map(row => ({
          source: row.source, read: async () => ({ coverage: [row], sessions: row.source.runtime === "codex" ? [registry.row] : [] }),
        })),
        legacySource: CLAUDE_CODE_SOURCE,
        remote: { holder: registry.native.holder, legacySource: () => CLAUDE_CODE_SOURCE, read: readOriginClaims(runner) },
      }));
      expect(noPullRequests(inputs, request.spec)).toBeTrue();
      expect(noPullRequests({ ...inputs, prLinks: new Map([[request.spec, [1]]]) }, request.spec)).toBeFalse();
      f.world.board = async () => ({ ok: true, value: inputs });
      f.world.projectShip = () => null;
      controller.delivery = generation;
      const question = await f.pass();
      expect(question).toMatchObject({ ok: true, value: { kind: "question" } });
      expect(f.calls).toBeEmpty();
      expect(repo.git("ls-remote", "origin")).toBe(refs);
      repo.git("--git-dir", repo.origin, "update-ref", "refs/pull/1/head", f.choice.assignment.base.head);
      expect(origin.verified()).toBeFalse();
      repo.git("--git-dir", repo.origin, "update-ref", "-d", "refs/pull/1/head");
      repo.git("remote", "set-url", "--push", "origin", repo.dir);
      expect(origin.verified()).toBeFalse();
      writeFileSync(marker, crypto.randomUUID());
      expect(origin.current()).toBeFalse();
    }, 30_000);

    test("a restarted controller rechecks the original approval and rejects a moved main checkout", async () => {
      const { f, linked, registry, cwd, refs, registryRunner } = await registeredPass();
      const installed = installedFixture(f);
      const started = await runInstalledCrewWorker(f.request, installed.read);
      expect(installed.events).toEqual({ opens: 1, closes: 1, unexpected: 0, sends: 1 });
      if (!started.ok || started.value.kind !== "wait") throw Error("missing confirmed worker");
      const [worker] = await linked.stored();
      if (worker?.state !== "owned") throw Error("missing saved worker");
      const row = runtimeSession(worker.handle.session, { cwd, status: "busy" });
      registry.live.snapshot.sessions = f.sample.inputs.snapshot.sessions = [registry.row, row];
      const observe = () => {
        const controller = { ...f.controller };
        const read = pairedRegistry(registry, "alpha", controller, registryRunner);
        const next = installedFixture(f, { sharedMachineDir: f.input.sharedMachineDir, read });
        return observeInstalledCrewWorker(f.request, undefined, next.read);
      };
      f.native.calls.length = 0;
      expect(await observe()).toMatchObject({ value: { kind: "wait", capacity: "hold", worker },
        turn: { activity: "running", handle: worker.handle } });
      expect(f.native.calls.every(call => call.threadId === worker.handle.session.id && call.method !== "thread/resume")).toBeTrue();
      const file = join(f.controller.common, "spec-board/crew/reservations.json");
      const before = readFileSync(file, "utf8");
      repo.commitAll("Move the controller checkout");
      f.native.calls.length = 0;
      expect((await observe()).ok).toBeFalse();
      expect(f.native.calls).toBeEmpty();
      expect(f.calls.filter(c => c.method === "turn/start")).toHaveLength(1);
      expect(readFileSync(file, "utf8")).toBe(before);
      expect(readFileSync(join(repo.dir, run), "utf8")).toBe(runText);
      expect(repo.git("ls-remote", "origin")).toBe(refs);
    }, 30_000);

    test("a restarted controller recovers a published report but never a later continuation", async () => {
      const generation = crypto.randomUUID();
      const marker = join(repo.origin, "spec-driven-worker-trial");
      writeFileSync(marker, generation);
      const { f, registry, cwd, registryRunner } = await registeredPass();
      const started = await f.pass();
      if (!started.ok || started.value.kind !== "wait") throw Error("missing confirmed worker");
      const { handle } = started.value.worker;
      const { inputs } = f.sample;
      const row = runtimeSession(handle.session, { cwd, status: "idle" });
      registry.live.snapshot.sessions = inputs.snapshot.sessions = [registry.row, row];
      const { view, head } = await publishWorker(worker, handle, generation, runner);
      inputs.plans = planSourceOf({ kind: "read", live: true, view });
      inputs.worktrees = unwrap(loadProtectedWorkspaces(gitAt(repo.dir, runner)));
      const refs = repo.git("ls-remote", "origin");
      const file = join(f.controller.common, "spec-board/crew/reservations.json");
      const before = readFileSync(file, "utf8");
      f.native.calls.length = 0;
      f.native.state.status = "completed";
      const observe = (writerGeneration?: string) => {
        const controller = { ...f.controller };
        const read = pairedRegistry(registry, "alpha", controller, registryRunner);
        return observeRestartedWorker(f.request, { sharedMachineDir: f.input.sharedMachineDir, read }, {
          controller, runner, world: f.world, observe: f.native.ports.request, writerGeneration,
        });
      };
      expect((await observe()).ok).toBeFalse();
      expect((await observe(crypto.randomUUID())).ok).toBeFalse();
      const answer = f.state.answer;
      f.state.answer = "Yes, resume in auto";
      expect(await observe(generation)).toMatchObject({ ok: false, capacity: "hold" });
      f.state.answer = answer;
      expect(f.native.calls).toBeEmpty();
      const read = f.native.ports.request;
      f.native.ports.request = async (call, signal) => {
        const reply = await read(call, signal);
        if (call.method === "thread/items/list") unlinkSync(marker);
        return reply;
      };
      expect(await observe(generation)).toMatchObject({ ok: false, capacity: "hold" });
      expect(existsSync(marker)).toBeFalse();
      writeFileSync(marker, generation);
      f.native.ports.request = read;
      const recovered = await observe(generation);
      expect(recovered).toMatchObject({
        ok: true, value: { capacity: "hold", kind: "attention", reason: "process cleanup unverified" },
        recovered: { head, report: "Crew: needs you 0 · next nothing" }, turn: { activity: "completed", handle },
      });
      expect(recovered).not.toHaveProperty("follow");
      expect(readFileSync(file, "utf8")).toBe(before);
      row.status = "busy";
      f.native.state.later = true;
      const later = await observe(generation);
      expect(later).toMatchObject({ value: { capacity: "hold", reason: "unowned continuation",
        worker: { state: "superseded", handle } } });
      expect(later).not.toHaveProperty("recovered");
      expect(later).toHaveProperty("turn", undefined);
      expect(reservationDocument(readFileSync(file, "utf8"), f.controller.common)).toEqual([{ state: "superseded", handle }]);
      expect(f.native.calls.every(c => c.threadId === handle.session.id && c.method !== "thread/resume")).toBeTrue();
      expect(f.calls.filter(c => c.method === "turn/start")).toHaveLength(1);
      expect(readFileSync(join(repo.dir, run), "utf8")).toBe(runText);
      expect(repo.git("ls-remote", "origin")).toBe(refs);
    }, 60_000);

    test("the marked confirmed pass binds live notifications and holds the slot after real fixture exit", async () => {
      const { f, linked, refs } = await registeredPass();
      await checkWorkerProof(f, repo.origin);
      expect(await linked.stored()).toMatchObject([{ state: "owned", handle: { reservation: { slot: 1 } } }]);
      expect(repo.git("ls-remote", "origin")).toBe(refs);
      expect(readFileSync(join(repo.dir, run), "utf8")).toBe(runText);
    }, 30_000);

    test("a registered worker publishes and releases before archive, then reconnects after a lost board read", async () => {
      const generation = crypto.randomUUID();
      const marker = join(repo.origin, "spec-driven-worker-trial");
      writeFileSync(marker, generation);
      const { f, registry, cwd } = await registeredPass();
      const result = await f.pass();
      if (!result.ok || !("follow" in result) || result.value.kind !== "wait") throw Error("missing owned pass");
      const { handle } = result.value.worker;
      const { inputs } = f.sample;
      const row = runtimeSession(handle.session, { cwd, status: "idle" });
      registry.live.snapshot.sessions = inputs.snapshot.sessions = [registry.row, row];
      const { view, head, board, initial } = await publishWorker(worker, handle, generation, runner);
      inputs.plans = planSourceOf({ kind: "read", live: true, view });
      inputs.worktrees = unwrap(loadProtectedWorkspaces(gitAt(repo.dir, runner)));
      const receipt = await supervisedWorker(tree, f, handle);
      f.native.state.status = "completed";
      let archives = 0;
      f.transport.cleanup = {
        writerGeneration: generation,
        async archive(request) {
          archives++;
          registry.live.snapshot.sessions = inputs.snapshot.sessions = [registry.row];
          return { ok: true, value: { ...request, outcome: "acknowledged" } };
        },
      };
      const published = repo.git("ls-remote", "origin");
      expect(workerCheckout(repo.dir, runner, f.choice, f.controller.installation, inputs)).toBeUndefined();
      const proof = (candidate = handle, assignment = f.choice.assignment) =>
        workerPublication(f.controller, candidate, assignment, generation, runner);
      const otherPhase = structuredClone(handle);
      otherPhase.reservation.target.id = "2";
      expect(proof(otherPhase)).toBeUndefined();
      expect(proof({ ...handle, turn: "other" })).toBeUndefined();
      expect(proof({ ...handle, session: { ...handle.session, id: "other" } })).toBeUndefined();
      const alias = cwd + "/.";
      expect(proof({ ...handle, reservation: { ...handle.reservation, cwd: alias } },
        { ...f.choice.assignment, path: alias })).toBeUndefined();
      const witness = proof();
      if (!witness) throw Error("missing publication");
      expect(witness.head).toBe(head);
      expect((await witness.handoff({ ...handle, turn: "later" }, new AbortController().signal)).ok).toBeFalse();

      const reservations = join(f.controller.common, "spec-board/crew/reservations.json");
      const before = readFileSync(reservations, "utf8");
      const blocked = async () => {
        expect((await result.follow("archive")).ok).toBeFalse();
        expect(archives).toBe(0);
        expect(readFileSync(reservations, "utf8")).toBe(before);
      };
      unlinkSync(marker);
      await blocked();
      writeFileSync(marker, generation);
      for (const name of ["page/server.pid", "prune/job", "outbox/1.json", "interactive/pending"]) {
        const path = ".git/spec-board/" + name;
        repo.write(path, "{}");
        await blocked();
        unlinkSync(join(repo.dir, path));
      }
      const released = repo.git("rev-parse", RECORD_TRACKING_REF);
      repo.git("update-ref", RECORD_TRACKING_REF, board, released);
      await blocked();
      repo.git("update-ref", RECORD_TRACKING_REF, released, board);
      const ref = "refs/heads/" + f.choice.assignment.branch;
      repo.git("--git-dir", repo.origin, "update-ref", ref, initial, head);
      expect(witness.current()).toBeFalse();
      await blocked();
      repo.git("--git-dir", repo.origin, "update-ref", ref, head, initial);
      expect((await f.authority.read("still-pinned", lease)).ok).toBeFalse();
      expect(await result.follow("archive")).toMatchObject({ value: { capacity: "hold", reason: "process cleanup unverified" } });
      expect(archives).toBe(0);
      f.transport.processReceipt = receipt;
      expect(await result.follow("observe")).toMatchObject({ value: { kind: "close-out", capacity: "hold" } });
      expect(archives).toBe(0);
      expect(readFileSync(reservations, "utf8")).toBe(before);
      const read = f.world.board;
      f.world.board = async () => archives ? { ok: false, reason: "board disconnected" } : read();
      expect((await result.follow("archive")).ok).toBeFalse();
      f.world.board = read;
      const pending = readFileSync(reservations, "utf8");
      expect(reservationDocument(pending, f.controller.common)).toMatchObject([{
        state: "archive-pending", handle, pending: { action: "archive" },
      }]);
      unlinkSync(marker);
      expect((await result.follow("observe")).ok).toBeFalse();
      expect(readFileSync(reservations, "utf8")).toBe(pending);
      writeFileSync(marker, generation);
      expect(await result.follow("observe")).toMatchObject({ value: { kind: "closed", capacity: "release" } });
      expect(archives).toBe(1);
      expect(existsSync(reservations)).toBeFalse();
      expect(f.calls.filter(c => c.method === "turn/start")).toHaveLength(1);
      expect(repo.git("ls-remote", "origin")).toBe(published);
      expect(readFileSync(join(repo.dir, run), "utf8")).toBe(runText);
    }, 60_000);

    test("linked checkouts see the same run, exact reserved slot and unchanged origin", async () => {
      const { f, linked, registry, cwd, refs } = await registeredPass();
      f.native.state.flags = ["waitingOnUserInput"];
      const result = await f.pass();
      if (!result.ok || result.value.kind !== "attention") throw Error("missing worker attention");
      expect(result.value.reason).toBe("input");
      expect(await linked.stored()).toEqual([result.value.worker]);
      expect(result.value.worker.handle.reservation.cwd).toBe(cwd);
      expect(result.value.worker.handle.reservation.slot).toBe(1);
      if (!("follow" in result)) throw Error("missing follow-up");
      const { handle } = result.value.worker;
      registry.live.snapshot.sessions = [registry.row, runtimeSession(handle.session, { cwd, status: "busy" })];
      f.native.state.flags = [];
      f.native.state.loaded = false;
      await supervisedWorker(tree, f, handle, async () => {
        expect(await result.follow("interrupt")).toMatchObject({
          ok: true, value: { capacity: "hold", reason: "process cleanup unverified", worker: { state: "stopping" } },
          turn: { activity: "interrupted", children: { foreground: "present", descendants: "present", yielded: "clear" } },
        });
      });
      expect(await result.follow("observe")).toMatchObject({
        value: { capacity: "hold", reason: "interrupted", worker: { state: "stopping" } },
        turn: { children: { foreground: "clear", descendants: "clear", yielded: "clear" } },
      });
      f.native.state.later = true;
      expect(await result.follow("interrupt")).toMatchObject({ value: { reason: "unowned continuation" } });
      expect(await linked.stored()).toMatchObject([{ state: "superseded", handle }]);
      expect(f.interrupts).toEqual([{ method: "turn/interrupt", threadId: handle.session.id, turnId: handle.turn }]);
      expect(readFileSync(join(repo.dir, run), "utf8")).toBe(runText);
      expect(repo.git("ls-remote", "origin")).toBe(refs);
    }, 30_000);

    test("checkout evidence follows Git and local phase files even when the board still says clean", () => {
      const f = fixture(repo.dir);
      const inputs = { ...f.sample.inputs, worktrees: unwrap(loadProtectedWorkspaces(gitAt(repo.dir, runner))) };
      const { assignment } = f.choice;
      const choice = { ...f.choice, assignment: { ...assignment, path: realpathSync(worker.dir), head: worker.git("rev-parse", "HEAD") } };
      const inspect = () => workerCheckout(repo.dir, runner, choice, f.controller.installation, inputs);
      expect(inspect()?.clean).toBeTrue();
      const head = choice.assignment.head;
      choice.assignment.head = "1".repeat(40);
      expect(inspect()).toBeUndefined();
      choice.assignment.head = head;
      worker.write("uncommitted", "keep");
      expect(inspect()?.clean).toBeFalse();
      const phase = join(worker.dir, "docs/specs/alpha/phases/phase-1.md");
      renameSync(phase, phase + ".bak");
      expect(inspect()).toBeUndefined();
    });
  });
}
