import { gitAt } from "../core/git";
import { awaitDestination, waitForDestination } from "../publish/destination-turn";
import { hubFolder } from "./hub-fixture";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import type { Git } from "../core/git";
import type { RunResult } from "../core/run";
import { readSpecDoc } from "../plan/docs/spec-doc";
import { specDocPath } from "../plan/kinds";
import { pushRecorder } from "../plan/record-push";
import { pushLane, type LaneRef } from "../publish/merge-back";
import type { PushGate } from "../publish/push";
import { docOf, fakeChanges, fakeRecord, seedRecord, type FakeRecord } from "./fake-record";
import { joinedDocs, phaseDoc, task } from "./record-factories";
import { createTree, type Tree } from "./tree";

const LANE: LaneRef = { spec: "alpha", branch: "feat/alpha-pr-a", specBranch: "feat/alpha", defaultBranch: "main" };
const REPLY = "To origin\n";

// Just enough Git for one lane: origin's tip of the spec branch, this folder's HEAD, and how the next push ends.
class LaneGit implements Git {
  origin = "c0".repeat(20);
  head = "c1".repeat(20);
  ending: "lands" | "reply lost" | "moved" | "killed" = "lands";

  run(args: readonly string[]): RunResult {
    const answer = (stdout = "", code = 0): RunResult => ({ code, stdout, stderr: "" });
    const command = args.join(" ");
    if (command.includes("MERGE_HEAD")) return answer("", 1);
    if (command.startsWith("symbolic-ref -q")) return answer("", 1);
    if (args[0] === "ls-remote") return answer(args.at(-1) === "refs/heads/" + LANE.branch ? "" : this.origin + "\t" + args.at(-1));
    if (args.includes("merge-base")) return answer("", Number(args.at(-2)! > args.at(-1)!));
    if (command.startsWith("symbolic-ref")) return answer(LANE.branch);
    if (command === "rev-parse HEAD") return answer(this.head);
    if (command.startsWith("rev-parse --verify")) return answer(this.origin);
    if (command.startsWith("rev-list --count")) return answer(this.origin === this.head ? "0" : "1");
    if (args[0] === "push" && command.includes("--force-with-lease")) return this.moveSpecBranch();
    if (args[0] === "push") return answer(" \t" + args.at(-1) + "\tupdated");
    return answer();
  }

  out(args: readonly string[]) {
    const { code, stdout } = this.run(args);
    return code === 0 ? { ok: true as const, value: stdout } : { ok: false as const, reason: "exit" };
  }

  private moveSpecBranch(): RunResult {
    const ref = `HEAD:refs/heads/${LANE.specBranch}`;
    if (this.ending === "moved") return { code: 1, stdout: `${REPLY}!\t${ref}\t[rejected] (stale info)\n`, stderr: "" };
    this.origin = this.head;
    if (this.ending === "killed") throw new Error("killed");
    return this.ending === "lands" ? { code: 0, stdout: `${REPLY} \t${ref}\t\n`, stderr: "" } : { code: 128, stdout: "", stderr: "fatal: the remote end hung up" };
  }
}

describe("who moved the spec branch", () => {
  let tree: Tree;
  let record: FakeRecord;
  let git: LaneGit;
  beforeEach(() => {
    tree = createTree("branch-pushes-");
    record = fakeRecord();
    git = new LaneGit();
    const phases = [
      phaseDoc({ id: "1", pr: "A", tasks: [task({ id: "1.1", done: true })] }),
      phaseDoc({ id: "2", pr: "A", tasks: [task({ id: "2.1", done: true }), task({ id: "2.2" })] }),
      phaseDoc({ id: "3", pr: "A" }),
      phaseDoc({ id: "4", pr: "B", tasks: [task({ id: "4.1", done: true }), task({ id: "4.2" })] }),
    ];
    seedRecord(record, joinedDocs("alpha", phases, { specBranch: { cutFrom: "c0".repeat(20), shipAlone: [] } }));
  });
  afterEach(() => tree.cleanup());

  const waiting = () => fakeChanges(record).waiting();
  const pushes = () => readSpecDoc(docOf(record, specDocPath("alpha"))).doc?.specBranch?.pushes;
  const mergeBack = async (phase = "1", cutFrom = "c0".repeat(20), gate: PushGate = () => undefined) => {
    const world = { git, port: record, changes: fakeChanges(record), tree: "lane", now: new Date("2026-12-22T10:00:00Z"), gate, sessionFacts: () => undefined };
    const recorder = pushRecorder(world, { spec: "alpha", cutFrom, by: { lane: "A", phase } });
    const pushed = pushLane(git, LANE, world.gate, undefined, recorder.watch);
    await recorder.send();
    return { pushed };
  };

  test("a closed branch takes neither push, and the lane is saved first", async () => {
    const asked: string[] = [];
    const closed: PushGate = (branch) => (asked.push(branch), branch === LANE.specBranch ? { reason: "PR #42 is open" } : undefined);
    expect((await mergeBack("1", "c0".repeat(20), closed)).pushed).toEqual({ kind: "held", reason: "PR #42 is open" });
    expect(asked).toEqual([LANE.branch, LANE.specBranch]);
    expect(git.origin).toBe("c0".repeat(20));
    expect(waiting()).toEqual({ ok: true, value: [] });

    // Sealed after the first push landed and before the published docs follow.
    let sealed = false;
    const publish = () => {
      sealed = true;
      git.head = "c2".repeat(20);
      return { ok: true as const, value: { kind: "published" as const, sha: "m", main: "m", snapshot: "s", files: [], deleted: [], snapshotMerged: { ok: true as const, value: undefined } } };
    };
    expect(pushLane(git, LANE, (branch) => (sealed ? closed(branch, undefined) : undefined), publish)).toMatchObject({ kind: "pushed", unsaved: "PR #42 is open" });
    expect(git.origin).toBe("c1".repeat(20));
  });

  test("keeps the range with what the board knew: the phase's state and started phases beside it", async () => {
    expect((await mergeBack()).pushed.kind).toBe("pushed");
    expect(pushes()).toEqual([{ from: "c0".repeat(20), to: "c1".repeat(20), by: { lane: "A", phase: "1", beside: ["2"] } }]);
    git.head = "c2".repeat(20);
    await mergeBack("2");
    expect(pushes()?.[1]).toEqual({ from: "c1".repeat(20), to: "c2".repeat(20), by: { lane: "A", phase: "2", unfinished: true } });
  });

  test.each(["reply lost", "killed"] as const)("a push that landed with its %s leaves one entry after the next merge-back", async (ending) => {
    git.ending = ending;
    if (ending === "killed") await expect(mergeBack()).rejects.toThrow("killed");
    else expect((await mergeBack()).pushed.kind).toBe("pushed");
    git.ending = "lands";
    await fakeChanges(record).letLeave(() => true);
    expect((await mergeBack()).pushed).toEqual({ kind: "pushed", commits: 0 });
    await mergeBack();
    expect(pushes()).toEqual([expect.objectContaining({ from: "c0".repeat(20), to: "c1".repeat(20) })]);
    expect(waiting()).toEqual({ ok: true, value: [] });
  });

  test("a push origin turned down leaves nothing", async () => {
    git.ending = "moved";
    expect((await mergeBack()).pushed.kind).toBe("moved");
    expect(pushes()).toBeUndefined();
    expect(waiting()).toEqual({ ok: true, value: [] });
  });

  test("an unreachable board keeps it here until the next one; the merge-back itself stands", async () => {
    // A board that was read before.
    await fakeChanges(record).letLeave(() => true);
    record.offline = true;
    expect((await mergeBack()).pushed.kind).toBe("pushed");
    expect(waiting()).toMatchObject({ value: [{ command: "pushed" }] });
    record.offline = false;
    await fakeChanges(record).letLeave(() => true);
    expect(pushes()).toHaveLength(1);
  });

  test("an entry sent after its branch ended never reaches the next one", async () => {
    await mergeBack("1", "an-earlier-cut");
    expect(pushes()).toBeUndefined();
    expect(waiting()).toEqual({ ok: true, value: [] });
  });
});

test("independent clones share the main document turn and leave a different branch free", async () => {
  using home = hubFolder();
  const before = process.env.SPEC_HUB;
  process.env.SPEC_HUB = home.root;
  try {
    const clone = (dir: string) => gitAt(dir, { run: args => ({ code: 0, stdout: args.includes("remote") ? home.root + "/origin" : dir, stderr: "" }) });
    const own = waitForDestination(clone("/a"), "main"), peer = clone("/b");
    const order: string[] = [];
    const save = async (name: string) => {
      const turn = await awaitDestination(peer, name);
      try {
        turn.check();
        order.push(name);
      } finally { turn.release(); }
    };
    const queued = save("main");
    try {
      await save("feat/beta");
      expect(order).toEqual(["feat/beta"]);
    } finally { own.release(); await queued; }
    expect(order).toEqual(["feat/beta", "main"]);
  } finally {
    if (before === undefined) delete process.env.SPEC_HUB;
    else process.env.SPEC_HUB = before;
  }
});
