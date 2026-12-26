import { expect, test } from "bun:test";
import { gitAt } from "../core/git";
import { allTreeChanges } from "../plan/tidy-holders";
import { asyncStubRunner, stubRunner } from "./stub-runner";
import { committedDocs } from "../core/spec-docs";
import { bannerLine, EXPORTED } from "../plan/banner";
import { upkeepChoices } from "../plan/upkeep-choices";
import { sessionDocPath } from "../sessions/session-doc";
import { viewOf } from "./fake-record";
import { specFiles } from "./join-fixtures";
import { sessionDoc } from "./record-factories";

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
