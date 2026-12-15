import { afterEach, beforeEach, expect, test } from "bun:test";
import { joinedActivity } from "../board/joined-activity";
import { crewStatusReport } from "./support/crew/managed-status";
import { checkWorkerAnswer, managedCheck, managedTick } from "./support/crew/managed-tick";
import { managedWorldReader, type ManagedWorldSample } from "./support/crew/managed-world";
import { managedWait } from "./support/crew/managed-wait";
import type { ManagedChoice } from "./support/crew/managed-world-offers";
import { readWorkerReservations } from "../crew/reservations";
import { newRunFile, parseRunFile } from "../crew/run-state";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { notOpenedPrDoc, prBranch } from "../plan/docs/pr-doc";
import { phaseDocPath, prDocPath, questionDocPath, specDocPath } from "../plan/kinds";
import { planSourceOf } from "../plan/read-plans";
import { joinedSpecState } from "../plan/state-source";
import { specLayout } from "../pr/groups";
import { serializeDoc } from "../record/document";
import { META_PATH, RECORD_LAYOUT } from "../record/layout";
import { viewOfTexts, viewWith } from "../record/view";
import { validAnswerRequest } from "../runtime/claude/active-answer";
import { parseQuestionRequest } from "../runtime/codex/question-request";
import { legacyClaudeRef } from "../sessions/own";
import { sessionDocPath } from "../sessions/session-doc";
import { baseRef, boardInputs, NOW, prRow, specFixture, workspaceView } from "./board-factories";
import { fixture, unwrap, world } from "./crew-tick-fixture";
import { observer } from "./crew-observer-fixture";
import { fakeClock } from "./fake-clock";
import { prView } from "./pr-factories";
import { joinedDocs, phaseDoc, questionDoc, sessionDoc, task } from "./record-factories";
import { claimDocument, codexSource, otherCodexSource, runtimeSession } from "./runtime-claim-factories";
import { createTree, type Tree } from "./tree";

let tree: Tree;
beforeEach(() => { tree = createTree("managed-world-"); });
afterEach(() => tree.cleanup());

const spec = "alpha";
const base = { url: "/origin", branch: "main", head: "a".repeat(40) };
const own = legacyClaudeRef("controller");
const cut = { cutFrom: base.head, shipAlone: ["B"] };
const assignments = ["A", "B"].map(group => ({
  path: "/work/" + group, branch: prBranch(spec, group), head: group.toLowerCase().repeat(40), base,
}));
const installations = [own.source, codexSource].map(source => ({
  source, root: "/plugin", version: "1", revision: "sha256:" + "c".repeat(64), skill: "/plugin/skills/spec/SKILL.md",
}));

function setup(question?: unknown, pr = false, recordedFinal = false) {
  const alpha = specFixture(spec, { meta: { owner: "anton" } });
  const phases = [
    phaseDoc({ pr: "A" }), phaseDoc({ id: "2", pr: "A" }),
    phaseDoc({ id: "3", pr: "B", tasks: [task({ id: "3.1", done: pr, evidence: pr ? "built" : undefined })] }),
    phaseDoc({ id: "4", pr: "A", needs: ["3"] }),
  ];
  const b = assignments[1]!;
  const docs = ["A", "B", "default"].map(group => group === "B" && pr
    ? { ...notOpenedPrDoc(spec, group), state: "open" as const, number: 13, headRefOid: b.head }
    : notOpenedPrDoc(spec, group));
  const entries = {
    ...joinedDocs(spec, phases, { layout: 4, owner: "anton", status: "active", specBranch: cut }),
    ...Object.fromEntries(docs.map(d => [prDocPath(spec, d.group), d.group === "default" && recordedFinal
      ? { ...d, state: "green", number: 15, headRefOid: "f".repeat(40) } : d])),
    ...(question ? { [questionDocPath(spec, "q1")]: question } : {}),
  };
  const view = viewOfTexts(new Map(Object.entries(entries).map(([k, v]) => [k, JSON.stringify(v)])), { kind: "at", sha: "d".repeat(40) });
  const plans = planSourceOf({ kind: "read", view, live: true });
  const joined = plans.joined(spec)!;
  alpha.state = joinedSpecState(alpha.node.spec, () => undefined, joined);
  alpha.node.specBranch = cut;
  alpha.node.phases = plans.marks(spec)!;
  const layout = specLayout(alpha.state, cut);
  const worktrees = assignments.map(({ path, branch, head }) => ({
    path, branch, head, locked: false, detached: false, prunable: false, isMain: false,
  }));
  const { sessions, claims, ownSessionId, ...inputs } = boardInputs([alpha, specFixture("beta")], {
    base: baseRef({ sha: base.head }), plans,
    prs: { ok: true, value: pr ? [prRow({ branch: b.branch, number: 13, headRefOid: b.head })] : [] },
    prDocs: new Map([[spec, docs]]), joinedActivity: joinedActivity([joined], worktrees, () => docs),
    workspaces: worktrees.map(w => workspaceView(w.path, [], { branch: w.branch })), worktreePaths: worktrees.map(w => w.path),
  });
  const run = parseRunFile(newRunFile({ spec, runner: "anton", started: "then", overseer: own.id, caps: { workers: 2, babysitters: 1 } }));
  const f = fixture(tree, { ...world(), run });
  const current = f.input.expected;
  current.owner.session = own;
  const sample: ManagedWorldSample = {
    sample: "", caller: current.owner, current, coverage: "complete", legacy: [], otherRepositoryReservations: [],
    run, state: "running", caps: run.caps, otherRuns: [], held: [], now: NOW,
    inputs: {
      ...inputs, snapshot: { sessions: [runtimeSession(own)], coverage: installations.map(({ source }) => ({ source, state: "complete" })) },
      claims: [], claimsByPhase: new Map(), claimedWorktreePaths: new Set(), local: [], remote: [],
      documents: [], remoteDocuments: [], baseStates: inputs.states, worktrees,
    },
    projectShip: "hold-for-review", installations,
    checkouts: assignments.map(assignment => ({ assignment, clean: true, checkout: layout,
      pr: assignment === b && pr ? {
        ...prView({ number: 13, headRefName: b.branch, headRefOid: b.head }),
        origin: base.url, crossRepository: false, baseRefOid: base.head, labels: [], review: "none", deployment: "clear",
      } : undefined,
    })),
  };
  const choices: ManagedChoice[] = phases.map(({ id, pr: group }) => ({
    target: { spec, kind: "execute", id }, owner: "anton", hold: false,
    assignment: group === "A" ? assignments[0]! : b, host: group === "A" ? "codex" : undefined,
  }));
  if (pr) choices.push({ target: { spec, kind: "babysit", id: "B" }, owner: "anton", hold: false, number: 13, assignment: b });
  function bind(onRequest?: () => void) {
    f.ports.read = managedWorldReader(choices, async (nonce, verify, request) => {
      expect(verify().ok).toBeTrue();
      if (request) onRequest?.();
      return { ok: true, value: { ...sample, sample: nonce } };
    });
  }
  bind();
  return { ...f, sample, choices, bind };
}

test("a current joined board feeds one pick per lane, with the runner's ship policy and explicit host choice", async () => {
  const f = setup();
  expect((await f.tick()).map(a => a.state)).toEqual(["owned", "owned"]);
  expect(f.launched.map(r => [r.target.id, r.source])).toEqual([["3", own.source], ["1", codexSource]]);
  expect(f.holds).toEqual([true, true]);
  expect(await f.tick()).toEqual([]);
});

async function decisionFixture(host: "claude" | "codex") {
  const f = setup();
  f.sample.installations = installations.map(i => i.source.runtime === "codex" ? { ...i, source: LOCAL_CODEX } : i);
  const coverage = f.sample.installations.map(i => ({ source: i.source, state: "complete" as const }));
  f.sample.inputs.snapshot.coverage = coverage;
  f.sample.projectShip = "auto";
  f.choices[0]!.host = host;
  const others = f.choices.splice(1);
  f.bind();
  expect(await f.tick()).toMatchObject([{ state: "owned", reservation: { slot: 1, target: { id: "1" } } }]);
  const [worker] = unwrap(await readWorkerReservations(f.ctx));
  if (!worker || worker.state !== "owned") throw Error("missing held worker");
  const { handle } = worker;
  const { session, reservation } = handle;
  const prompt = {
    ...questionDoc({ about: "alpha#1", askedBy: session.id, question: "Which rounding rule should we use?", recommend: "internal note" }),
    askedBySession: { ref: session, host: reservation.machine },
  };
  function refresh(doc: unknown) {
    const inputs = setup(doc).sample.inputs;
    inputs.snapshot.coverage = coverage;
    inputs.snapshot.sessions = [...inputs.snapshot.sessions, runtimeSession(session, { cwd: reservation.cwd, status: "idle" })];
    f.sample.inputs = inputs;
  }
  const { port } = observer(handle, { activity: "completed", children: { yielded: "clear", descendants: "clear", foreground: "clear" } });
  f.ports.observers = [port];
  f.choices.push(...others);
  f.bind();
  refresh(prompt);
  return { ...f, refresh, prompt, worker, port };
}

async function registeredDecision(host: "claude" | "codex", gate = false) {
  const f = await decisionFixture(host);
  const { session, reservation } = f.worker.handle;
  const { inputs } = f.sample;
  if (inputs.plans.record.kind !== "read") throw Error("missing board");
  const initial = inputs.plans.record.view;
  const writer = sessionDoc({ ref: session, who: reservation.user, host: reservation.machine, spec, branch: assignments[0]!.branch,
    mode: "execute", tree: "A", planVersion: 1 });
  const phase = phaseDoc({ pr: "A", ...(gate && { tasks: [task({ gate: true, text: "Gate: confirm rounding" })] }) });
  const question = { ...f.prompt, ...(gate && { kind: "gate", about: "alpha#1:1.1" }) };
  const answer = { text: gate ? "Approve gate abcdef1234567890" : "private reply", actor: f.prompt.askedBySession,
    by: reservation.user, at: "2026-11-13T12:00:00Z" };
  function publish(doc: object, registration = writer, current = phase) {
    const view = viewWith(initial, [
      { path: META_PATH, text: serializeDoc({ layout: RECORD_LAYOUT }) },
      { path: sessionDocPath(session), text: serializeDoc(registration) },
      { path: phaseDocPath(spec, "1"), text: serializeDoc(current) },
      { path: questionDocPath(spec, "q1"), text: serializeDoc(doc) },
    ]);
    inputs.plans = planSourceOf({ kind: "read", live: true, view });
  }
  publish(question);
  const held = unwrap(await managedCheck(f.input, f.ports)).workers[0];
  if (held?.kind !== "attention" || !held.question) throw Error("missing held question");
  const after = () => checkWorkerAnswer(f.input, f.ports, held);
  return { ...f, held, question, writer, answer, phase, publish, after };
}

test.each(["claude", "codex"] as const)("%s registered writer can preview the original decision while the controller holds capacity", async host => {
  const f = await registeredDecision(host);
  const preview = f.held.question?.preview;
  if (!preview || preview.host !== host) throw Error("missing registered preview");
  if (preview.host === "codex") expect(parseQuestionRequest(preview.request)).toEqual({ action: "answer", spec, phase: "1" });
  else expect(validAnswerRequest(preview.request)).toBeTrue();
  expect(JSON.stringify(preview)).not.toContain(f.prompt.askedBy);
  expect(JSON.stringify(preview)).not.toContain(f.prompt.recommend!);
  const status = crewStatusReport(spec, unwrap(await managedCheck(f.input, f.ports)));
  expect(status).toContain("Slot 1 held · alpha phase 1");
  expect(status).toContain(JSON.stringify(f.prompt.question));
  expect(status).toContain('session with "answer alpha 1"');
  expect(status).toContain("Eligible · alpha phase 3");
  for (const hidden of [preview.binding, f.prompt.askedBy, f.prompt.recommend!, f.worker.handle.reservation.cwd])
    expect(status).not.toContain(hidden);
  expect((await f.after()).ok).toBeFalse();
  f.publish({ ...f.question, answer: f.answer });
  f.sample.caps.workers = 1;
  const recorded = await f.after();
  expect(recorded).toMatchObject({ ok: true, value: { kind: "answer-recorded", capacity: "hold", id: "q1",
    check: { offers: [], workers: [{ worker: f.worker, capacity: "hold" }] } } });
  expect(JSON.stringify(recorded)).not.toContain("private reply");
  expect(await f.tick()).toEqual([]);
  f.sample.caps.workers = 2;
  expect(await f.after()).toMatchObject({ ok: true, value: { check: {
    offers: [{ request: { target: { spec, kind: "execute", id: "3" } } }],
  } } });
  expect(f.launched).toHaveLength(1);
  expect(await f.tick()).toMatchObject([{ state: "owned", reservation: { slot: 2, target: { spec, id: "3" } } }]);
  expect(await f.tick()).toEqual([]);
  expect(unwrap(await readWorkerReservations(f.ctx))).toContainEqual(f.worker);
  expect(f.launched.map(r => r.target.id)).toEqual(["1", "3"]);
});

test("the explicit Codex gate route is separate from ordinary answer and never approves on behalf of a worker", async () => {
  const f = await registeredDecision("codex", true);
  const preview = f.held.question?.preview;
  if (preview?.host !== "codex") throw Error("missing gate preview");
  expect(parseQuestionRequest(preview.request)).toEqual({ action: "unpark", spec, phase: "1" });
  const status = crewStatusReport(spec, unwrap(await managedCheck(f.input, f.ports)));
  expect(status).toContain("Board gate q1 · task 1.1");
  expect(status).toContain('"unpark alpha 1"');
  expect((await f.after()).ok).toBeFalse();
  f.publish({ ...f.question, answer: { ...f.answer, text: "yes" } });
  expect((await f.after()).ok).toBeFalse();
  f.publish({ ...f.question, answer: f.answer });
  expect(await f.after()).toMatchObject({ ok: true, value: { kind: "answer-recorded", capacity: "hold" } });
  expect(unwrap(await readWorkerReservations(f.ctx))).toEqual([f.worker]);
});

test("a Claude gate remains visible without an unsupported preview or controller answer", async () => {
  const f = await registeredDecision("claude", true);
  expect(f.held.question).toMatchObject({ kind: "gate", id: "q1" });
  expect(f.held.question).not.toHaveProperty("preview");
  expect(crewStatusReport(spec, unwrap(await managedCheck(f.input, f.ports)))).not.toContain('"answer alpha 1"');
  expect((await f.after()).ok).toBeFalse();
  expect(unwrap(await readWorkerReservations(f.ctx))).toEqual([f.worker]);
});

test("a new question, altered phase, withdrawn registration or other answerer cannot resolve a prior worker decision", async () => {
  const f = await registeredDecision("codex");
  const answered = { ...f.question, answer: f.answer };
  for (const doc of [
    { ...answered, question: "A replacement?" }, { ...answered, recommend: "a different option" },
    { ...answered, answer: { ...f.answer, actor: { ...f.answer.actor, host: "another" } } },
    { ...answered, answer: { ...f.answer, by: "another" } },
  ]) {
    f.publish(doc);
    expect((await f.after()).ok).toBeFalse();
  }
  f.publish(answered, { ...f.writer, mode: "overseer" });
  expect((await f.after()).ok).toBeFalse();
  f.publish(answered, f.writer, { ...f.phase, title: "changed" });
  expect((await f.after()).ok).toBeFalse();
  f.publish(answered);
  const observe = f.port.observe;
  f.port.observe = async (...args) => {
    f.publish({ ...answered, answer: { ...f.answer, text: "changed response" } });
    return observe(...args);
  };
  expect((await f.after()).ok).toBeFalse();
  expect(unwrap(await readWorkerReservations(f.ctx))).toEqual([f.worker]);
});

test.each(["claude", "codex"] as const)("%s decision holds the worker and still offers the independent lane once", async host => {
  const f = await decisionFixture(host);
  const record = f.sample.inputs.plans.record;
  if (record.kind !== "read") throw Error("missing board");
  const question = { spec, phase: "1", id: "q1", version: record.view.version(questionDocPath(spec, "q1"))!,
    kind: "question", question: f.prompt.question } as const;
  const expected = { kind: "attention", workers: [{ worker: f.worker, capacity: "hold", question }],
    offers: [{ request: { target: { spec, kind: "execute", id: "3" } } }] };
  const timing = { intervalMs: 10, timeoutMs: 30, clock: fakeClock() };
  expect(unwrap(await managedWait(f.input, f.ports, timing))).toMatchObject({ settled: true, value: expected });
  expect(timing.clock.sleeps).toBeEmpty();
  const check = unwrap(await managedCheck(f.input, f.ports));
  expect(check).toMatchObject(expected);
  expect(check).not.toHaveProperty("pendingDecisions");
  const row = check.workers[0]!;
  if (row.kind !== "attention") throw Error("missing decision");
  expect(row.question).toEqual(question);
  f.sample.caps.workers = 1;
  expect(await managedTick(f.input, f.ports)).toMatchObject({ ok: true, value: [], check: { ...expected, offers: [] } });
  f.sample.caps.workers = 2;
  expect(await managedTick(f.input, f.ports)).toMatchObject({ ok: true, check: expected, value: [
    { state: "owned", reservation: { slot: 2, target: { spec, id: "3" } } },
  ] });
  expect(await f.tick()).toEqual([]);
  expect(f.launched.map(row => row.target.id)).toEqual(["1", "3"]);
  expect(unwrap(await readWorkerReservations(f.ctx))).toContainEqual(f.worker);
});

test("only the current qualified asker on the owned checkout supplies a phase question", async () => {
  const f = await decisionFixture("codex");
  const { askedBySession: actor } = f.prompt;
  const check = async () => unwrap(await managedCheck(f.input, f.ports)).workers[0];
  for (const change of [
    { askedBySession: undefined }, { askedBySession: { ...actor, host: "other" } },
    { askedBySession: { ...actor, ref: { ...actor.ref, source: otherCodexSource } } },
    { askedBy: "other" }, { about: "alpha#2" }, { about: "card:c1" },
    { answer: { text: "Round up", by: "anton", at: "2026-11-13T12:00:00Z" } },
    { kind: "gate", about: "alpha#1:1.1" },
  ]) {
    f.refresh({ ...f.prompt, ...change });
    expect(await check()).not.toHaveProperty("question");
  }
  f.refresh(f.prompt);
  f.sample.inputs.snapshot.sessions.at(-1)!.cwd = "/other";
  expect(await check()).not.toHaveProperty("question");
  f.refresh(f.prompt);
  const inputs = f.sample.inputs;
  if (inputs.plans.record.kind !== "read") throw Error("missing board");
  const view = inputs.plans.record.view;
  const apply = (path: string, doc: object) => {
    inputs.plans = planSourceOf({ kind: "read", live: true, view: viewWith(view, [{ path, text: JSON.stringify(doc) }]) });
  };
  apply(questionDocPath(spec, "q2"), { ...f.prompt, id: "q2" });
  expect(await check()).not.toHaveProperty("question");
  apply(specDocPath(spec), { ...inputs.plans.joined(spec)!.spec, owner: "other" });
  inputs.nodes.get(spec)!.meta.owner = "other";
  expect(await check()).not.toHaveProperty("question");
  f.refresh(f.prompt);
  f.ports.observers = [observer(f.worker.handle, { newestTurn: "substitute" }).port];
  expect(await check()).not.toHaveProperty("question");
  f.ports.observers = [observer(f.worker.handle).port];
  expect(await check()).not.toHaveProperty("question");
  expect(unwrap(await readWorkerReservations(f.ctx))).toEqual([f.worker]);
  expect(f.launched).toHaveLength(1);
});

test("a pending approval must identify the actual next gate, and changed questions invalidate a sampled check", async () => {
  const f = await decisionFixture("codex");
  f.refresh({ ...f.prompt, kind: "gate", about: "alpha#1:1.1" });
  const inputs = f.sample.inputs;
  if (inputs.plans.record.kind !== "read") throw Error("missing board");
  const view = viewWith(inputs.plans.record.view, [{ path: phaseDocPath(spec, "1"),
    text: JSON.stringify(phaseDoc({ pr: "A", tasks: [task({ text: "Gate: confirm rounding", gate: true })] })) }]);
  inputs.plans = planSourceOf({ kind: "read", live: true, view });
  expect(unwrap(await managedCheck(f.input, f.ports))).toMatchObject({ workers: [{
    capacity: "hold", question: { spec, phase: "1", id: "q1", kind: "gate", task: "1.1" },
  }] });
  const observe = f.port.observe;
  f.port.observe = async (...args) => {
    f.refresh({ ...f.prompt, question: "A different decision?" });
    return observe(...args);
  };
  expect((await managedTick(f.input, f.ports)).ok).toBeFalse();
  expect(f.launched).toHaveLength(1);
});

test("open questions, run questions and raw claims protect work even before a managed worker registers", async () => {
  const f = setup(questionDoc({ about: "alpha#1:1.1", kind: "gate" }));
  f.sample.run.unanswered.push({ spec, phase: "3", id: "q2" });
  const result = unwrap(await f.ports.read("nonce", () => ({ ok: true, value: true })));
  expect(result.world.questions.map(q => q.about)).toEqual(["alpha#1:1.1"]);
  expect(result.world.ready.map(r => r.phase)).toEqual(["3", "2"]);
  expect(await f.tick()).toEqual([]);
  f.sample.run.unanswered = [];
  f.sample.inputs.documents = [claimDocument({ phase: "pr-B" })];
  expect(await f.tick()).toEqual([]);
});

test("malformed, mismatched or unreadable questions are not an empty question list", async () => {
  for (const q of [{}, questionDoc({ about: "alpha#1", id: "q2" }), questionDoc({ about: "other#1" }),
    questionDoc({ about: "alpha#1:5", kind: "gate" })]) {
    const f = setup(q);
    expect(await managedTick(f.input, f.ports)).toMatchObject({ ok: false, reason: "unverified crew questions" });
    expect(f.launched).toEqual([]);
  }
});

test("missing owner or hold evidence cannot become shared work or permission to ship", async () => {
  for (const key of ["owner", "hold"]) {
    const f = setup();
    for (const choice of f.choices) Reflect.deleteProperty(choice, key);
    f.bind();
    expect(await f.tick()).toEqual([]);
  }
});

test("an ordinary park and a busy checkout are respected on the board", async () => {
  const f = setup(questionDoc({ about: "alpha#3" }));
  const { snapshot } = f.sample.inputs;
  snapshot.sessions = [...snapshot.sessions, runtimeSession(undefined, { status: "busy", cwd: assignments[0]!.path })];
  expect(await f.tick()).toEqual([]);
});

test("a held final PR protects its lanes even with a spurious babysit choice", async () => {
  const f = setup();
  f.sample.inputs.prs = { ok: true, value: [prRow({ branch: "feat/alpha", labels: ["hold-for-review"] })] };
  f.choices.push({ target: { spec, kind: "babysit", id: "default" }, owner: "anton", hold: false,
    assignment: assignments[0]!, number: 1 });
  f.bind();
  await f.tick();
  expect(f.launched.map(r => r.target.id)).toEqual(["3"]);
});

test("a board projection cannot silently clear a green final PR in the live record", async () => {
  const f = setup(undefined, false, true);
  await f.tick();
  expect(f.launched.map(r => r.target.id)).toEqual(["3"]);
});

test("a single-spec crew without ship settings preserves the final review hold", async () => {
  const f = setup();
  f.sample.projectShip = null;
  await f.tick();
  expect(f.holds).toEqual([true, true]);
});

test("a final PR approval with a review hold discovered during reservation still protects its lanes", async () => {
  const f = setup();
  f.sample.projectShip = "auto";
  const branch = prBranch(spec, "default");
  const head = "f".repeat(40);
  const assignment = { branch, head, path: "/work/final", base };
  f.bind(() => {
    f.sample.checkouts = [...f.sample.checkouts.slice(0, 2), {
      assignment, clean: true, checkout: f.sample.checkouts[0]!.checkout,
      pr: {
        ...prView({ number: 15, headRefName: branch, headRefOid: head }),
        origin: base.url, crossRepository: false, baseRefOid: base.head, labels: ["hold-for-review"],
        review: "approved", reviewedHead: head, deployment: "clear",
      },
    }];
  });
  expect((await f.tick()).map(a => a.state)).toEqual(["owned", "refused"]);
  expect(f.launched.map(r => r.target.id)).toEqual(["3"]);
});

test("incomplete source coverage, board view or run evidence refuses selection", async () => {
  const changes: ((s: ManagedWorldSample) => void)[] = [
    s => { s.inputs.snapshot.coverage = s.inputs.snapshot.coverage.slice(1); },
    s => { s.inputs.remoteDocuments = undefined; },
    s => { s.inputs.plans.pending = 1; },
    s => { s.inputs.prs = "local"; },
    s => { s.inputs.counts.unknownBase = 1; },
    s => { s.inputs.plans.record = { kind: "none" }; },
    s => { s.inputs.nodes.get(spec)!.meta.owner = undefined; },
    s => { s.inputs.states.get(spec)!.phases[0]!.edges.pr = "B"; },
    s => { s.inputs.prDocs = new Map(); },
    s => { s.run.spec = undefined; },
    s => { Reflect.deleteProperty(s.run, "unanswered"); },
    s => { Reflect.deleteProperty(s, "projectShip"); },
    s => { Reflect.deleteProperty(s, "held"); },
    s => { s.coverage = "incomplete"; },
  ];
  for (const change of changes) {
    const f = setup();
    change(f.sample);
    expect((await managedTick(f.input, f.ports)).ok).toBeFalse();
    expect(f.launched).toEqual([]);
  }
});

test("reservation refresh refuses stale checkout, new gate and changed ship mode", async () => {
  for (const change of ["checkout", "gate", "hold"]) {
    const f = setup();
    f.sample.held = [{ kind: "execute", spec, id: "3" }];
    f.bind(() => {
      if (change === "gate") f.sample.inputs = setup(questionDoc({ about: "alpha#1:1.1", kind: "gate" })).sample.inputs;
      if (change === "hold") f.sample.projectShip = "auto";
      if (change === "checkout") f.sample.inputs.worktrees = f.sample.inputs.worktrees.map(w => ({ ...w, head: "e".repeat(40) }));
    });
    expect((await f.tick()).map(a => a.state)).toEqual(["refused"]);
    expect(unwrap(await readWorkerReservations(f.ctx))).toEqual([]);
    expect(f.launched).toEqual([]);
  }
});

test("ship-alone PR uses existing exact-head review and deployment checks", async () => {
  for (const change of ["label", "review", "deploy", "head", "missing", "ok"]) {
    const f = setup(undefined, true);
    f.sample.held = [{ kind: "execute", spec, id: "1" }];
    const checkout = f.sample.checkouts[1]!;
    const evidence = checkout.pr!;
    if (change === "label") evidence.labels = ["hold-for-review"];
    if (change === "review") evidence.review = "review-required";
    if (change === "deploy") evidence.deployment = "held";
    if (change === "head") evidence.headRefOid = base.head;
    if (change === "missing") checkout.pr = undefined;
    await f.tick();
    expect(f.launched.map(r => r.target.kind)).toEqual(change === "ok" ? ["babysit"] : []);
    expect(f.holds).toEqual(change === "ok" ? [true] : []);
  }
});
