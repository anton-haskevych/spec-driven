import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gitAt, type Git } from "../core/git";
import type { RunResult, Runner } from "../core/run";
import type { SpecWrite } from "../hooks/spec-writes";
import { spokenMemory, UNSAVED_TAG, unsavedResponse, unsavedWorkResponse, type SpokenMemory, type SpokenState, type StopDeps, type StopFacts } from "../hooks/unsaved-work";

const HOOK = join(import.meta.dir, "..", "hooks", "unsaved-work.ts");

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
    expect(output).toContain(`git -C ${TREE} add -- docs/specs/x/design.md docs/specs/x/technical.md && git -C ${TREE} commit -m "<why>" -- docs/specs/x/design.md docs/specs/x/technical.md`);
    expect(output).toContain(`bun ${TOOL} push`);
    expect(output).toContain(`bun ${TOOL} close-check x`);
    expect(output).toContain("waiting on the user's answer, say so in one line and stop");
  });

  test("one doc reads in the singular", () => {
    expect(unsavedResponse(facts([unsavedIn(TREE, "docs/specs/x/design.md")]), NOTHING_SPOKEN, TOOL).output).toStartWith(`${UNSAVED_TAG} you wrote 1 spec doc that isn't on a remote yet`);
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
    expect(output).toStartWith(`${UNSAVED_TAG} you wrote 2 spec docs that aren't`);
    expect(output).toContain(`git -C ${TREE} add -- docs/specs/x/design.md`);
    expect(output).toContain("git -C /work/api add -- api/docs/specs/y/CLAUDE.md");
    expect(output).toContain(`close-check x`);
    expect(output).toContain(`close-check y`);
  });
});

const DESIGN: SpecWrite = { root: TREE, path: "docs/specs/x/design.md" };
const SAVED_ANSWERS: Record<string, Partial<RunResult>> = { status: { stdout: "" }, remote: { stdout: "origin\n" }, log: { stdout: "" } };

// Answers by git subcommand, so a test fails one call without restating every flag; records what ran.
function scriptedGit(failing?: string): Runner & { asked: string[] } {
  const asked: string[] = [];
  return {
    asked,
    run(argv) {
      const command = argv.slice(1).find((arg) => !arg.startsWith("-")) ?? "";
      asked.push(command);
      if (command === failing) return { code: 128, stdout: "", stderr: `fatal: ${command} broke` };
      return { code: 0, stdout: "", stderr: "", ...(SAVED_ANSWERS[command] ?? { code: 1, stderr: "unexpected" }) };
    },
  };
}

function memoryOf(start: SpokenState = {}): SpokenMemory & { now: SpokenState } {
  const memory = { now: start, read: () => memory.now, write: (next: SpokenState) => void (memory.now = next) };
  return memory;
}

const noGit = (): Git => {
  throw new Error("git was asked");
};

function deps(written: SpecWrite[], gitFor: (root: string) => Git, memory = memoryOf()): StopDeps {
  return { written: () => written, gitFor, exists: (path) => path === join(TREE, ".git"), memoryFor: () => memory, specTool: TOOL };
}

const stop = (extra: object = {}) => ({ session_id: "s1", hook_event_name: "Stop", ...extra });

describe("unsavedWorkResponse", () => {
  test("no recorded writes, or a Stop already being answered: no git at all", () => {
    expect(unsavedWorkResponse(stop(), deps([], noGit))).toBeUndefined();
    expect(unsavedWorkResponse(stop({ stop_hook_active: true }), deps([DESIGN], noGit))).toBeUndefined();
    expect(unsavedWorkResponse({}, deps([DESIGN], noGit))).toBeUndefined();
  });

  test("a tree that is gone since the write is skipped, not read as a failure", () => {
    expect(unsavedWorkResponse(stop(), deps([{ root: "/work/removed-lane", path: "docs/specs/x/a.md" }], noGit))).toBeUndefined();
  });

  test("an unsaved doc blocks the stop with the reason, then stays quiet for the same set", () => {
    const memory = memoryOf();
    const dirty = (): Git => gitAt(TREE, { run: (argv) => ({ code: 0, stderr: "", stdout: argv.includes("status") ? `?? ${DESIGN.path}\0` : argv.includes("remote") ? "origin\n" : "" }) });
    const said = unsavedWorkResponse(stop(), deps([DESIGN], dirty, memory));
    expect(JSON.parse(said ?? "{}")).toMatchObject({ decision: "block" });
    expect(said).toContain(DESIGN.path);
    expect(unsavedWorkResponse(stop(), deps([DESIGN], dirty, memory))).toBeUndefined();
  });

  test("fault injection: every git call of a saved run, failed in turn, speaks instead of reading as saved", () => {
    const saved = scriptedGit();
    expect(unsavedWorkResponse(stop(), deps([DESIGN], () => gitAt(TREE, saved)))).toBeUndefined();
    expect(saved.asked).toEqual(["status", "remote", "log"]);
    for (const failing of saved.asked) {
      const said = unsavedWorkResponse(stop(), deps([DESIGN], () => gitAt(TREE, scriptedGit(failing))));
      expect({ failing, said: said?.includes(`couldn't check the spec docs you wrote in ${TREE}`) }).toEqual({ failing, said: true });
    }
  });
});

describe("the hook script and its memory", () => {
  let dir: string;
  beforeEach(() => (dir = mkdtempSync(join(tmpdir(), "spec-unsaved-"))));
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  test("with nothing recorded it exits 0 silently, before any git", () => {
    for (const payload of [stop(), stop({ stop_hook_active: true }), {}]) {
      const run = Bun.spawnSync(["bun", HOOK], { stdin: Buffer.from(JSON.stringify(payload)), env: { ...process.env, TMPDIR: dir } });
      expect({ code: run.exitCode, stdout: run.stdout.toString(), stderr: run.stderr.toString() }).toEqual({ code: 0, stdout: "", stderr: "" });
    }
  });

  test("the spoken key reads back per session; a missing or damaged file reads as nothing spoken", () => {
    expect(spokenMemory("s1", dir).read()).toEqual({});
    spokenMemory("s1", dir).write({ key: "a" });
    expect(spokenMemory("s1", dir).read()).toEqual({ key: "a" });
    expect(spokenMemory("s2", dir).read()).toEqual({});
    spokenMemory("s1", dir).write({});
    expect(spokenMemory("s1", dir).read()).toEqual({});
  });
});
