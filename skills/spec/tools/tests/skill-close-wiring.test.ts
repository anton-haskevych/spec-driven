import { linkedProcedure } from "./instructions";
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const read = (file: string) => readFileSync(join(import.meta.dir, "../..", file), "utf8");
const section = (text: string, heading: string) => text.split(heading)[1]?.split("\n## ")[0] ?? "";
const CLOSE_CHECK = "spec.ts close-check <spec-name>";
const SEND = "*Send to origin*";
const handoff = read("handoff.md");

function expectInOrder(text: string, ...steps: string[]) {
  let previous = -1;
  for (const step of steps) {
    const position = text.indexOf(step);
    expect(position, step).toBeGreaterThan(previous);
    previous = position;
  }
}

const FINISH = "spec.ts finish <spec-name>";

// The order of its steps is code (close/step-rules.ts).
test("handoff and the babysitter end with finish, and a session that goes on only looks", () => {
  expectInOrder(handoff, "## 3. Commit", "spec.ts merge-back <spec-name>`", FINISH, "## 4. Signal completion");
  expect(section(handoff, "## 3. Commit"), "update.md runs it in the middle of a session").not.toContain(FINISH);
  expect(read("babysit.md")).toContain(FINISH);
  for (const file of ["review.md", "update.md"]) {
    expect(read(file), file).toContain(CLOSE_CHECK);
    expect(read(file), file).not.toContain(FINISH);
  }
});

// The main checkout may contain another spec or unrelated staged work.
test("prep sends only its folder at both stops and defers the second verdict when create follows", () => {
  const prep = read("prep.md");
  const brief = section(prep, "### 2.3");
  const lock = section(prep, "## Stage 6");
  expectInOrder(brief, 'git commit -m "[prep] <name>: product brief" -- docs/specs/<name>/`', SEND, CLOSE_CHECK, "stop and wait");
  expect(brief).toContain("never a bare `git commit`");
  expectInOrder(lock, 'git commit -m "[prep] <name>: recon locked" -- docs/specs/<name>/`', SEND, CLOSE_CHECK, "only when the session stops");
});

test("create sends only its spec before the verdict and next sessions", () => {
  const after = section(read("create.md"), "## After writing");
  expectInOrder(after, 'git commit -m "[create] <name>" -- docs/specs/<name>/`', SEND, CLOSE_CHECK, "*Next sessions*");
  expect(after).toContain("never a bare `git commit`");
});

test("a board-off card commits just its file and includes it in the verdict", () => {
  const card = read("card.md");
  expectInOrder(card, 'git commit -m "[card] <slug>" -- <file>`', SEND, CLOSE_CHECK + " --also <file>");
  expect(card).toContain("never a bare `git commit`");
});

test("handoff reconciles changed facts after the note and before committing", () => {
  expectInOrder(handoff, "#### Clean boundary", "#### Reconcile the docs", "### Explicit prohibitions", "[handoff] <spec-name>");
  const reconcile = handoff.split("#### Reconcile the docs")[1]?.split("\n### ")[0] ?? "";
  for (const target of ["`design.md`", "`technical.md`", "spec.ts phase task", "spec.ts phase set", "`superseded-by:`", "*Write discipline*", "--also"]) {
    expect(reconcile).toContain(target);
  }
});

test("resume skips superseded ledger rows while superseded-by: none stays live", () => {
  const ledger = linkedProcedure(read("SKILL.md"), /Before writing a lesson/);
  expect(ledger).toContain("[superseded → <new>]");
  expect(ledger).toContain("`superseded-by: none`");
  expect(read("resume.md")).toContain("Skip superseded rows");
});
