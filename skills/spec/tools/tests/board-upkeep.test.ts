import { expect, test } from "bun:test";
import { gitAt } from "../core/git";
import { allTreeChanges } from "../plan/tidy-holders";
import { asyncStubRunner, stubRunner } from "./stub-runner";
import { committedDocs } from "../core/spec-docs";
import { bannerLine, EXPORTED } from "../plan/banner";
import { upkeepChoices } from "../plan/upkeep-choices";
import { sessionDocPath } from "../sessions/session-doc";
import { upkeepBatch } from "../plan/upkeep-batch";
import { validateRecordDoc } from "../plan/kinds";
import { writeRecord } from "../record/write";
import { fakeRecord, viewOf, viewOfTexts } from "./fake-record";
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
    return upkeepBatch(view, choices.joins, 11);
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
  const run = () => writeRecord(record, view => upkeepBatch(view, upkeepChoices(docs, view, new Map(), now).joins),
    { validate: validateRecordDoc });
  expect((await run()).kind).toBe("landed");
  const tip = record.tip;
  const files = record.filesAt(tip);
  expect(files.has("specs/alpha/spec.json")).toBeFalse();
  expect(JSON.parse(files.get("cards/0/c1.json")!).coveredBy).toEqual([]);
  expect(JSON.parse(files.get("cards/0/c2.json")!).coveredBy).toEqual(["beta"]);
  expect((await run()).kind).toBe("unchanged");
  expect(record.tip).toBe(tip);
});
