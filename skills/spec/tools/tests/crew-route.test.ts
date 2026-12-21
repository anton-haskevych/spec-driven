import { expect, test } from "bun:test";
import { ordinaryRequest, parseOrdinary } from "../runtime/codex/invocation";
import { crewRequest } from "../runtime/codex/ordinary-crew";

const root = "/installed";
const invoke = (skill: string, request: string, ...tail: string[]) => crewRequest(ordinaryRequest([
  "--skill", root + "/skills/" + skill + "/SKILL.md", "--request", request, "--revision", "sha256:abc", "--", ...tail,
], root));

test("one controller request selects the canonical crew from either skill", () => {
  const normal = invoke("spec", "oversee-crew xyz");
  expect(normal).toMatchObject({ spec: "xyz", mode: "oversee-crew", args: ["crew", "overseer", "--spec", "xyz"] });
  expect(invoke("spec-oversee-crew", "xyz")).toEqual(normal);
  expect(invoke("spec", "oversee xyz")).toEqual(normal);
  expect(invoke("spec", "oversee xyz", "board", "--json").args).toEqual(["crew", "board", "--json"]);
  expect(invoke("spec", "oversee-crew").args).toEqual(["crew", "overseer"]);
});

test("crew scope cannot be changed by a command suffix or another skill", () => {
  expect(() => invoke("spec", "oversee-crew xyz", "crew", "tick", "--spec", "other")).toThrow();
  expect(() => invoke("spec", "oversee-crew xyz", "crew", "tick")).toThrow();
  expect(() => invoke("spec", "oversee xyz", "crew", "direct", "--spec", "other", "rev", "ship", "other", "auto")).toThrow();
  expect(() => invoke("spec", "oversee xyz", "ship", "xyz", "auto")).toThrow();
  expect(invoke("spec", "oversee xyz", "crew", "direct", "--spec", "xyz", "rev", "ship", "xyz", "auto").controller).toBeTrue();
  expect(() => invoke("spec", "execute xyz 1", "crew", "start")).toThrow();
  expect(() => invoke("spec", "execute xyz 1", "claim", "take", "xyz", "2")).toThrow();
  expect(() => invoke("spec-execute", "xyz 1")).toThrow();
  expect(() => invoke("spec", "babysit xyz default hold", "pr", "merge", "82")).toThrow();
  expect(() => invoke("spec", "babysit xyz default hold", "claim", "take", "xyz", "pr-b")).toThrow();
  expect(() => invoke("spec", "oversee-crew xyz", "crew", "launch", "execute", "other", "1")).toThrow();
  expect(() => invoke("spec", "execute xyz 1", "record", "drop", "2")).toThrow();
  expect(() => invoke("spec", "babysit xyz default", "pr", "merge", "91", "--now")).toThrow();
  expect(() => invoke("spec", "execute xyz 1", "phase", "set", "xyz", "1", "--pr", "B")).toThrow();
  expect(invoke("spec", "execute xyz 1", "claim", "release", "xyz").args).toEqual(["claim", "release", "xyz", "1"]);
  expect(invoke("spec", "execute xyz 1", "push").args).toEqual(["push"]);
  expect(invoke("spec", "execute xyz 1").args).toEqual(["context", "execute", "xyz", "1"]);
  expect(invoke("spec", "babysit xyz default hold").args).toEqual(["context", "babysit", "xyz", "default"]);
});

const pin = "sha256:" + "a".repeat(64);
const command = (skill: string, request: string, ...args: string[]) =>
  crewRequest(ordinaryRequest([skill, request, pin, "--", ...args], root));

test("short named ticks retain controller scope and pause flags", () => {
  const tick = ["crew", "tick", "xyz"];
  expect(command("spec-oversee-crew", "xyz", ...tick).args).toEqual(["crew", "tick", "--spec", "xyz"]);
  expect(command("spec", "oversee xyz", ...tick, "--no-launch").args)
    .toEqual(["crew", "tick", "--spec", "xyz", "--no-launch"]);
  const flags = ["--no-launch", "--controller", "current"];
  const expanded = ["crew", "tick", "--spec", "xyz", ...flags];
  expect(command("spec", "oversee xyz", ...tick, ...flags).args).toEqual(expanded);
  expect(invoke("spec", "oversee xyz", ...tick, ...flags).args).toEqual(expanded);
  expect(command("spec-oversee-crew", "xyz", ...tick, "--controller", "current").args)
    .toEqual(["crew", "tick", "--spec", "xyz", "--controller", "current"]);
  const proof = ["--verified-prune", "codex-worker@" + "a".repeat(40)];
  expect(command("spec", "oversee xyz", ...tick, ...flags, ...proof).args).toEqual([...expanded, ...proof]);
  for (const bad of [proof, ["--controller", "current", ...proof], [...flags, "--verified-prune", "codex-worker@HEAD"], ["--controller"], ["--controller", "stale", "--controller=current"], ["--spec=other"], ["--extra"]])
    expect(() => command("spec", "oversee xyz", ...tick, ...bad)).toThrow();
  expect(command("spec", "oversee", "crew", "tick", "--no-launch").args).toEqual(["crew", "tick", "--no-launch"]);
  for (const request of ["oversee", "oversee other", "execute xyz 1"])
    expect(() => command("spec", request, ...tick, ...flags)).toThrow();
  expect(() => command("spec", "babysit xyz default hold", "pr", "merge", "82")).toThrow();
});

test("short operations require a pin and preserve each argument", () => {
  expect(parseOrdinary(["spec-idea", "--legacy-project"], root)).toMatchObject({ mode: "idea", request: "--legacy-project" });
  const note = "spaces; $(literal) --";
  expect(command("spec", "execute xyz 1", "phase", "note", "xyz", "1", note).args.at(-1)).toBe(note);
  for (const args of [
    ["spec", "oversee xyz", "--", "crew", "tick", "xyz"], ["spec", "execute xyz 1", "", "--", "push"],
    ["spec-status/../spec", "execute xyz 1"], ["spec", "oversee xyz", pin, "crew", "tick"],
    ["spec", "oversee xyz", pin, "--"], ["spec", "oversee xyz", pin, "--", "crew", "tick", "xyz", "--spec", "other"],
  ]) expect(() => parseOrdinary(args, root)).toThrow();
});
