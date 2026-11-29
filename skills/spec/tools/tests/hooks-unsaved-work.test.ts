import { describe, expect, test } from "bun:test";
import { UNSAVED_TAG, unsavedResponse, type SpokenState, type StopFacts } from "../hooks/unsaved-work";

const TOOL = "/plugin/skills/spec/tools/spec.ts";
const TREE = "/work/app";
const NOTHING_SPOKEN: SpokenState = {};

function facts(trees: StopFacts["trees"], stopHookActive = false): StopFacts {
  return { stopHookActive, trees };
}

const unsavedIn = (dir: string, ...paths: string[]): StopFacts["trees"][number] => ({ dir, unsaved: { ok: true, value: paths } });

function saidOverStops(stops: StopFacts[]): (string | undefined)[] {
  let state = NOTHING_SPOKEN;
  return stops.map((stop) => {
    const { output, next } = unsavedResponse(stop, state, TOOL);
    if (next) state = next;
    return output;
  });
}

describe("unsavedResponse", () => {
  test("silent when the session recorded no spec-doc writes", () => {
    expect(unsavedResponse(facts([]), NOTHING_SPOKEN, TOOL)).toEqual({});
  });

  test("silent when every written doc is saved", () => {
    expect(unsavedResponse(facts([unsavedIn(TREE)]), NOTHING_SPOKEN, TOOL).output).toBeUndefined();
  });

  test("silent while Claude is already answering a Stop block, so a one-line reply can't loop", () => {
    expect(unsavedResponse(facts([unsavedIn(TREE, "docs/specs/x/design.md")], true), NOTHING_SPOKEN, TOOL)).toEqual({});
  });

  test("speaks with the paths, the commit, the send and the close-check commands, tagged", () => {
    const { output } = unsavedResponse(facts([unsavedIn(TREE, "docs/specs/x/design.md", "docs/specs/x/technical.md")]), NOTHING_SPOKEN, TOOL);
    expect(output).toStartWith(`${UNSAVED_TAG} you wrote 2 spec docs that aren't on a remote yet`);
    expect(output).toContain("docs/specs/x/design.md, docs/specs/x/technical.md");
    expect(output).toContain(`git -C ${TREE} commit -- docs/specs/x/design.md docs/specs/x/technical.md`);
    expect(output).toContain(`bun ${TOOL} push`);
    expect(output).toContain(`bun ${TOOL} close-check x`);
    expect(output).toContain("waiting on the user's answer, say so in one line and stop");
  });

  test("speaks once per path set, with no age gate: the same set stays quiet, a new path speaks again", () => {
    const one = facts([unsavedIn(TREE, "docs/specs/x/design.md")]);
    const two = facts([unsavedIn(TREE, "docs/specs/x/technical.md", "docs/specs/x/design.md")]);
    const twoReordered = facts([unsavedIn(TREE, "docs/specs/x/design.md", "docs/specs/x/technical.md")]);
    const said = saidOverStops([one, one, two, twoReordered]);
    expect(said.map((line) => line !== undefined)).toEqual([true, false, true, false]);
  });

  test("once saved, the memory clears, so editing the same doc again speaks again", () => {
    const dirty = facts([unsavedIn(TREE, "docs/specs/x/design.md")]);
    const said = saidOverStops([dirty, facts([unsavedIn(TREE)]), dirty]);
    expect(said.map((line) => line !== undefined)).toEqual([true, false, true]);
  });

  test("a tree git couldn't read speaks, naming the reason: it never reads as saved", () => {
    const { output } = unsavedResponse(facts([{ dir: TREE, unsaved: { ok: false, reason: "git status failed: fatal: index.lock exists" } }]), NOTHING_SPOKEN, TOOL);
    expect(output).toStartWith(UNSAVED_TAG);
    expect(output).toContain(`couldn't check the spec docs you wrote in ${TREE} (git status failed: fatal: index.lock exists)`);
  });

  test("a failed check speaks once, not after every reply", () => {
    const broken = facts([{ dir: TREE, unsaved: { ok: false, reason: "git status failed: exit 128" } }]);
    expect(saidOverStops([broken, broken]).map((line) => line !== undefined)).toEqual([true, false]);
  });

  test("names each tree and each spec when the session wrote in several", () => {
    const { output } = unsavedResponse(facts([unsavedIn(TREE, "docs/specs/x/design.md"), unsavedIn("/work/api", "api/docs/specs/y/CLAUDE.md")]), NOTHING_SPOKEN, TOOL);
    expect(output).toContain(`git -C ${TREE} commit -- docs/specs/x/design.md`);
    expect(output).toContain("git -C /work/api commit -- api/docs/specs/y/CLAUDE.md");
    expect(output).toContain(`close-check x`);
    expect(output).toContain(`close-check y`);
  });
});
