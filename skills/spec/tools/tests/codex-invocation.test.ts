import { expect, test } from "bun:test";
import { readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { contextPack } from "../commands/context";
import { contextDeps } from "./context-fixture";
import { withInstructions } from "../runtime/codex/entry";
import { withWorkflow } from "../context/overview";
import { parseContextRequest, SUB_COMMANDS } from "../context/request";
import { parseInvocation } from "../runtime/codex/invocation";

const root = realpathSync(join(import.meta.dir, "../../../.."));
const skill = (name: string) => join(root, "skills", name, "SKILL.md");
const REVISION = "sha256:" + "a".repeat(64);
const parse = (...argv: string[]) => parseInvocation(argv, root);

test("every packaged alias supplies its mode, and a trailing mode is read from the request", () => {
  for (const mode of SUB_COMMANDS) {
    expect(parse("spec-" + mode, "items").mode).toBe(mode);
    expect(parse("--skill", skill("spec-" + mode), "--request", "items 3a", "--", "settings")).toMatchObject({ mode, command: ["settings"], isBare: false });
  }
  expect(parse("spec", "items 3a EXECUTE!")).toMatchObject({ mode: "execute", isBare: true });
  expect(parse("spec", "items").mode).toBe("route");
});

test("a request for the overseer runs its command, by either skill and by its short form", () => {
  for (const argv of [["spec", "oversee-crew xyz"], ["spec-oversee-crew", "xyz"], ["spec", "oversee xyz"]]) expect(parse(...argv).command).toEqual(["crew", "overseer", "--spec", "xyz"]);
  expect(parse("spec", "oversee").command).toEqual(["crew", "overseer"]);
  expect(() => parse("spec", "oversee xyz abc")).toThrow("oversee-crew [<spec>]");
});

test("the command keeps each argument, and a short tick names its crew", () => {
  const note = "spaces; $(literal) --";
  expect(parse("phase", "note", "xyz", "1", note).command.at(-1)).toBe(note);
  expect(parse("spec", "execute xyz 1", REVISION, "--", "launch", "review", "xyz", "--", "x").command).toEqual(["launch", "review", "xyz", "--", "x"]);
  expect(parse("spec", "oversee xyz", REVISION, "--", "crew", "tick", "xyz", "--no-launch")).toMatchObject({ revision: REVISION, command: ["crew", "tick", "--spec", "xyz", "--no-launch"] });
});

test("a name that is a skill and a command is told apart by what follows", () => {
  expect(parse("spec-status", "xyz", "paused").command).toEqual(["spec-status", "xyz", "paused"]);
  for (const request of [["xyz"], ["xyz", REVISION]]) expect(parse("spec-status", ...request)).toMatchObject({ mode: "status", isBare: true });
});

test("only a babysitter's request can say hold", () => {
  const hold = (request: string) => parse("spec", request, "--", "pr", "merge", "7").hold;
  expect([hold("babysit xyz default hold"), hold("babysit xyz default"), hold("execute xyz hold"), hold("babysit hold default")]).toEqual([true, false, false, false]);
  expect([hold("babysit xyz B HOLD"), hold("babysit xyz hold"), hold("xyz hold B babysit"), hold("babysit hold B Hold")]).toEqual([true, true, true, true]);
  expect(parse("--skill", skill("spec"), "--request", "babysit xyz A hold", "--revision", REVISION, "--", "pr", "merge", "7").hold).toBeTrue();
});

// Workers of 2.102.0 are told to type this.
test("the long form of an older brief still reads", () => {
  expect(parse("--revision", REVISION, "--skill", skill("spec"), "--request", "execute alpha 1")).toEqual({
    mode: "execute", hold: false, revision: REVISION, isBare: true, command: ["context", "execute alpha 1"] });
});

test("what is unclear, or belongs to another package, is refused", () => {
  const long = ["--skill", skill("spec"), "--request", "execute items 3a"];
  for (const argv of [
    [], ["--"], ["spec"], ["spec-status"], ["spec", "oversee xyz", "--"], ["spec", "execute xyz 1", "", "--", "push"], ["spec", "oversee xyz", REVISION, "crew", "tick"],
    [...long, "--request", "status items"], [...long, "doctor", "items"], [...long, "--legacy-project", "/original"], ["--skill", "/another/skills/spec/SKILL.md", "--request", "execute items 3a"],
  ]) expect(() => parse(...argv), argv.join(" ")).toThrow();
});

test("the Claude entry sends a Codex session to its own", () => {
  const child = Bun.spawnSync([process.execPath, `${import.meta.dir}/../spec.ts`, "claim", "take", "checkout", "2"], {
    cwd: import.meta.dir, env: { ...process.env, CODEX_THREAD_ID: "fixture-thread", CLAUDE_CODE_SESSION_ID: "" },
  });
  expect(child.exitCode).toBe(1);
  expect(child.stdout.toString()).toContain("codex.ts\" <command>");
  expect(child.stdout.toString()).not.toContain("claim:");
});

test.each(["card", "idea"])("both hosts load the card guide and its opening for %s", async mode => {
  const dir = join(root, "skills/spec");
  const file = join(dir, "card.md");
  for (const request of [mode + " print receipts", "print receipts " + mode]) {
    const parsed = parseContextRequest([request]);
    expect(parsed.mode).toBe(mode);
    let selected = "";
    await contextPack(root, parsed, contextDeps({ onWorkflow(value) { selected = value; } }));
    expect(withWorkflow("", dir, selected)).toStartWith("Workflow: " + mode + ". Follow " + file + ".\n\n");
  }
  const opening = readFileSync(file, "utf8").split("## Overview\n\n")[1]!.split("\n\n## ")[0]!;
  const expected = "Workflow: " + mode + ". Follow " + file + ".\n\n" + opening;
  expect(withWorkflow("", dir, mode)).toBe(expected);
  for (const entry of [parse("spec", mode + " print"), parse("spec-" + mode, "print"), parse("--skill", skill("spec-" + mode), "--request", "print")]) {
    expect(entry.mode).toBe(mode);
    const answer = withInstructions("", { mode: entry.mode!, project: root, root });
    expect(answer).toStartWith(expected + "\n\n## Taxonomy");
  }
});

test("direct card operations remain tool commands", () => {
  expect(parse("card", "list", "--unranked")).toMatchObject({ command: ["card", "list", "--unranked"], isBare: false });
});
