import { describe, expect, test } from "bun:test";
import type { NeededWork } from "../graph/needed-work";
import { newsFor, type Authors, type Heard, type Listener, type SpecHeard } from "../sessions/news-rules";
import type { PhaseHeard } from "../sessions/heard-phases";

const phase = (rest: Partial<PhaseHeard> = {}): PhaseHeard => ({ needs: [], tasks: {}, answers: {}, progress: "open", ...rest });
const spec = (phases: Record<string, PhaseHeard>, rest: Omit<Partial<SpecHeard>, "phases"> = {}): SpecHeard => ({ status: "active", ...rest, phases });

interface Case {
  listener?: Listener;
  was: Heard["specs"];
  is: Heard["specs"];
  waitsFor?: NeededWork[];
  held?: { before?: string; now?: string; machine?: string };
  words?: Record<string, { text: string; by?: string }>;
  // By phase.
  quotes?: Record<string, string>;
  // By phase, or by spec for what belongs to no phase.
  authors?: Record<string, Partial<Authors>>;
}

const newsOf = ({ listener = { spec: "tags", phase: "7" }, was, is, waitsFor = [], held = {}, words = {}, quotes = {}, authors = {} }: Case) => newsFor({
  self: "me", host: "local", listener,
  heard: { specs: was, ...(held.before && { holder: held.before }) },
  now: { heard: { specs: is }, waitsFor, words: (_spec, id) => words[id], quote: (_spec, id) => quotes[id], ...(held.now && { holder: { session: held.now, machine: held.machine ?? "local", person: "Anton", at: "at 09:10" } }) },
  who: (at, id) => { const known = authors[id ?? at]; return known && { others: [], self: false, ...known }; },
});

const needs = (rest: Partial<NeededWork> = {}): NeededWork[] => [{ spec: "people-search", phases: "2", until: "merged", by: "7", ...rest }];
const search = (progress: PhaseHeard["progress"], rest: Partial<PhaseHeard> = {}) => spec({ "2": phase({ progress, ...rest }) });

describe("work it waits for", () => {
  const tags = spec({ "7": phase() });

  test("is told when it landed, with the phase that waited", () => {
    expect(newsOf({ was: { tags, "people-search": search("finished") }, is: { tags, "people-search": search("on main") }, waitsFor: needs() }))
      .toEqual(["Phase 2 of people-search is on main. Your phase 7 waited for it."]);
  });

  test("is told when it moved and that isn't enough yet, or went back", () => {
    expect(newsOf({ was: { tags, "people-search": search("open") }, is: { tags, "people-search": search("finished") }, waitsFor: needs() }))
      .toEqual(["Phase 2 of people-search is finished. Your phase 7 waits until it is on main."]);
    expect(newsOf({ was: { tags, "people-search": search("finished") }, is: { tags, "people-search": search("open") }, waitsFor: needs({ until: "completed" }) }))
      .toEqual(["Phase 2 of people-search is open again. Your phase 7 waits until it is finished."]);
  });

  test("another phase's need and a phase nobody needs are none of its business", () => {
    const [was, is] = [spec({ "2": phase(), "3": phase() }), spec({ "2": phase({ progress: "on main" }), "3": phase({ progress: "on main" }) })];
    expect(newsOf({ was: { tags, "people-search": was }, is: { tags, "people-search": is }, waitsFor: needs({ by: "8" }) })).toEqual([]);
    expect(newsOf({ was: { tags, "people-search": was }, is: { tags, "people-search": is }, waitsFor: needs({ phases: "3" }) })).toHaveLength(1);
  });

  test("that is new to it and there already is told too", () => {
    expect(newsOf({ was: { tags }, is: { tags, "people-search": search("on main") }, waitsFor: needs() })).toEqual(["Phase 2 of people-search is on main. Your phase 7 waited for it."]);
  });

  test("in several phases makes one line", () => {
    const at = (progress: PhaseHeard["progress"]) => spec({ "2": phase({ progress }), "3": phase({ progress }) });
    expect(newsOf({ was: { tags, "people-search": at("open") }, is: { tags, "people-search": at("deployed") }, waitsFor: needs({ phases: "2-3" }) }))
      .toEqual(["Phases 2 and 3 of people-search are deployed. Your phase 7 waited for them."]);
  });

  test.each(["done", "abandoned"])("a %s producer does not announce deployment through closure", status => {
    const is = spec({ "2": phase({ progress: "on main" }) }, { status });
    const lines = newsOf({ was: { tags, "people-search": search("open") }, is: { tags, "people-search": is },
      waitsFor: [{ spec: "people-search", until: "deployed" }] });
    expect(lines).toEqual([`people-search is marked "${status}". The spec tags waits until it is deployed.`]);
  });

  test("a whole spec arrives with its last phase, or when its status ends it", () => {
    const whole: NeededWork[] = [{ spec: "people-search", until: "completed" }];
    const at = (two: PhaseHeard["progress"], status = "active") => spec({ "1": phase({ progress: "deployed" }), "2": phase({ progress: two }) }, { status });
    expect(newsOf({ was: { tags, "people-search": at("open") }, is: { tags, "people-search": at("finished") }, waitsFor: whole })).toEqual(["people-search is finished. The spec tags waited for it."]);
    expect(newsOf({ was: { tags, "people-search": at("open") }, is: { tags, "people-search": at("open", "abandoned") }, waitsFor: whole })).toEqual(['people-search is marked "abandoned". The spec tags waited for it.']);
  });

  test("with another plan names who changed what", () => {
    expect(newsOf({ was: { tags, "people-search": search("open", { tasks: { "2.1": "a" } }) }, is: { tags, "people-search": search("open", { tasks: { "2.1": "a", "2.2": "b", "2.3": "c" } }) },
      waitsFor: needs(), authors: { "2": { others: ["Taras"] } } })).toEqual(["Taras changed phase 2 of people-search: 2.2, 2.3 added to phase 2. Your phase 7 waits for it."]);
  });
});

const REREAD = "Reread it and decide whether it changes your work.";

describe("its own spec", () => {
  const was = spec({ "3": phase({ tasks: { "3.1": "x" } }), "7": phase({ tasks: { "7.1": "old" } }) });
  const reworded = spec({ "3": phase({ tasks: { "3.1": "x" } }), "7": phase({ tasks: { "7.1": "new" } }) });
  const words = { "7.1": { text: "Import a CSV\n  with quotes" } };

  test("names who changed what in its phase, with the new words", () => {
    expect(newsOf({ was: { tags: was }, is: { tags: reworded }, words, authors: { "7": { others: ["Taras"] } } })).toEqual([`Taras changed phase 7 of tags: 7.1 reworded, "Import a CSV with quotes". ${REREAD}`]);
  });

  const details = { title: "Import", outcome: "d1", needs: ["3"], why: { "3": "its reader" } };
  const at = (more: Partial<NonNullable<PhaseHeard["details"]>> = {}) => ({ tags: spec({ "7": phase({ needs: ["3"], details: { ...details, ...more } }) }) });

  test.each([
    [{ title: "Collect" }, 'phase 7 is called "Collect" now'],
    [{ outcome: "d2" }, 'phase 7 has another outcome, "Money arrives."'],
    [{ gate: "design" as const }, 'phase 7 has the gate "design" now'],
    [{ needs: [], needsMerged: ["3"] }, "phase 7 now needs-merged 3 · why 3 its reader"],
    [{ sameFilesAs: ["4"] }, "phase 7 now needs 3 · same-files-as 4 · why 3 its reader"],
    [{ why: { "3": "its writer" } }, "phase 7 now needs 3 · why 3 its writer"],
  ])("hears %p of its phase", (more, said) => {
    expect(newsOf({ was: at(), is: at(more), quotes: { "7": "Money arrives." } })).toEqual([`Phase 7 of tags changed: ${said}. ${REREAD}`]);
  });

  test("a phase that an older version noted without its details is no news, and what it did note still is", () => {
    const older = { tags: spec({ "7": phase({ needs: ["3"] }) }) };
    expect(newsOf({ was: older, is: at({ gate: "design" }) })).toEqual([]);
    expect(newsOf({ was: at(), is: older })).toEqual([]);
    expect(newsOf({ was: { tags: spec({ "7": phase() }) }, is: at() })).toEqual([`Phase 7 of tags changed: phase 7 now needs 3. ${REREAD}`]);
  });

  test("whoever works on a phase that was retired hears why, once", () => {
    expect(newsOf({ was: { tags: was }, is: { tags: spec({ "3": was.phases["3"]! }) }, quotes: { "7": "Combined, replaced by 3" } }))
      .toEqual([`Phase 7 of tags changed: phase 7 removed, "Combined, replaced by 3". ${REREAD}`]);
  });

  test("its own change is no news, and one that nobody can name still is", () => {
    expect(newsOf({ was: { tags: was }, is: { tags: reworded }, words, authors: { "7": { self: true } } })).toEqual([]);
    expect(newsOf({ was: { tags: was }, is: { tags: reworded }, words })).toEqual([`Phase 7 of tags changed: 7.1 reworded, "Import a CSV with quotes". ${REREAD}`]);
    expect(newsOf({ was: { tags: was }, is: { tags: reworded }, words, authors: { "7": { self: true, others: ["Taras"] } } })[0]).toStartWith("Taras and this session changed");
  });

  test("a worker hears of other phases only that they changed, and nothing of how far they are", () => {
    const is = spec({ "3": phase({ tasks: { "3.1": "y" }, progress: "deployed" }), "7": was.phases["7"]! });
    expect(newsOf({ was: { tags: was }, is: { tags: is } })).toEqual(["Other phases of tags changed too: 3."]);
  });

  test("a session without a phase hears all of it, equal steps in one line", () => {
    const is = spec({ "3": phase({ tasks: { "3.1": "x" }, progress: "on main" }), "7": phase({ tasks: { "7.1": "old" }, progress: "on main" }) });
    expect(newsOf({ listener: { spec: "tags" }, was: { tags: was }, is: { tags: is } })).toEqual(["Phases 3 and 7 of tags are on main."]);
    expect(newsOf({ listener: { spec: "tags" }, was: { tags: was }, is: { tags: is }, waitsFor: [{ spec: "tags", phases: "3", until: "completed", by: "7" }] }))
      .toEqual(["Phase 3 of tags is on main. Phase 7 of tags waited for it.", "Phase 7 of tags is on main."]);
  });

  test("a pause and an answer reach it", () => {
    const is = spec({ ...was.phases, "7": phase({ tasks: { "7.1": "old" }, answers: { q3: "d" } }) }, { status: "paused" });
    expect(newsOf({ was: { tags: was }, is: { tags: is }, words: { q3: { text: "Keep both", by: "Anton" } }, authors: { tags: { others: ["Anton"] } } }))
      .toEqual(['tags has the status "paused" now (Anton).', 'Anton answered q3 on phase 7 of tags: "Keep both"']);
  });

  test("a spec that was not on the board before says nothing about its plan", () => {
    expect(newsOf({ was: {}, is: { tags: was } })).toEqual([]);
  });
});

test("a session hears who holds its phase now, unless that is itself", () => {
  const tags = { tags: spec({ "7": phase() }) };
  expect(newsOf({ was: tags, is: tags, held: { before: "me", now: "other" } })).toEqual(["Anton took phase 7 of tags at 09:10. The phase is theirs now. What is in your folder stays there."]);
  expect(newsOf({ was: tags, is: tags, held: { before: "me" } })).toEqual(["Nobody holds phase 7 of tags any more. What is in your folder stays there. Take it again before you go on with it."]);
  expect(newsOf({ was: tags, is: { tags: spec({ "7": phase({ progress: "finished" }) }) }, held: { before: "me" }, authors: { "7": { others: ["Anton"] } } }), "it came and went while the laptop slept")
    .toEqual(["Nobody holds phase 7 of tags any more. Anton worked on it meanwhile, and it is finished. What is in your folder stays there. Take it again before you go on with it."]);
  expect(newsOf({ was: tags, is: tags, held: { before: "other", now: "me" } })).toEqual([]);
  expect(newsOf({ was: tags, is: tags, held: { before: "me", now: "me", machine: "remote" } }), "an old baseline has no machine").toHaveLength(1);
  expect(newsOf({ was: {}, is: {}, held: { before: "me", now: "other" } }), "a plan in files").toHaveLength(1);
});
