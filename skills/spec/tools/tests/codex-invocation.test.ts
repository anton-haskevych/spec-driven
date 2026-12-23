import { expect, test } from "bun:test";
import { join } from "node:path";
import { realpathSync } from "node:fs";
import { SUB_COMMANDS } from "../context/request";
import { parseObservationInvocation, parseOrdinary } from "../runtime/codex/invocation";
import { observationRequest } from "../commands/observe";

const root = realpathSync(join(import.meta.dir, "../../../.."));
const skill = (name: string) => join(root, "skills", name, "SKILL.md");

const observation = (...args: string[]) => parseObservationInvocation(["--revision", "expected", ...args], root);

test("observation binds a structured read request or a read-only alias and rejects write options", () => {
  expect(observation("--skill", skill("spec-list"), "--").command).toEqual(["list"]);
  expect(observation("--skill", skill("spec-status"), "--", "items", "phase", "3a").command).toEqual(["status", "items", "phase", "3a"]);
  expect(observation("--", "board", "--who", "A Person").command).toEqual(["board", "--who", "A Person"]);
  for (const invalid of [
    ["--legacy-project", "/original"], ["--request", "execute x 1"], ["--confirmed"], ["--revision", "expected"],
    ["--skill", skill("spec-execute")], ["--skill", "/other/skills/spec-list/SKILL.md"], ["status", "items"],
  ]) expect(() => observation(...invalid, "--", "list")).toThrow();
});

test("observation limits named reads and lane filters before probing", () => {
  for (const args of [[], ["status"], ["claim", "take", "items", "2"], ["execute", "items", "2"],
    ["status", "items", "handoff"], ["context", "execute", "items", "2"], ["list", "--push"],
    ["board", "ready", "claim"], ["board", "--for", "me", "--for", "other"], ["board", "--who", ""]]) {
    expect(observationRequest(args).ok, args.join(" ")).toBe(false);
  }
  expect(observationRequest(["list", "ready", "--for", "me", "--local"])).toMatchObject({
    ok: true, value: { kind: "board", args: { lane: "ready", for: "me", local: true } },
  });
  expect(observationRequest(["status", "items", "Phase-3a!"])).toMatchObject({
    ok: true, value: { kind: "status", name: "items", phase: "3a" },
  });
});

test("every packaged alias supplies its mode and a trailing mode is read from the request", () => {
  for (const mode of SUB_COMMANDS)
    expect(parseOrdinary(["--skill", skill("spec-" + mode), "--request", "items 3a"], root)).toMatchObject({ mode, words: ["items", "3a"] });
  expect(parseOrdinary(["--skill", skill("spec"), "--request", "items 3a EXECUTE!"], root)).toMatchObject({ mode: "execute" });
});

test("an old pilot prompt is refused instead of becoming an ordinary claim", () => {
  for (const words of ["execute items 3a", "resume items 3a", "handoff items 3a"]) {
    const args = ["--skill", skill("spec"), "--request", words, "--revision", "sha256:test"];
    expect(parseOrdinary(args, root)).toMatchObject({ revision: "sha256:test" });
    expect(() => parseOrdinary([...args, "--legacy-project", "/original"], root)).toThrow("legacy-project");
  }
});

test("ambiguous options, implicit command tails and skills from another root are refused", () => {
  for (const extra of [
    ["--request", "status items 3a"], ["doctor", "items"], ["--skill", skill("spec-status")],
  ]) expect(() => parseOrdinary(["--skill", skill("spec"), "--request", "execute items 3a", ...extra], root)).toThrow();
  expect(() => parseOrdinary(["--skill", "/another/skills/spec/SKILL.md", "--request", "execute items 3a"], root)).toThrow();
});

test("raw spec executable refuses Codex before invoking legacy commands", () => {
  const child = Bun.spawnSync([process.execPath, `${import.meta.dir}/../spec.ts`, "claim", "take", "checkout", "2"], {
    cwd: import.meta.dir, env: { ...process.env, CODEX_THREAD_ID: "fixture-thread", CLAUDE_CODE_SESSION_ID: "" },
  });
  expect(child.exitCode).toBe(1);
  expect(child.stdout.toString()).toContain("Codex requires the packaged native entry");
  expect(child.stdout.toString()).not.toContain("claim:");
});
