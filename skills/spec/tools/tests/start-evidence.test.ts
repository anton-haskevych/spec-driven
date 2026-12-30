import { afterEach, expect, test } from "bun:test";
import { previewCrew } from "../commands/crew/preview-crew";
import { tickCrew } from "../commands/crew/tick-crew";
import { verifyStart } from "../crew/verify-start";
import { markRequiredChecks } from "../graph/nodes";
import type { PhaseDoc } from "../plan/docs/phase-doc";
import { questionDocPath } from "../plan/kinds";
import { planSourceOf } from "../plan/read-plans";
import { aboutPhase } from "../questions/question-doc";
import { boardInputs, specFixture } from "./board-factories";
import { crewInHub, type CrewInHub } from "./crew-in-hub";
import { heldClaim } from "./factories";
import type { PlanSource } from "../plan/read-plans";
import { BOARD_LAYOUT, META_PATH } from "../record/layout";
import type { UnsentChange } from "../record/unsent";
import { fakeChanges, fakeRecord, fakeRecordReadPort, seedRecord, viewOf } from "./fake-record";
import { joinedDocs, phaseDoc, questionDoc, task } from "./record-factories";
import { withSettings } from "./tree";

let crew: CrewInHub | undefined;
afterEach(() => { crew?.cleanup(); crew = undefined; });

async function dependent(consumer: Partial<PhaseDoc>, producers = [phaseDoc({ tasks: [task({ done: true })] })]) {
  const { work } = consumer, f = crew = await crewInHub({ spec: "alpha", ...((work === "setup" || work === "check") && { work }) });
  const peers: PhaseDoc[] = [];
  const target = phaseDoc({ pr: "A", ...consumer });
  const layout = 8, specBranch = { cutFrom: f.git.head, shipAlone: ["A"] };
  const published = { status: "active", owner: f.runs()[0]!.runner as string | undefined, approved: false };
  function board() {
    const approval = questionDoc({ about: aboutPhase("alpha", "1", "1.2"), kind: "gate",
      answer: { text: "Approved", by: "Anton", at: "2026-10-01T00:00:00Z" } });
    const view = viewOf({ ...joinedDocs("alpha", [target, ...peers], { layout, specBranch, owner: published.owner }),
      ...joinedDocs("beta", producers, { layout, status: published.status }),
      ...(published.approved && { [questionDocPath("alpha", "q1")]: approval }) });
    const plans = planSourceOf({ kind: "read", live: true, view });
    const fixtures = ["alpha", "beta"].map(name => {
      const { node } = specFixture(name);
      const fields = plans.fields(name)!;
      node.phases = plans.marks(name)!;
      node.specBranch = fields.specBranch;
      node.status = fields.status;
      node.meta.owner = fields.owner;
      return { node, state: { ...plans.state(node.spec, () => undefined), reviewed: true } };
    });
    const nodes = new Map(fixtures.map(({ node }) => [node.spec.name, node]));
    markRequiredChecks(nodes);
    return boardInputs(fixtures, { nodes, plans, sessions: { ok: true, value: [] } });
  }
  f.deps.observeBoard = async () => ({ ok: true, value: board() });
  return { ...f, peers, target, producers, published, board,
    start: () => f.launch("execute", "alpha", "1"),
    schedule: () => tickCrew(f.root, ["--spec", "alpha"], f.crews, f.deps),
    preview: () => previewCrew(f.root, "alpha", f.crews, f.deps, { board: board() }) };
}

test("preview, tick and named launch all wait for the design approval before implementation", async () => {
  const f = await dependent({ gate: "design", tasks: [task(), task({ id: "1.2", text: "Gate: accept the design" })] });
  expect(await f.preview()).toContain("approval required for 1.2");
  await f.schedule();
  expect(await f.start()).toContain("approval required for 1.2");
  expect(f.workers()).toBeEmpty();
  f.published.approved = true;
  expect(await f.preview()).toContain("Crew picks 1");
  expect(await f.start()).toContain("Launched:");
  expect(f.sent()).toBe(1);
});

test.each([false, true])("waking an ended worker rechecks the producer after an earlier claim: %s", async claimed => {
  const f = await dependent({ needs: ["beta#1"] });
  expect(await f.start()).toContain("Launched:");
  if (claimed) {
    const session = "dead0001-1234-4567-8912-123456789abc";
    const worker = f.session(session);
    expect(await worker.enter("1")).toBe("in");
    worker.claimed("1");
    expect(await worker.leave("1")).toBeTrue();
    f.close(session);
  }
  f.later();
  f.jobs.get("dead0001")!.settled = true;
  f.die();
  f.producers[0]!.tasks[0]!.done = false;
  const name = f.workers()[0]!.session!;
  expect(await f.message(name, "--resume")).toContain("needs beta#1");
  expect(f.woken).toBeEmpty();
  f.producers[0]!.tasks[0]!.done = true;
  expect(await f.message(name, "--resume")).toContain("works again");
  expect(f.woken).toHaveLength(1);
});

test.each(["tick", "named"])("%s requires a scan after placement when a producer reopens", async path => {
  const f = await dependent({ needs: ["beta#1"] });
  const prior = f.board();
  const { place } = f.deps;
  let placement: number | undefined;
  f.deps.place = async (...args) => {
    f.later();
    f.producers[0]!.tasks[0]!.done = false;
    placement = f.now();
    return place!(...args);
  };
  f.deps.observeBoard = async since => ({ ok: true, value: placement && since && since >= placement ? f.board() : prior });
  await (path === "tick" ? f.schedule() : f.start());
  expect(f.sent()).toBe(0);
  expect(f.workers()).toMatchObject([{ state: "withdrawn" }]);
});

// What waits to be sent, and a sender that takes what `goes` lets it. More is saved while it works.
function waitingToGo(f: Awaited<ReturnType<typeof dependent>>, goes: boolean) {
  const change = (id: number, spec: string): UnsentChange => ({ id, command: "field", args: { spec, key: "status", value: "active" }, commonDir: f.common, marker: "m" + id, madeAt: f.now(), held: false });
  let waiting = ["alpha", "beta", "gamma"].map((spec, index) => change(index + 1, spec));
  withSettings(f.tree);
  const { run } = f.deps.runner;
  f.deps.runner.run = (args, options) => args.join(" ") === "git remote get-url origin" ? { code: 0, stdout: "/origin", stderr: "" } : run(args, options);
  const record = fakeRecord(), awaited: number[][] = [];
  const { view } = f.board().plans.record as Extract<PlanSource["record"], { kind: "read" }>;
  seedRecord(record, { [META_PATH]: { layout: BOARD_LAYOUT }, ...Object.fromEntries(view.paths().map(path => [path, view.doc(path)])) });
  f.deps.seams = { recordPorts: () => ({ port: record, read: fakeRecordReadPort(record), changes: { ...fakeChanges(record), waiting: () => ({ ok: true, value: waiting }),
    async letLeave(these) {
      const asked = waiting.filter(these);
      awaited.push(asked.map(({ id }) => id));
      waiting = [...goes ? waiting.filter(each => !asked.includes(each)) : waiting, change(9, "alpha")];
      return goes ? [] : asked;
    } } }) };
  return awaited;
}

test.each(["tick", "named", "tick, nothing goes", "named, nothing goes"])("%s waits once for what the start depends on", async path => {
  const f = await dependent({ needs: ["beta#1"] }), goes = !path.includes("nothing");
  const awaited = waitingToGo(f, goes);
  const said = await (path.startsWith("tick") ? f.schedule() : f.start());
  expect(awaited, said).toEqual([[1, 2]]);
  expect(f.sent(), said).toBe(goes ? 1 : 0);
  if (!goes) expect(said).toContain("unpublished board change #1");
});

test("a crew without room waits for nothing", async () => {
  const f = await dependent({ needs: ["beta#1"] });
  await f.start();
  const awaited = waitingToGo(f, true);
  await f.schedule();
  expect(awaited).toBeEmpty();
});

test("a second claimant cannot launch even when its producer is ready", async () => {
  const f = await dependent({ needs: ["beta#1"] });
  const board = f.board();
  board.claims = [heldClaim("live", { spec: "alpha", phase: "1", workspace: "/other" })];
  f.deps.observeBoard = async () => ({ ok: true, value: board });
  await f.schedule();
  const result = await f.start();
  expect(f.sent(), result).toBe(0);
  expect(f.workers()).toBeEmpty();
});

const merge = "b".repeat(40);
const merged = () => phaseDoc({ tasks: [task({ done: true })], merges: [{ number: 10, mergedSha: merge, head: "d".repeat(40), tasks: ["1.1"] }] });

test("a reused independent checkout needs the exact merge that satisfied its wait", async () => {
  const f = await dependent({ needsMerged: ["beta"] }, [merged()]);
  const { run } = f.deps.runner;
  let present = false;
  f.deps.runner.run = (args, options) => {
    if (args.includes("merge-base") && options?.cwd === f.lane && args.at(-2) === merge && args.at(-1) === f.git.head)
      return { code: present ? 0 : 1, stdout: "", stderr: "" };
    return run(args, options);
  };
  expect(await f.preview()).toContain("Crew picks 1");
  expect(await f.start()).toContain("beta#1");
  expect(f.sent()).toBe(0);
  present = true;
  expect(await f.start()).toContain("Launched:");
  expect(f.sent()).toBe(1);
});

test.each(["target", "merge", "owner", "unrelated"])("selection binds affected facts only during placement of %s", async changed => {
  const f = await dependent({ needsMerged: ["beta#1"] }, [merged(), phaseDoc({ id: "2" })]);
  f.git.merged = true;
  const { place } = f.deps;
  f.deps.place = async (...args) => {
    if (changed === "target") f.target.tasks[0]!.text = "Different work";
    if (changed === "merge") f.producers[0]!.merges![0]!.mergedSha = "e".repeat(40);
    if (changed === "owner") f.published.owner = undefined;
    if (changed === "unrelated") f.producers[1]!.tasks[0]!.done = true;
    return place!(...args);
  };
  await f.schedule();
  expect(f.sent()).toBe(changed === "unrelated" ? 1 : 0);
  expect(f.workers()[0]?.state).toBe(changed === "unrelated" ? "started" : "withdrawn");
});

test("a named capability needs deployment even after the producer closes", async () => {
  const f = await dependent({ needsDeployed: ["beta#1"] }, [merged()]);
  f.published.status = "done";
  expect(await f.preview()).toContain("needs deployed beta#1");
  await f.schedule();
  expect(await f.start()).toContain("needs deployed beta#1");
  f.producers[0]!.deployed = "2026-12-01";
  f.published.status = "abandoned";
  expect(await f.start()).toContain("abandoned producer");
  expect(f.sent()).toBe(0);
  f.published.status = "done";
  expect(await f.start()).toContain("Launched:");
  expect(f.sent()).toBe(1);
});

test("deployment of all code leaves a required cross-spec check open", async () => {
  const check = phaseDoc({ id: "2", code: false, work: "check" });
  const f = await dependent({ needsDeployed: ["beta"] }, [{ ...merged(), deployed: "2026-12-01" }, check]);
  f.peers.push(phaseDoc({ id: "2", code: false, work: "check", needs: ["beta#2"] }));
  expect(await f.start()).toContain("beta#2");
  expect(f.sent()).toBe(0);
  check.tasks[0]!.done = true;
  expect(await f.start()).toContain("Launched:");
  expect(f.sent()).toBe(1);
});

test.each(["active", "done", "abandoned"])("only logical completion survives retirement in a %s producer", async status => {
  const f = await dependent({ needs: ["beta"] }, [
    { ...merged(), retired: { reason: "removed" }, deployed: "2026-12-01" },
    phaseDoc({ id: "2", code: false, work: "check" }),
    phaseDoc({ id: "3", code: false, work: "ask" }),
  ]);
  f.published.status = status;
  f.peers.push(phaseDoc({ id: "2", pr: "B", needsDeployed: ["beta"] }), phaseDoc({ id: "3", pr: "C", needsMerged: ["beta"] }));
  expect(await f.launch("execute", "alpha", "3")).toContain("needs merged beta");
  expect(await f.launch("execute", "alpha", "2")).toContain("needs deployed beta");
  expect(f.sent()).toBe(0);
  await f.schedule();
  expect(f.workers().map(w => w.target)).toEqual(["1"]);
  expect(f.sent()).toBe(1);
});

test("a reopened phase in an explicit range is still owed after deployment", async () => {
  const two = phaseDoc({ id: "2", deployed: "2026-12-01" });
  const f = await dependent({ needsDeployed: ["beta#1-2"] }, [{ ...merged(), deployed: "2026-12-01" }, two]);
  expect(await f.start()).toContain("needs deployed beta#2");
  expect(f.sent()).toBe(0);
  two.tasks[0]!.done = true;
  expect(await f.start()).toContain("Launched:");
});

test("an unresolved checkout cannot be cleared by a coordination note or a clean first look", async () => {
  const f = await dependent({});
  const board = f.board();
  const workspace = { path: f.lane, branch: "feat/alpha-pr-a", head: f.git.head, prunable: false, detached: false, locked: false, isMain: false };
  const failed = { ...board, incomplete: [{ workspace, kind: "timeout" as const, reason: "status timed out", specs: [] }] };
  f.deps.observeBoard = async () => ({ ok: true, value: failed });
  const result = await f.launch("execute", "alpha", "1", "--note", "coordinated");
  expect(result).toContain("status timed out");
  expect(result).toContain(f.lane);
  expect(f.workers()).toBeEmpty();
  f.deps.observeBoard = async since => ({ ok: true, value: since === undefined ? board : failed });
  await f.schedule();
  expect(f.sent()).toBe(0);
  expect(f.workers()).toMatchObject([{ state: "withdrawn" }]);
});

test("a setup worker starts before an open Gate: task and never at one, and a named release check passes the look at its claim", async () => {
  const f = await dependent({ pr: undefined, work: "setup", code: false, gate: "outward", tasks: [task(), task({ id: "1.2", text: "Gate: Anton approves the mailing" }), task({ id: "1.3" })] });
  f.target.tasks[0]!.done = true;
  expect(await f.start()).toContain("approval required for 1.2");
  expect(f.sent()).toBe(0);
  f.target.tasks[0]!.done = false;
  expect(await f.start()).toContain("Launched:");
  f.target.needsMerged = ["beta#1"];
  f.producers[0]!.merges = [{ number: 7, head: "b".repeat(40), mergedSha: "c".repeat(40), tasks: ["1.1"] }];
  const { plans } = f.board(), asked = (branch: string) => verifyStart(f.root, f.deps.runner, plans, { spec: "alpha", phase: "1", branch, person: f.published.owner!, selected: undefined });
  expect(asked("work/alpha/1")).toBeUndefined();
  expect(asked("feat/alpha-pr-a")).toBe("the target phase or branch changed");
  Object.assign(f.target, { work: "ask" });
  const changed = f.board().plans;
  expect(verifyStart(f.root, f.deps.runner, changed, { spec: "alpha", phase: "1", branch: "work/alpha/1", person: f.published.owner! })).toBe("the target phase changed");
});
