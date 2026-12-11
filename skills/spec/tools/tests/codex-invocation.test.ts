import { expect, test } from "bun:test";
import { join } from "node:path";
import { realpathSync } from "node:fs";
import { SUB_COMMANDS } from "../context/request";
import { parseInvocation } from "../runtime/codex/invocation";

const root = realpathSync(join(import.meta.dir, "../../../.."));
const base = ["--revision", "sha256:test", "--legacy-project", "/original"];
const skill = (name: string) => join(root, "skills", name, "SKILL.md");
const parse = (...args: string[]) => parseInvocation([...base, ...args], root, (name) => name === "2fa");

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

test("ambiguous options, implicit command tails, and aliases from another root stop before binding", () => {
  for (const extra of [
    ["--request", "status items 3a"], ["--revision", "other"], ["doctor", "items"],
    ["--skill", "/another/skills/spec-execute/SKILL.md"], ["--skill", skill("spec-nope")],
    ["--skill", skill("spec"), "--skill", skill("spec-status")],
  ]) expect(() => parse("--request", "execute items 3a", ...extra)).toThrow();
});
