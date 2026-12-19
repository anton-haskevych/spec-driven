import { expect, test } from "bun:test";
import { ordinaryRequest } from "../runtime/codex/invocation";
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
