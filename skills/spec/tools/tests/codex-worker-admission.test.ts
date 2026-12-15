import { isRecord } from "../core/frontmatter";
import type { DispatchIntent } from "./support/runtime/codex/worker-intent";
import { delegationFixture } from "./worker-delegation-fixture";
import { afterEach, beforeEach, expect, test } from "bun:test";
import { heldPhaseData, phaseBrief } from "../crew/brief";
import { reserveOnMachine } from "../crew/managed-run-capacity";
import { readWorkerReservations } from "../crew/reservations";
import { capacityDigest, workerAuthority } from "../crew/worker-authority";
import { deliveryInput, startCodexWorker } from "./support/runtime/codex/worker-start";
import { scheduleFixture, startFixture } from "./codex-worker-start-fixture";
import { unwrap } from "./crew-tick-fixture";
import { createTree, type Tree } from "./tree";

let tree: Tree;
beforeEach(() => { tree = createTree("worker-admission-"); });
afterEach(() => tree.cleanup());

async function scoped(sitter = false, generation?: string) {
  const f = scheduleFixture(tree, sitter);
  const { expected } = f.input;
  expected.owner.session.source = f.ports.source;
  if (sitter) {
    expected.spec = f.sample.run.spec = "alpha";
    f.job.request.heldPr = { number: 13, head: f.launch.commit, baseHead: "b".repeat(40), origin: "/origin", base: "main", deployGate: null };
  }
  const scope = { machine: expected.owner.machine, repositories: [expected.repository], configured: [f.ports.source] };
  expected.capacityScope = scope;
  expected.generation = f.ctx.generation = f.capacity.generation = generation ?? "b".repeat(64) + "." + capacityDigest(scope);
  const reserve = () => reserveOnMachine(expected.repository, {
    ...f.ctx, refresh: workerAuthority(expected, f.ports.read),
  }, f.job.request);
  const { reservation } = unwrap(await reserve());
  const start = () => startCodexWorker(f.input, reservation, f.job.hold, f.ports);
  const saved = async () => unwrap(await readWorkerReservations(f.ctx));
  const turns = () => f.calls.filter(r => r.method === "turn/start");
  const roots = () => f.calls.filter(r => r.method === "thread/start");
  const pending = { state: "outcome-unknown", reservation, session: f.session } as const;
  return { ...f, start, saved, turns, roots, pending, reservation, reserve };
}

function expectDelegationHold(result: Awaited<ReturnType<typeof startCodexWorker>>) {
  expect(result.ok).toBeFalse();
  if (!result.ok) expect(result.reason).toContain("delegation");
}

test("missing capability holds the reservation without opening a root or replaying", async () => {
  const f = await scoped();
  expectDelegationHold(await f.start());
  expect(f.calls).toBeEmpty();
  expect(await f.saved()).toEqual([{ state: "outcome-unknown", reservation: f.reservation }]);
  expect((await f.start()).ok).toBeFalse();
  expect((await f.reserve()).ok).toBeFalse();
});

test("one qualified root receives the pinned phase exactly once and owns the acknowledged turn", async () => {
  const f = await scoped();
  const observations: DispatchIntent["binding"][] = [];
  f.ports.delegation = delegationFixture().delegation;
  f.ports.prepareDispatch = ({ binding }) => { observations.push(binding); };
  const attempts = await Promise.all([f.start(), f.start()]);
  expect(attempts.filter(result => result.ok)).toHaveLength(1);
  const handle = { reservation: f.reservation, session: f.session, turn: "first" };
  expect(await f.saved()).toEqual([{ state: "owned", handle }]);
  expect((await f.reserve()).ok).toBeFalse();
  expect((await f.start()).ok).toBeFalse();
  expect(f.roots()).toEqual([{ method: "thread/start", cwd: f.reservation.cwd, ephemeral: false }]);
  expect(f.turns()).toHaveLength(1);
  const [task] = f.turns();
  const skill = "/plugin/skills/spec/SKILL.md";
  const text = task!.input[0].text;
  expect(task).toEqual({ method: "turn/start", threadId: f.session.id,
    input: [{ type: "text", text }, { type: "skill", name: "spec", path: skill }] });
  expect(observations).toEqual([{ sample: expect.any(String), session: f.session, reservation: f.reservation, input: task!.input }]);
  const { cwd, revision, launchKey } = f.reservation;
  expect(JSON.parse(text.split("\n")[1]!)).toEqual({
    request: "execute alpha 1", cwd, branch: "feat/alpha", commit: f.launch.commit, launchKey, skill, revision, version: "2.0.0",
  });
  for (const phrase of ["independent read-only recon", "personal preflight", "code council", "delegation hold before coding",
    "Never launch another crew", "execute.md", "handoff.md §4", "Spec alpha · phase 1 · tree " + cwd,
    "Follow the project gates.", "Preserve every approval gate"]) expect(text).toContain(phrase);
  expect(text).not.toContain("Reply with exactly");
});

test("two timely worker reads can together exceed a single RPC deadline", async () => {
  const f = await scoped();
  f.ports.delegation = delegationFixture().delegation;
  const clock = new AbortController();
  f.ports.prepareDispatch = () => {};
  let remaining = 0;
  f.ports.admissionDeadline = ms => {
    remaining = ms;
    return clock.signal;
  };
  const send = f.ports.request;
  let reads = 0;
  f.ports.request = async (call, ...args) => {
    if (call.method === "thread/read" && !f.turns().length) {
      reads++;
      remaining -= 8_000;
      if (remaining <= 0) clock.abort();
    }
    return send(call, ...args);
  };
  expect(await f.start()).toMatchObject({ ok: true });
  expect(reads).toBe(2);
  expect(clock.signal.aborted).toBeFalse();
  expect(f.turns()).toHaveLength(1);
});

test.each(["approvalPolicy", "reasoningEffort", "sandbox", "model", "source"])(
  "effective root %s mismatch holds the partial session and invalidates support", async key => {
    const f = await scoped();
    const evidence = delegationFixture();
    f.ports.delegation = evidence.delegation;
    const send = f.ports.request;
    f.ports.request = async (call, ...args) => {
      const reply = await send(call, ...args);
      if (call.method === "thread/start" && reply.ok && isRecord(reply.value) && key !== "source") {
        return { ok: true, value: { ...reply.value, [key]: "changed" } };
      }
      return reply;
    };
    if (key === "source") f.root.source = "exec";
    expectDelegationHold(await f.start());
    expect(f.turns()).toBeEmpty();
    expect(await f.saved()).toEqual([f.pending]);
    expect(evidence.delegation.check(f.reservation).ok).toBeFalse();
    expect((await f.start()).ok).toBeFalse();
    expect(f.roots()).toHaveLength(1);
  });

test("a scoped sample cannot qualify a malformed generation", async () => {
  const f = await scoped(false, "unbound");
  f.ports.delegation = delegationFixture().delegation;
  expect((await f.start()).ok).toBeFalse();
  expect(f.calls).toBeEmpty();
  expect(await f.saved()).toEqual([{ state: "starting", reservation: f.reservation }]);
});

test.each(["generation", "scope", "other turn", "assets", "brief"])("recheck after observing delegation rejects changed %s", async fault => {
  const f = await scoped();
  let observed = false;
  const request = f.ports.request;
  f.ports.request = async (r, signal) => {
    if (r.method === "thread/name/set") {
      observed = true;
      if (fault === "generation") f.capacity.generation = "changed";
      if (fault === "scope") f.input.expected.capacityScope!.repositories = ["/another"];
      if (fault === "assets") f.evidence.installation.version = "different";
      if (fault === "brief") f.launch.notes.push("different");
    }
    if (observed && fault === "other turn" && r.method === "thread/turns/list") {
      return { ok: true, value: { data: [{ id: "competing" }], nextCursor: null } };
    }
    return request(r, signal);
  };
  f.ports.delegation = delegationFixture().delegation;
  expect((await f.start()).ok).toBeFalse();
  expect(observed).toBeTrue();
  f.capacity.generation = f.reservation.generation;
  expect(await f.saved()).toEqual([f.pending]);
  expect(f.turns()).toBeEmpty();
});

test("cancellation during root verification cannot send", async () => {
  const f = await scoped();
  const cancel = new AbortController();
  f.ports.cancel = cancel.signal;
  f.ports.delegation = delegationFixture().delegation;
  const send = f.ports.request;
  f.ports.request = async (call, ...args) => {
    if (call.method === "thread/name/set") cancel.abort();
    return send(call, ...args);
  };
  expect((await f.start()).ok).toBeFalse();
  expect(await f.saved()).toEqual([f.pending]);
  expect(f.turns()).toBeEmpty();
});

test.each(["lost reply", "other message", "other turn"])("uncertain scoped send after %s is never retried", async fault => {
  const f = await scoped();
  f.ports.delegation = delegationFixture().delegation;
  const intents: DispatchIntent[] = [];
  f.ports.prepareDispatch = intent => { intents.push(intent); };
  const request = f.ports.request;
  f.ports.request = async (r, signal) => {
    const reply = await request(r, signal);
    if (r.method === "turn/start") {
      if (fault === "lost reply") throw Error("lost");
      if (fault === "other message") r.input[0].text = f.reservation.launchKey;
    }
    if (fault === "other turn" && r.method === "thread/turns/list" && f.turns().length) {
      return { ok: true, value: { data: [{ id: "next", status: "inProgress" }], nextCursor: null } };
    }
    return reply;
  };
  expect((await f.start()).ok).toBeFalse();
  expect((await f.start()).ok).toBeFalse();
  expect(await f.saved()).toEqual([f.pending]);
  expect(f.roots()).toHaveLength(1);
  expect(f.turns()).toHaveLength(1);
  expect(intents).toHaveLength(1);
});

test("receipt-only is an exact delivery check without a phase brief or qualification", async () => {
  const f = await scoped();
  const read = f.ports.read;
  f.ports.read = async (...args) => {
    const sample = unwrap(await read(...args));
    return { ok: true, value: { ...sample, launch: { ...sample.launch, receiptOnly: true } } };
  };
  const support = delegationFixture();
  f.ports.delegation = support.delegation;
  unwrap(await f.start());
  const input = f.turns()[0]!.input;
  expect(input).toEqual(deliveryInput(f.reservation, "feat/alpha", f.launch.commit, f.evidence.installation));
  expect(input[0].text).toContain("Do not execute the phase");
  expect(input[0].text).not.toContain("Crew rules");
  expect(support.reads).toBe(0);
});

test("unscoped turns cannot request qualification or carry an executable phase brief", async () => {
  const legacy = await startFixture(tree);
  const support = delegationFixture();
  legacy.ports.delegation = support.delegation;
  unwrap(await legacy.start());
  const text = legacy.calls.find(r => r.method === "turn/start")!.input[0].text;
  expect(text).toContain("hold for missing scoped authority");
  expect(text).not.toContain("Follow the exact request");
  expect(text).not.toContain("You are a crew worker");
  expect(support.reads).toBe(0);
});

test("PR holds never request phase qualification", async () => {
  const pr = await scoped(true);
  const support = delegationFixture();
  pr.ports.delegation = support.delegation;
  const sent: DispatchIntent[] = [];
  pr.ports.prepareDispatch = intent => { sent.push(intent); };
  unwrap(await pr.start());
  const task = pr.calls.find(r => r.method === "turn/start")!.input[0].text;
  expect(sent).toMatchObject([{ schema: 3, hold: true, binding: { reservation: pr.reservation } }]);
  expect(task).toContain("babysit alpha default hold");
  expect(task).not.toContain("Execute only this phase");
  expect(support.reads).toBe(0);
});

test("only the active lane brief carries merge instructions and the approval boundary", () => {
  const brief = { overseer: "owner", spec: "alpha", tree: "/lane", target: { phase: "3d" },
    specBranch: "feat/alpha", notes: ["first\nsecond"] };
  const active = phaseBrief(brief);
  expect(active).toContain("merge-back alpha --push");
  expect(active).toContain("never the user's approval");
  expect(active).toContain("hold-for-review");
  const inert = heldPhaseData(brief);
  expect(inert).not.toContain("merge-back");
  expect(inert.split("\n")).toHaveLength(1);
  expect(JSON.parse(inert).notes).toEqual(brief.notes);
});

test("the worker distinguishes transient contention from lost support without self-review", () => {
  const brief = phaseBrief({ spec: "alpha", overseer: "owner", tree: "/lane", notes: [], target: { phase: "1" } });
  expect(brief).toContain("retry");
  expect(brief).toContain("same owned session");
  expect(brief).toContain("self-review");
});

test("verified support cannot substitute for the scoped dispatch recorder", async () => {
  const f = await scoped();
  f.ports.delegation = delegationFixture().delegation;
  expect((await f.start()).ok).toBeFalse();
  expect(f.turns()).toBeEmpty();
  expect(await f.saved()).toEqual([f.pending]);
});
