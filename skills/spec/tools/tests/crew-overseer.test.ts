import { realpathSync } from "node:fs";
import { join } from "node:path";
import { participant } from "../crew/machine-participants";
import { createTree } from "./tree";
import { describe, expect, test } from "bun:test";
import { appMoveRefusal, overseerLine, whoseRun } from "../crew/overseer";
import { liveSession } from "./factories";
import { parseRunFile } from "../crew/run-state";

const OWN = "48777164-0d07-4950-a27e-f5187ba29739";
const TAB = "4efef1e3-0f75-4623-beeb-95b1e6509824";

describe("whoseRun", () => {
  test("a native controller cannot displace an unseen Claude owner", () => {
    expect(whoseRun(TAB, [], "codex-" + OWN)).toEqual({ kind: "other", id: TAB, otherApp: "Claude" });
  });
  test("a missing Codex controller may still be active in Desktop", () => {
    expect(whoseRun("codex-" + TAB, [], "codex-" + OWN)).toMatchObject({ kind: "other", id: "codex-" + TAB, problem: expect.stringContaining("Desktop") });
  });
  test("no run yet, or the recorded id is this session: it is this session's", () => {
    expect(whoseRun(undefined, [], OWN)).toEqual({ kind: "own" });
    expect(whoseRun(OWN, [liveSession({ sessionId: OWN })], OWN)).toEqual({ kind: "own" });
  });

  test("a recorded overseer that is no longer live is taken over", () => {
    expect(whoseRun(TAB, [liveSession({ sessionId: OWN })], OWN)).toEqual({ kind: "take-over", from: TAB, why: "closed" });
  });

  test("a live recorded overseer is another overseer", () => {
    expect(whoseRun(TAB, [liveSession({ sessionId: TAB, status: "busy", name: "repo oversee-crew" })], OWN)).toEqual({ kind: "other", id: TAB, name: "repo oversee-crew" });
  });

  test("the recorded tab parked into this session's job: this session takes its own run over (first crew run)", () => {
    const sessions = [liveSession({ sessionId: TAB, parkedJobId: "48777164" }), liveSession({ sessionId: OWN })];
    expect(whoseRun(TAB, sessions, OWN)).toEqual({ kind: "take-over", from: TAB, why: "parked into this session" });
  });

  test("the recorded tab parked into another live job: that job is the overseer", () => {
    const job = "9a8b7c6d-0000-4000-8000-000000000000";
    const sessions = [liveSession({ sessionId: TAB, parkedJobId: "9a8b7c6d" }), liveSession({ sessionId: job, status: "busy", name: "repo oversee-crew" })];
    expect(whoseRun(TAB, sessions, OWN)).toEqual({ kind: "other", id: job, parkedFrom: TAB, name: "repo oversee-crew" });
  });

  test("an unobserved parked successor remains unknown", () => {
    expect(whoseRun(TAB, [liveSession({ sessionId: TAB, parkedJobId: "9a8b7c6d" })], OWN)).toMatchObject({ kind: "other", problem: expect.stringContaining("parked") });
  });
});

describe("appMoveRefusal", () => {
  const run = (state: string, handedOff?: true) => ({ ...parseRunFile("---\nstate: " + state + "\n---\n"), ...(handedOff && { handedOff }) });
  const ended = { target: { kind: "execute", spec: "alpha", id: "4" }, liveness: { kind: "ended", proof: "job-settled" } } as const;

  // The session that handed off can't tick any more, so sending the person back to it would strand the crew.
  test("leftover work is closed out in the old session, or in a new one after a handoff", () => {
    expect(appMoveRefusal({ from: "Codex", run: run("stood-down"), open: [ended], asked: true })).toContain("--no-launch there");
    const refusal = appMoveRefusal({ from: "Codex", run: run("stood-down", true), open: [ended], asked: true });
    expect(refusal).toContain("new Codex session");
    expect(refusal).not.toContain("there");
  });

  test("a finished crew is not sent back to be paused", () => {
    expect(appMoveRefusal({ from: "Claude", run: run("finished"), open: [], asked: true })).not.toContain("pause");
  });
});

describe("overseerLine", () => {
  test("one line per verdict", () => {
    expect(overseerLine({ kind: "own" })).toBe("Overseer: this session");
    expect(overseerLine({ kind: "take-over", from: TAB, why: "closed" })).toBe(`Overseer: ${TAB} (closed)`);
    expect(overseerLine({ kind: "other", id: TAB, name: "x" })).toBe(`Overseer: another live overseer ${TAB} · x`);
  });
});

test("an empty legacy stood-down run needs no runner, but cannot hide a launch", () => {
  const tree = createTree();
  try {
    const path = "old/.git/spec-board/crew/run.md";
    const old = "---\nstate: stood-down\n---\n\n## Launched\n";
    tree.write(path, old);
    const read = () => participant(join(realpathSync(tree.root), "old/.git"));
    expect(read()?.launches).toEqual([]);
    tree.write(path, old + "- j1 · alpha execute 1 · t0\n");
    expect(read).toThrow();
    tree.write(path, old.replace("stood-down", "running"));
    expect(read).toThrow();
  } finally { tree.cleanup(); }
});
