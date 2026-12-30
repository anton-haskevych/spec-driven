import { resumedCrew } from "./resume-board";
import { describe, expect, test } from "bun:test";
import type { Hold } from "../crew/holds";
import { crewChoices } from "./crew-choices";
import type { TickWorld } from "../commands/crew/tick-world";
import type { PrDoc } from "../plan/docs/pr-doc";
import { readySet } from "../ready/ready-set";
import { boardFacts } from "../crew/wait-board";
import type { PhaseDoc } from "../plan/docs/phase-doc";
import { closedWork } from "../crew/closed-work";
import type { Worker } from "../crew/rules/crews";
import { specLayout } from "../pr/groups";
import { readyRow } from "./board-factories";
import { heldClaim } from "./factories";
import { joinedDocs, phaseDoc, prDoc, releaseRequest, sealedRelease, task } from "./record-factories";
import type { ReleaseRequest } from "../plan/docs/release-doc";
import { planSourceOf } from "../plan/read-plans";
import { viewOf } from "./fake-record";
import { planned, SPEC } from "./release-world";

const build = phaseDoc({ id: "11", pr: "A", tasks: [task({ id: "11.1", text: "Build the reader", done: true, evidence: "a".repeat(40) })] });
const check = phaseDoc({ id: "11a", work: "check", code: false, needsMerged: ["11"], tasks: [task({ id: "11.2", text: "Read the installed version" })] });
const merges = [{ number: 7, head: "b", mergedSha: "c", tasks: ["11.1"] }];

describe("what a tick says about releases", () => {
  const tick = (world: Partial<TickWorld>, more: Parameters<typeof crewChoices>[1] = {}) => crewChoices(world, { spec: SPEC, run: { runner: "anton-haskevych" }, ...more });

  const looped = () => planned([build, check, phaseDoc({ id: "12", pr: "B", needs: ["11a"] }), phaseDoc({ id: "14", pr: "C" })]);

  test("a loop is shown with its path and the independent phase still starts", () => {
    const { plans: _reads, ...rest } = looped().world;
    const { text, starts } = tick({ ...rest, ready: [readyRow({ spec: SPEC, phase: "14", prGroup: "C" })] });
    expect(text).toMatch(/Dead end · .*merge 11.*final PR.*12/);
    expect(text).toContain("crew direct");
    expect(starts).toEqual([`${SPEC} 14`]);
  });

  test("the loop is shown while nothing may start", () => {
    expect(tick(looped().world, { paused: true })).toMatchObject({ starts: [], text: expect.stringContaining("Dead end") });
  });

  test("an ordinary wait says nothing; a verified merge names the launch, and nothing starts by itself", () => {
    expect((tick(planned([build, check], ["A"], [prDoc({ group: "A", number: 7, state: "green" })]).world)).text).not.toContain("11a");
    const { world } = planned([{ ...build, merges }, check], ["A"]), ready = [readyRow({ spec: SPEC, phase: "11a" })];
    const line = "Release check: alpha 11a can be verified now. Next: crew launch execute alpha 11a";
    expect(tick({ ...world, ready })).toMatchObject({ starts: [], notices: [line] });
    // The crew of the whole board hears it too, for a spec that has no crew of its own.
    const { plans: _, ...alone } = world, layouts = new Map([[SPEC, specLayout(alone.states!.get(SPEC)!)]]);
    expect(crewChoices({ ...alone, layouts, ready }, { run: { runner: "anton-haskevych" } })).toMatchObject({ starts: [], notices: [line] });
  });

  test("the line is silent while a worker or a claim has the check, and after a break it goes on by itself", () => {
    const { world: { plans: _, ...world } } = planned([{ ...build, merges }, check], ["A"]), ready = [readyRow({ spec: SPEC, phase: "11a" })];
    const holds: Hold[] = [{ source: "worker", target: { kind: "execute", spec: SPEC, id: "11a" }, liveness: { kind: "running" } }];
    expect(tick({ ...world, ready }, { holds })).toMatchObject({ starts: [], notices: [] });
    expect(tick({ ...world, claims: [heldClaim("remote", { spec: SPEC, phase: "11a" })] }).notices).toEqual([]);
    const ended: Worker = { id: "w", project: "crm", run: "r", host: "claude", kind: "execute", spec: SPEC, target: "11a", title: "alpha execute 11a", madeAt: 0, state: "ended", leftAt: 1, closing: { ownCommits: 0 } };
    expect(tick({ ...world, ready }, { closed: closedWork({ ok: true, value: [ended] }, []) })).toMatchObject({ starts: [`${SPEC} 11a`], notices: [] });
  });

  test("an ask or a phase without a kind that waited for a release names its own next step", () => {
    const line = (extra: Partial<PhaseDoc>) => tick(planned([{ ...build, merges }, { ...check, ...extra }], ["A"]).world).notices[0];
    expect(line({ work: "ask" })).toBe("alpha 11a is ready after its release · it is an ask, which a person answers. Next: put it to the user in Needs you");
    expect(line({ work: undefined })).toContain("crew direct --spec alpha phase set alpha 11a --work <setup|check|ask>");
    expect(line({ work: "setup" })).toStartWith("Release check: alpha 11a can start now. Next: crew launch");
  });

  test("after an external merge the check comes first, and its evidence starts the consumer once", () => {
    const consumer = phaseDoc({ id: "12", pr: "B", needs: ["11a"] });
    const checked = { ...check, tasks: check.tasks.map((item) => ({ ...item, done: true, evidence: "2.98.0 installed, 2026-12-22" })) };
    const held = [prDoc({ group: "A", number: 7, state: "green" })];
    const world = (phases: PhaseDoc[], prs: PrDoc[] = []) => {
      const { plans, world: { plans: _needsGit, ...rest } } = planned(phases, ["A"], prs);
      const ready = readySet(rest.states!.get(SPEC)!, rest.nodes!).ready.filter(({ code }) => code).map(({ id, edges }) => readyRow({ spec: SPEC, phase: id, prGroup: edges.pr }));
      return { ...rest, ready, facts: boardFacts(plans, { specs: new Set([SPEC]), producers: new Map(), excluded: new Set() }) };
    };
    const [green, merged, recorded] = [world([build, check, consumer], held), world([{ ...build, merges }, check, consumer]), world([{ ...build, merges }, checked, consumer])];
    // An empty crew sleeps on these facts, so each step has to change them.
    expect(merged.facts).not.toEqual(green.facts);
    expect(recorded.facts).not.toEqual(merged.facts);
    expect(tick(green).starts).toEqual([]);
    expect(tick(merged).starts).toEqual([]);
    expect(tick(recorded).starts).toEqual([`${SPEC} 12`]);
    const holds: Hold[] = [{ source: "worker", target: { kind: "execute", spec: SPEC, id: "12" }, liveness: { kind: "running" } }];
    expect(tick(recorded, { holds }).starts).toEqual([]);
  });

  test("a merge that can't be matched to the work is a question, never a silent wait", () => {
    const merged = [prDoc({ group: "A", number: 7, state: "merged", mergedSha: "c" })];
    const waiting = tick(planned([build, { ...check, why: { "11": "reads the installed version" } }], ["A"], merged).world);
    expect(waiting.text).toContain("not proven to hold 11.1");
    expect(waiting.text).toContain("reads the installed version");
    // A background pass sees the proof but writes nothing: it asks for the tick that does.
    const owed = tick({ ...planned([build, check], ["A"], merged).world, owedMerges: [{ spec: SPEC, number: 7, phases: ["11"] }] });
    expect(owed.text).toContain("A normal crew tick records it");
  });
});

test("an empty crew wakes when the merge is proven or the check is recorded", () => {
  const facts = (phases: PhaseDoc[]) => boardFacts(planned(phases, ["A"]).plans, { specs: new Set([SPEC]), producers: new Map(), excluded: new Set() });
  expect(facts([build, check]).has("alpha 11 merge")).toBe(false);
  expect(facts([{ ...build, merges }, check]).has("alpha 11 merge")).toBe(true);
  const added = { ...build, merges, tasks: [...build.tasks, task({ id: "11.3" })] };
  expect(facts([added, check]).has("alpha 11 merge")).toBe(false);
});

test("an empty crew wakes for each move of a release another machine made", () => {
  const facts = (release?: ReleaseRequest) => {
    const docs = joinedDocs(SPEC, [build, check], { specBranch: { cutFrom: "base", shipAlone: [] }, ...(release && { release }) });
    return boardFacts(planSourceOf({ kind: "read", live: true, view: viewOf(docs) }), { specs: new Set([SPEC]), producers: new Map(), excluded: new Set() });
  };
  const asked = releaseRequest();
  const steps = [undefined, asked, { ...asked, finish: ["12"] }, { ...asked, sealed: sealedRelease() }, { ...asked, sealed: sealedRelease({ head: "again" }) }, { ...asked, sealed: sealedRelease(), pr: 42 }].map(facts);
  expect(new Set(steps.map((step) => JSON.stringify([...step]))).size).toBe(steps.length);
});

test("a push onto the shared branch alone doesn't wake an empty crew", () => {
  const facts = (...pushes: { from: string; to: string; by: "sitter" }[]) => boardFacts(planned([build, check], ["A"], [], pushes).plans, { specs: new Set([SPEC]), producers: new Map(), excluded: new Set() });
  expect(facts({ from: "base", to: "next", by: "sitter" })).toEqual(facts());
});

describe("the first pass after a shared PR merged", () => {
  test.each(["background", "foreground"])("%s holds the reused lane before placement and asks once", async mode => {
    const f = await resumedCrew();
    try {
      f.show(["B"]);
      if (mode === "background") {
        await f.pass();
        expect(f.heard()?.news).toBe(true);
      }
      const first = await f.tick();
      expect(f.placed).toEqual([]);
      expect(first).toContain("crew continue --spec alpha");
      expect(await f.tick()).not.toContain("crew continue");
      expect(f.sent()).toBe(0);
    } finally { f.cleanup(); }
  });

  test("a late producer keeps its merge wait and the independent lane starts", async () => {
    const f = await resumedCrew();
    try {
      f.show(["A", "B", "C"]);
      f.assign();
      const line = await f.tick();
      expect(line).toContain("crew continue --spec alpha");
      expect(line).not.toMatch(/clear the wait|PR group ready|plan revise/);
      expect(f.placed).toEqual(["1"]);
      expect(f.sent()).toBe(1);
      expect(f.workers().find(w => w.id === "assigned")).toMatchObject({ target: "2", state: "started" });
    } finally { f.cleanup(); }
  });
});

test("a merge while placing a worker cancels the start even in the same checkout", async () => {
  const f = await resumedCrew();
  try {
    f.show(["B"], "open", true);
    const place = f.deps.place!;
    f.deps.place = async (...args) => {
      const result = await place(...args);
      f.show(["B"]);
      return result.ok ? { ...result, value: { ...result.value, branch: "feat/alpha-pr-b" } } : result;
    };
    expect(await f.tick()).toContain("next shared branch");
    expect(f.placed).toEqual(["1"]);
    expect(f.sent()).toBe(0);
  } finally { f.cleanup(); }
});

test("missing history leaves the lane alone and reports uncertainty once", async () => {
  const f = await resumedCrew();
  try {
    f.history.kind = "unknown";
    f.show(["B"]);
    expect(await f.tick()).toContain("cannot verify the previous layout");
    expect(await f.tick()).not.toContain("crew continue");
    expect(f.placed).toEqual([]);
  } finally { f.cleanup(); }
});

test.each(["paused", "closed", "independent", "ship-alone"])("%s keeps its ordinary scheduling path", async kind => {
  const f = await resumedCrew();
  try {
    if (kind === "independent") f.history.kind = kind;
    if (kind === "paused") f.change({ state: "paused" });
    f.show([kind === "paused" ? "B" : "A"], kind === "closed" ? "closed" : "merged");
    expect(await f.tick()).not.toContain("crew continue");
    expect(f.sent()).toBe(kind === "paused" ? 0 : 1);
  } finally { f.cleanup(); }
});

test.each([true, false])("the last closed task alone can keep a crew open (contained %s)", async contained => {
  const f = await resumedCrew();
  try {
    f.git.merged = contained;
    f.show(["C"]);
    const first = await f.tick();
    expect(first.includes("crew continue")).toBe(!contained);
    expect(first).not.toContain("PR group ready");
    expect(f.runs()[0]?.state).toBe(contained ? "finished" : "running");
  } finally { f.cleanup(); }
});

test.each([true, false])("a surviving crew keeps its inspected ship-alone choice (shared work left %s)", async shared => {
  const f = await resumedCrew();
  try {
    const groups = shared ? ["A", "B"] : ["A"];
    f.show(groups, "open", true);
    await f.tick("--no-launch");
    f.show(groups);
    const first = await f.tick();
    expect(first).not.toContain("plan revise");
    expect(f.placed).toEqual(["1"]);
    expect(f.sent()).toBe(1);
  } finally { f.cleanup(); }
});

test("only a new merge of the required producer wakes its consumer", () => {
  const waits = (id: string, mergedSha: string) => {
    const producer = { ...build, merges: [{ ...merges[0]!, mergedSha }] };
    return boardFacts(planned([producer, check], ["A"]).plans, {
      specs: new Set(["beta"]), producers: new Map([[SPEC, new Set([id])]]), excluded: new Set(),
    });
  };
  expect(waits("11a", "c")).toEqual(waits("11a", "d"));
  expect(waits("11", "c")).not.toEqual(waits("11", "d"));
});
