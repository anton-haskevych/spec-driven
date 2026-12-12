import { expect, test } from "bun:test";
import { join } from "node:path";
import { realpathSync } from "node:fs";
import { SUB_COMMANDS } from "../context/request";
import { parseInvocation, parseObservationInvocation } from "../runtime/codex/invocation";
import { observationRequest } from "../commands/observe";

const root = realpathSync(join(import.meta.dir, "../../../.."));
const base = ["--revision", "sha256:test", "--legacy-project", "/original"];
const skill = (name: string) => join(root, "skills", name, "SKILL.md");
const parse = (...args: string[]) => parseInvocation([...base, ...args], root, (name) => name === "2fa");

const observation = (...args: string[]) => parseObservationInvocation(["--revision", "expected", ...args], root);

test("observation binds a structured read request or a read-only alias without a pilot grant", () => {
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

test("all packaged aliases supply only their mode and use the canonical chunk grammar", () => {
  for (const mode of SUB_COMMANDS) {
    expect(parse("--skill", skill("spec-" + mode), "--request", "2fa Phase 3a!")).toMatchObject({
      request: { mode, name: "2fa", hint: "Phase 3a" },
    });
  }
});

test("main skill and direct requests keep trailing modes and literal command arguments", () => {
  const command = ["phase", "park", "items", "3a", "literal $HOME --request ?"];
  const args = ["--request", "items phase-3a EXECUTE!", "--", ...command];
  for (const prefix of [[], ["--skill", skill("spec")]]) {
    expect(parse(...prefix, ...args)).toMatchObject({ request: { mode: "execute", name: "items", hint: "phase-3a" }, command });
  }
});

test("a free-form idea binds its slug separately and only create accepts a prep thread", () => {
  const words = "Keep   both discounts! $HOME";
  for (const args of [["--request", "idea " + words], ["--skill", skill("spec-idea"), "--request", words]]) {
    expect(parse(...args, "--idea-slug", "cart")).toMatchObject({ request: { mode: "idea", name: "cart" } });
  }
  expect(parse("--request", "create cart", "--from-prep", "own")).toMatchObject({ fromPrep: "own" });
  for (const option of ["--from-prep", "--idea-slug"]) {
    expect(() => parse("--request", "execute cart 2", option, "cart")).toThrow();
    expect(() => observation(option, "cart", "--", "list")).toThrow();
  }
});

test("ambiguous options, implicit command tails, and aliases from another root stop before binding", () => {
  for (const extra of [
    ["--request", "status items 3a"], ["--revision", "other"], ["doctor", "items"],
    ["--skill", "/another/skills/spec-execute/SKILL.md"], ["--skill", skill("spec-nope")],
    ["--skill", skill("spec"), "--skill", skill("spec-status")],
  ]) expect(() => parse("--request", "execute items 3a", ...extra)).toThrow();
});

test("a handoff can explicitly request one local pickup at a pinned commit, never a generic launch", () => {
  const head = "a".repeat(40);
  const args = ["--request", "handoff checkout 2", "--continue-at", head];
  expect(parse(...args)).toMatchObject({ continueAt: head, request: { mode: "handoff", name: "checkout", hint: "2" } });
  for (const malformed of [
    [...args, "--", "doctor", "checkout"], [...args, "--confirmed"], [...args, "--continue-at", head],
    ["--request", "execute checkout 2", "--continue-at", head], ["--request", "handoff checkout 2", "--continue-at", "HEAD"],
  ]) expect(() => parse(...malformed)).toThrow();
  expect(() => observation("--continue-at", head, "--", "status", "checkout")).toThrow();
});
