import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const SKILL_DIR = join(import.meta.dir, "..", "..");
const read = (file: string) => readFileSync(join(SKILL_DIR, file), "utf8");
const section = (text: string, heading: string) => text.split(heading)[1]?.split("\n## ")[0] ?? "";
const CLOSE_CHECK = "spec.ts close-check <spec-name>";

describe("close sentence wiring", () => {
  test("SKILL.md *Reports* ends every work report with close-check's sentence, before the rows or the PR question", () => {
    const reports = section(read("SKILL.md"), "## Reports");
    expect(reports).toContain("spec.ts close-check <name>");
    expect(reports).toContain("before *Next sessions* or execute.md §10's question");
    expect(reports).toContain("print its last line as is");
    expect(reports).toContain("Crew workers keep their `Crew:` line and print no sentence");
  });

  test("SKILL.md *Send to origin* ends with close-check", () => {
    expect(section(read("SKILL.md"), "## Send to origin")).toContain("spec.ts close-check <name>");
  });

  test("handoff runs close-check after the send and ends the session document only after it", () => {
    const handoff = read("handoff.md");
    const send = handoff.indexOf("Send as SKILL.md → *Send to origin* says");
    const check = handoff.indexOf(CLOSE_CHECK);
    const end = handoff.indexOf("spec.ts session end");
    expect(send).toBeGreaterThan(-1);
    expect(check).toBeGreaterThan(send);
    expect(end).toBeGreaterThan(check);
  });

  test("handoff's completion block prints the sentence, and a crew worker prints none", () => {
    const signal = section(read("handoff.md"), "## 4. Signal completion");
    expect(signal).toContain("<the close sentence from Commit>");
    expect(signal).toContain("no close sentence");
  });

  test.each(["review.md", "update.md", "babysit.md"])("%s ends its report with close-check's sentence", (mode) => {
    expect(read(mode)).toContain(CLOSE_CHECK);
  });
});

// Never a bare `git commit`: the main checkout often holds another spec's docs or what the user staged.
const expectCommitsSpecOnly = (text: string) => {
  expect(text).toContain("-- docs/specs/<name>/`");
  expect(text).toContain("never a bare `git commit`");
};

describe("prep, create and idea send their docs", () => {
  const prep = read("prep.md");

  test("prep commits only its folder and sends it at the brief stop, then prints the sentence there", () => {
    const stop = section(prep, "### 2.3 Stop").split("\n## ")[0] ?? "";
    expectCommitsSpecOnly(stop);
    expect(stop).toContain("[prep] <name>: product brief");
    expect(stop).toContain("*Send to origin*");
    expect(stop).toContain(CLOSE_CHECK);
    expect(stop.indexOf("*Send to origin*")).toBeLessThan(stop.indexOf("**Then stop and wait.**"));
  });

  test("prep sends again at the lock, and prints the sentence only when the session stops there", () => {
    const lock = section(prep, "## Stage 6 — Lock and hand off");
    expect(lock).toContain("-- docs/specs/<name>/`");
    expect(lock).toContain("[prep] <name>: recon locked");
    expect(lock).toContain("*Send to origin*");
    expect(lock).toContain(CLOSE_CHECK);
    expect(lock).toContain("create's *After writing* prints it instead");
  });

  test("create commits and sends the spec, then prints the sentence before *Next sessions*", () => {
    const after = section(read("create.md"), "## After writing");
    expectCommitsSpecOnly(after);
    expect(after).toContain("[create] <name>");
    expect(after).toContain("*Send to origin*");
    const check = after.indexOf(CLOSE_CHECK);
    expect(check).toBeGreaterThan(after.indexOf("*Send to origin*"));
    expect(check).toBeLessThan(after.indexOf("end with SKILL.md → *Next sessions*"));
  });

  test("a board-off idea file is committed alone and sent, and close-check covers it with --also", () => {
    const capture = read("idea.md");
    expect(capture).not.toContain("Don't commit unless the session is committing anyway");
    expect(capture).toContain("-- <file>`, never a bare `git commit`");
    expect(capture).toContain("*Send to origin*");
    expect(capture).toContain("--also <file>");
  });
});

// "reconciled" in the close sentence is only true if handoff fixes what the session changed before it commits.
describe("handoff reconciles the docs before the commit", () => {
  const handoff = read("handoff.md");
  const reflect = section(handoff, "## 2. Reflect and redirect");
  const reconcile = reflect.split("#### Reconcile the docs")[1]?.split("\n### ")[0] ?? "";

  test("the step sits inside Reflect, after the note and before the prohibitions and Commit", () => {
    const at = handoff.indexOf("#### Reconcile the docs");
    expect(at).toBeGreaterThan(handoff.indexOf("#### Clean boundary?"));
    expect(at).toBeLessThan(handoff.indexOf("### Explicit prohibitions"));
    expect(at).toBeLessThan(handoff.indexOf("## 3. Commit"));
  });

  test("it routes each changed fact to its file, plan changes through the commands", () => {
    for (const target of ["`design.md`", "`technical.md`", "spec.ts phase task", "spec.ts phase set", "`superseded-by:`", "*Write discipline*"]) {
      expect(reconcile).toContain(target);
    }
  });

  test("an entry in another spec goes to close-check with --also", () => {
    expect(reconcile).toContain("--also");
  });

  test("SKILL.md owns the row marker, and resume treats superseded-by: none as live", () => {
    expect(read("SKILL.md")).toContain("[superseded → <new>]");
    expect(read("resume.md")).not.toContain("Skip entries with a `superseded-by:` field\n");
  });
});
