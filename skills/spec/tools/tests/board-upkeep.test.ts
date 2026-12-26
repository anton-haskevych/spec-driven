import { expect, test } from "bun:test";
import { gitAt } from "../core/git";
import { allTreeChanges } from "../plan/tidy-holders";
import { boardUpkeep } from "../plan/board-upkeep";
import { SETTINGS_FILE } from "../playbook/settings";
import { withCommits } from "./committed-tree";
import { asyncStubRunner, publishedBranch, stubRunner } from "./stub-runner";
import { committedDocs } from "../core/spec-docs";
import { bannerLine, EXPORTED } from "../plan/banner";
import { upkeepChoices } from "../plan/upkeep-choices";
import { sessionDocPath } from "../sessions/session-doc";
import { upkeepBatch } from "../plan/upkeep-batch";
import { validateRecordDoc } from "../plan/kinds";
import { writeRecord } from "../record/write";
import { docOf, fakeRecord, seedRecord, viewOf, viewOfTexts } from "./fake-record";
import { specFiles } from "./join-fixtures";
import { cardDoc, joinedDocs, phaseDoc, sessionDoc } from "./record-factories";

const now = new Date("2026-11-13T18:00:00Z");

function project(names: string[]) {
  const files = new Map<string, string>();
  for (const name of names) {
    const dir = "docs/specs/" + name + "/";
    files.set(dir + "CLAUDE.md", "---\nstatus: " + (name === "closed" ? "done" : "active") + "\n---\n# Spec");
    for (const [path, text] of specFiles([{ id: "1", tasks: ["Ship"], edges: "pr: A" }])) files.set(dir + path, text);
  }
  return { files, docs: committedDocs("a".repeat(40), files) };
}

test("only idle open plans move, including when a failed banner left unmarked main during export", () => {
  const { files, docs } = project(["idle", "held", "live", "gap", "exported", "frozen", "closed", "mixed", "prep"]);
  const append = (name: string, line: string) => {
    const path = "docs/specs/" + name + "/progress.md";
    files.set(path, files.get(path) + "\n" + line);
  };
  append("frozen", bannerLine("2026-11-11"));
  append("exported", EXPORTED);
  append("mixed", "- [ ] Unlinked");
  files.delete("docs/specs/prep/progress.md");
  const session = sessionDoc({ spec: "live" });
  const view = viewOf({ [sessionDocPath(session.ref)]: session, "unjoined/gap.json": "gap" });
  const chosen = upkeepChoices(docs, view, new Map([["held", "claimed"]]), now);
  expect(chosen.joins.map(p => p.spec.name)).toEqual(["idle"]);
  expect(chosen.stayed.map(s => s.spec).sort()).toEqual(["exported", "frozen", "gap", "held", "live", "mixed"]);
  expect(chosen.banners).toEqual([]);
});

test("a claim after the record write delays only the banner", () => {
  const { docs } = project(["alpha"]);
  const view = viewOf(joinedDocs("alpha", [phaseDoc()]));
  const choices = upkeepChoices(docs, view, new Map([["alpha", "claimed"]]), now);
  expect(choices.stayed).toEqual([]);
  expect(choices.pending).toEqual([{ spec: "alpha", reason: "claimed" }]);
  expect(choices.banners).toEqual([]);
});

test("unreadable session evidence cannot authorize enrollment", () => {
  const { docs } = project(["idle"]);
  const result = upkeepChoices(docs, viewOf({ "sessions/bad.json": {} }), new Map(), now);
  expect(result.joins).toEqual([]);
  expect(result.stayed[0]?.reason).toContain("session");
});

test.each([1, 128])("unknown or unreadable worktree base (%i) defers the move", async code => {
  const runner = stubRunner([[["git", "--no-optional-locks", "worktree"], { stdout: "worktree /scratch\nHEAD abc\n\n" }]]);
  const scanned = await allTreeChanges(gitAt("/scratch", runner), asyncStubRunner([[["git", "merge-base"], { code }]]), "abc");
  expect(scanned.ok).toBeFalse();
});

test("a full batch carries notes and questions, then resumes with distinct card and source ids", async () => {
  const { docs, files } = project(["alpha", "beta", "gamma"]);
  files.set("docs/specs/alpha/in-flight/phase-1.md", "Check staging\n\n## Needs you\n- Parked 2026-11-13T09:00:00Z: Ship it?\n");
  const record = fakeRecord();
  const current = () => viewOfTexts(record.filesAt(record.tip), { kind: "at", sha: record.tip! });
  const run = () => writeRecord(record, view => {
    const choices = upkeepChoices(docs, view, new Map(), now);
    return upkeepBatch(view, choices, 11);
  }, { validate: validateRecordDoc, maxOps: 11 });
  expect((await run()).kind).toBe("landed");
  expect(current().doc("specs/alpha/questions/q1.json")).toMatchObject({ question: "Ship it?" });
  expect(current().doc("specs/alpha/phases/1.json")).toMatchObject({ handoff: { note: expect.stringContaining("Check staging") } });
  expect(current().doc("specs/beta/prs/A.json")).toMatchObject({ group: "A" });
  expect(current().paths().some(path => path.includes("/gamma/"))).toBeFalse();
  expect((await run()).kind).toBe("landed");
  for (const [i, spec] of ["alpha", "beta", "gamma"].entries()) {
    const id = "c" + (i + 1);
    expect(current().doc("cards/0/" + id + ".json")).toMatchObject({ coveredBy: [spec] });
    expect(current().doc("sources/" + id + "/a.json")).toMatchObject({ ref: "spec:" + spec });
  }
});

test("replay respects a competing allocation and the winner of an export race", async () => {
  const { docs } = project(["alpha", "beta"]);
  const record = fakeRecord();
  record.racerBeforeNextPush = () => {
    record.landFromAnotherMachine([
      { path: "cards/0/c1.json", text: JSON.stringify(cardDoc({ id: "c1" })) },
      { path: "unjoined/alpha.json", text: JSON.stringify("alpha") },
    ]);
  };
  const run = () => writeRecord(record, view => upkeepBatch(view, upkeepChoices(docs, view, new Map(), now)),
    { validate: validateRecordDoc });
  expect((await run()).kind).toBe("landed");
  const tip = record.tip;
  const files = record.filesAt(tip);
  expect(files.has("specs/alpha/spec.json")).toBeFalse();
  expect(JSON.parse(files.get("cards/0/c1.json")!).coveredBy).toEqual([]);
  expect(JSON.parse(files.get("cards/0/c2.json")!).coveredBy).toEqual(["beta"]);
  expect(docOf(record, "cards/0/c3.json")).toMatchObject({ coveredBy: ["alpha"] });
  expect(docOf(record, "sources/c3/a.json")).toMatchObject({ ref: "spec:alpha" });
  expect((await run()).kind).toBe("unchanged");
  expect(record.tip).toBe(tip);
});

function upkeepProject(names: string[], worktreeCode = 0) {
  const { files, docs } = project(names);
  const { runner } = withCommits(stubRunner([
    ...publishedBranch("main", docs.commit),
    [["git", "rev-parse", "--show-prefix"], {}],
    [["git", "rev-parse", "--path-format=absolute", "--git-common-dir"], { stdout: "/scratch/.git" }],
    [["git", "--no-optional-locks", "worktree"], { code: worktreeCode }],
    [["git", "ls-remote", "--heads"], {}],
    [["git", "ls-remote", "--refs", "origin", "refs/spec-claims/*"], {}],
  ]), new Map([[docs.commit, files]]));
  const port = fakeRecord();
  const run = () => boardUpkeep({ git: gitAt("/scratch", runner), branch: "main", port,
    asyncRunner: asyncStubRunner([]), now: () => now, authorized: () => true });
  return { files, port, run };
}

test.each(["pr: { draft: false }", "board: { record: on }"])("upkeep fills gaps once with %s", async settings => {
  const { files, port, run } = upkeepProject(["closed", "file", "finished", "joined", "prep"]);
  files.set(SETTINGS_FILE, "---\n" + settings + "\n---\n");
  files.delete("docs/specs/prep/progress.md");
  files.set("docs/specs/prep/product-brief.md", "> Keep the published request");
  files.set("docs/specs/file/progress.md", "- [ ] No linked phase");
  files.set("docs/specs/joined/CLAUDE.md", "---\nstatus: done\n---\n# Old status");
  for (const name of ["joined", "finished"]) files.set("docs/specs/" + name + "/progress.md", bannerLine("2026-11-11"));
  const plans = {
    ...joinedDocs("joined", [phaseDoc()], { layout: 4, status: "active" }),
    ...joinedDocs("finished", [phaseDoc()], { layout: 4, status: "done" }),
  };
  seedRecord(port, plans);
  const before = new Map(files);
  const report = await run();
  expect(report.problem).toBeUndefined();
  expect(report.moved).toEqual([]);
  expect(report.stayed.map(item => item.spec)).toEqual(["file"]);
  for (const [index, name] of ["file", "joined", "prep"].entries()) {
    const id = "c" + (index + 1);
    expect(docOf(port, "cards/0/" + id + ".json")).toMatchObject({ status: "open", coveredBy: [name] });
    expect(docOf(port, "sources/" + id + "/a.json")).toMatchObject({ card: id, role: "origin", ref: "spec:" + name });
  }
  expect(docOf(port, "sources/c3/a.json")).toMatchObject({ quote: "Keep the published request" });
  expect(docOf(port, "cards/0/c4.json")).toBeUndefined();
  expect(docOf(port, "specs/file/spec.json")).toBeUndefined();
  expect(docOf(port, "specs/prep/spec.json")).toBeUndefined();
  for (const [path, doc] of Object.entries(plans)) expect(docOf(port, path)).toEqual(doc);
  const tip = port.tip;
  await run();
  expect(port.tip).toBe(tip);
  expect(files).toEqual(before);
});

test("a rejected seed leaves the record alone and explains the missing card", async () => {
  const { files, port, run } = upkeepProject(["prep"]);
  files.delete("docs/specs/prep/progress.md");
  files.set("docs/specs/prep/CLAUDE.md", "---\ncreated: bad-date\n---\n# Request");
  const before = port.tip;
  expect((await run()).stayed).toMatchObject([{ spec: "prep", reason: expect.stringContaining("valid card and origin") }]);
  expect(port.tip).toBe(before);
});

test.each([true, false])("a competing card survives replay with published opt-out %s", async off => {
  const { files, port, run } = upkeepProject(["prep", "other"]);
  for (const spec of ["prep", "other"]) files.delete("docs/specs/" + spec + "/progress.md");
  const winner = cardDoc({ id: "c1", status: "doing", coveredBy: ["prep#1"] });
  let won: string | undefined;
  port.racerBeforeNextPush = () => {
    won = seedRecord(port, { "cards/0/c1.json": winner });
    if (off) files.set(SETTINGS_FILE, "---\nboard: { record: off }\n---\n");
  };
  await run();
  expect(won).toBeDefined();
  expect(docOf(port, "cards/0/c1.json")).toEqual(winner);
  if (off) expect(port.tip).toBe(won);
  else expect(docOf(port, "cards/0/c2.json")).toMatchObject({ coveredBy: ["other"] });
  expect(docOf(port, "cards/0/c3.json")).toBeUndefined();
  const tip = port.tip;
  await run();
  expect(port.tip).toBe(tip);
});

test("uncertain holders prevent moves while published specs still gain coverage", async () => {
  const { port, run } = upkeepProject(["old"], 1);
  seedRecord(port, joinedDocs("record-only", [phaseDoc()], { layout: 4, status: "active" }));
  const report = await run();
  expect(report.moved).toEqual([]);
  expect(report.stayed).toMatchObject([{ spec: "old", reason: expect.stringContaining("worktree") }]);
  expect(docOf(port, "specs/old/spec.json")).toBeUndefined();
  expect(docOf(port, "cards/0/c1.json")).toMatchObject({ coveredBy: ["old"] });
  expect(docOf(port, "cards/0/c2.json")).toMatchObject({ coveredBy: ["record-only"] });
});

test("a lost record response leaves banners for a later confirmed pass", async () => {
  const { port, run } = upkeepProject(["old"]);
  port.nextPush = "lost";
  const report = await run();
  expect(report.problem).toContain("remote end hung up");
  expect(report.moved).toEqual([]);
  expect(report.finished).toEqual([]);
  expect(docOf(port, "cards/0/c1.json")).toMatchObject({ coveredBy: ["old"] });
});

test("a spare operation cannot split a card from its source", () => {
  const { files, docs } = project(["alpha", "prep"]);
  files.delete("docs/specs/prep/progress.md");
  const view = viewOf({});
  const choices = upkeepChoices(docs, view, new Map(), now);
  const batch = upkeepBatch(view, choices, 6);
  expect(batch.joined).toEqual(["alpha"]);
  expect(batch.ops.map(op => op.path).filter(path => /^(cards|sources)\//.test(path))).toEqual(["cards/0/c1.json", "sources/c1/a.json"]);
  expect(batch.stayed).toEqual([{ spec: "prep", reason: "next batch" }]);
});

test("a plan too large ever to join still gets a whole card and source", () => {
  const { docs } = project(["large"]);
  const view = viewOf({});
  const batch = upkeepBatch(view, upkeepChoices(docs, view, new Map(), now), 2);
  expect(batch.joined).toEqual([]);
  expect(batch.stayed).toMatchObject([{ spec: "large", reason: expect.stringContaining("limit") }]);
  expect(batch.ops.map(op => op.path)).toEqual(["cards/0/c1.json", "sources/c1/a.json"]);
});

test.each(["board: { record: off }", "docs: branch", "board: { record: invalid }"])("published %s preserves the open file and record", async settings => {
  const { files, port, run } = upkeepProject([]);
  files.set(SETTINGS_FILE, "---\n" + settings + "\n---\n");
  files.set("docs/specs/_backlog/open.md", "---\ntitle: Print\n---\nTwo copies\n");
  const before = new Map(files);
  const tip = seedRecord(port, { "cards/0/c1.json": cardDoc({ id: "c1" }) });
  expect((await run()).problem).toContain("unavailable");
  expect(port.tip).toBe(tip);
  expect(files).toEqual(before);
});
