import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { hostname } from "node:os";
import { legacyClaudeRef } from "../sessions/own";
import { contextPack } from "../commands/context";
import { closeCheckReport } from "../commands/close-check";
import { phaseCommand } from "../commands/phase";
import { recordCommand, systemRecordDeps } from "../commands/record";
import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import { phaseDocPath } from "../plan/kinds";
import { serializeDoc } from "../record/document";
import { RECORD_REF, RECORD_TRACKING_REF } from "../record/layout";
import { listOutbox, outboxDir } from "../record/outbox";
import { gitRecordPort } from "../record/ref";
import { contextDeps } from "./context-fixture";
import { isolatedRunner, type TestRepo, type WorkingCopy } from "./git-repo";
import { joinedRepo, recordPhase } from "./joined-repo";
import { managedFirstPush, managedReplay } from "./managed-replay-remote";
import { ghPrViewJson } from "./pr-factories";
import { phaseDoc, task } from "./record-factories";
import { routeGh, stubRunner } from "./stub-runner";

const NOW = new Date("2026-11-12T10:00:00Z");
const REAL_GIT_MS = 30_000;
const ENV = { CLAUDE_CODE_SESSION_ID: "s-offline" };
const BRANCH = "feat/alpha-pr-a";

describe("managed replay (real git)", () => {
  let repo: TestRepo;
  let other: WorkingCopy;
  let initial: string;
  beforeAll(() => {
    repo = joinedRepo("spec-managed-replay-");
    initial = repo.git("--git-dir", repo.origin, "rev-parse", RECORD_REF);
    other = repo.clone("other");
  });
  beforeEach(() => { repo.git("--git-dir", repo.origin, "update-ref", RECORD_REF, initial); });
  afterAll(() => repo.cleanup());

  for (const scenario of ["interrupted", "lost", "stale", "conflict", "delayed"] as const) {
    let local: WorkingCopy;
    beforeAll(() => { local = repo.clone(scenario); });
    test(`first managed push is ${scenario}`, () => managedFirstPush(local.dir, isolatedRunner, scenario), REAL_GIT_MS);
  }

  test("Claude reconciles Codex's interrupted addition after another origin commit under the verified generation", async () => {
    await managedReplay(repo.dir, isolatedRunner, () => {
      expect(recordPhase(repo, "2").tasks).toHaveLength(4);
      const port = gitRecordPort(gitAt(other.dir, isolatedRunner));
      const base = port?.fetchTip();
      if (!port || base?.kind !== "at") throw Error("no record");
      const commit = port.commit(base, [{ path: "other.json", text: "{}" }], "another writer");
      if (!commit.ok) throw Error(commit.reason);
      expect(port.push(commit.value, base)).toEqual({ kind: "pushed" });
    });
    expect(recordPhase(repo, "2").tasks.map((task) => task.text)).toEqual(["three", "four", "five", "Offline task"]);
  }, REAL_GIT_MS);
});

describe("ticks made while origin is unreachable (real git)", () => {
  let repo: TestRepo;
  let tree: WorkingCopy;
  const work = (file: string) => {
    tree.write(`src/${file}.ts`, `${file}\n`);
    tree.commitAll(file);
    return tree.git("rev-parse", "HEAD");
  };
  const tick = (task: string) => phaseCommand(tree.dir, ["tick", "alpha", task.split(".")[0] ?? "", task], undefined, { runner: isolatedRunner, env: ENV, now: () => NOW });
  const sync = () => recordCommand(tree.dir, ["sync"], { ...systemRecordDeps(), runner: isolatedRunner, env: ENV, now: () => NOW });
  const offline = () => tree.git("remote", "set-url", "origin", join(repo.root, "nowhere.git"));
  const online = () => tree.git("remote", "set-url", "origin", repo.origin);
  const close = () => {
    const gh = stubRunner([[["gh", "pr", "view", BRANCH], { stdout: ghPrViewJson({ headRefName: BRANCH }) }]]);
    return closeCheckReport(tree.dir, ["alpha", "--json"], routeGh(gh, isolatedRunner), NOW);
  };

  beforeAll(() => {
    repo = joinedRepo("spec-record-offline-");
    tree = repo.clone("pr-a");
    tree.git("checkout", "-q", "-b", BRANCH);
    tree.git("fetch", "-q", "origin", "+refs/spec-board/record:refs/spec-board-remote/record");
  });

  afterAll(() => repo.cleanup());

  test("two ticks are kept here, shown done with the pending count, and one sync lands both with their commits", async () => {
    offline();
    const first = work("one");
    expect(await tick("2.3")).toBe("tick: kept on this machine (origin unreachable); 1 change not shared yet");
    const second = work("two");
    expect(await tick("2.4")).toBe("tick: kept on this machine (origin unreachable); 2 changes not shared yet");

    const pack = await contextPack(tree.dir, { mode: "execute", name: "alpha" }, contextDeps({ runner: isolatedRunner, now: () => NOW }));
    expect(pack).toContain("- [x] 2.3 three");
    expect(pack).toContain("- [x] 2.4 four");
    expect(pack).toContain("· 2 changes not shared yet");

    online();
    const other = { ...systemRecordDeps(), runner: isolatedRunner, env: { CLAUDE_CODE_SESSION_ID: "other" }, now: () => NOW };
    expect(await recordCommand(tree.dir, ["sync"], other)).toContain("sent 2 · nothing queued");
    expect(recordPhase(repo, "2").tasks[0]?.doneBySession).toEqual({ host: hostname(), ref: legacyClaudeRef(ENV.CLAUDE_CODE_SESSION_ID) });
    expect(recordPhase(repo, "2").tasks.slice(0, 2)).toEqual([
      expect.objectContaining({ id: "2.3", done: true, evidence: `${first} on origin/${BRANCH}` }),
      expect.objectContaining({ id: "2.4", done: true, evidence: `${second} on origin/${BRANCH}` }),
    ]);
    expect(recordPhase(repo, "2").tasks[0]?.unpushed).toBeUndefined();
    expect(repo.git("--git-dir", repo.origin, "rev-parse", `refs/heads/${BRANCH}`)).toBe(second);
  }, REAL_GIT_MS);

  test("a branch-only retry leaves the offline tick pending until the record syncs", async () => {
    offline();
    work("branch-only");
    expect(await tick("3.1")).toEndWith("1 change not shared yet");
    online();
    tree.git("push", "-q", "origin", BRANCH);
    expect(JSON.parse(close()).verdict).toMatchObject({ kind: "blocked", blocker: { code: "pending-board" } });
    expect(recordPhase(repo, "3").tasks[0]?.done).toBe(false);
    expect(await sync()).toContain("sent 1 · nothing queued");
    expect(JSON.parse(close()).verdict.kind).toBe("pr");
    expect(recordPhase(repo, "3").tasks[0]?.done).toBe(true);
  }, REAL_GIT_MS);

  test("a queued tick whose commit left the branch is refused and stays", async () => {
    offline();
    const dropped = work("dropped");
    expect(await tick("2.5")).toEndWith("1 change not shared yet");
    tree.git("reset", "-q", "--hard", "HEAD~1");
    online();
    work("instead");
    tree.git("push", "-q", "origin", BRANCH);

    expect(await sync()).toContain(`1 change not shared yet · #1 refused: ${dropped.slice(0, 7)} is no longer on ${BRANCH} (record drop 1)`);
    expect(JSON.parse(close()).verdict).toMatchObject({ kind: "blocked", blocker: { code: "pending-board", thing: expect.stringContaining("#1 is refused") } });
    expect(recordPhase(repo, "2").tasks[2]?.done).toBe(false);
  }, REAL_GIT_MS);
});

describe("handoff reads the published plan (real git)", () => {
  let repo: TestRepo;
  let reader: WorkingCopy;
  let open: string;
  let done: string;
  const remoteTip = () => repo.git("--git-dir", repo.origin, "rev-parse", RECORD_REF);
  const close = (runner: Runner = isolatedRunner) => {
    const gh = stubRunner([[["gh", "pr", "view", BRANCH], { code: 1, stderr: `no pull requests found for branch "${BRANCH}"` }]]);
    return JSON.parse(closeCheckReport(reader.dir, ["alpha", "--json"], routeGh(gh, runner), NOW)).verdict;
  };

  beforeAll(() => {
    repo = joinedRepo("spec-handoff-origin-", [phaseDoc({ pr: "A" })]);
    reader = repo.clone("reader");
    reader.git("checkout", "-q", "-b", BRANCH);
    reader.git("push", "-q", "origin", BRANCH);
    open = remoteTip();
    const port = gitRecordPort(gitAt(repo.dir, isolatedRunner));
    if (!port) throw new Error("no origin");
    const doc = phaseDoc({ pr: "A", tasks: [task({ done: true })] });
    const commit = port.commit({ kind: "at", sha: open }, [{ path: phaseDocPath("alpha", "1"), text: serializeDoc(doc) }], "complete");
    if (!commit.ok) throw new Error(commit.reason);
    expect(port.push(commit.value, { kind: "at", sha: open })).toEqual({ kind: "pushed" });
    done = commit.value;
    reader.git("fetch", "-q", "origin", `+${RECORD_REF}:${RECORD_TRACKING_REF}`);
  });
  afterAll(() => repo.cleanup());

  test.each([true, false])("only origin decides whether the PR is due, done on origin = %p", (complete) => {
    const tip = complete ? done : open;
    repo.git("--git-dir", repo.origin, "update-ref", RECORD_REF, tip);
    reader.git("update-ref", RECORD_TRACKING_REF, complete ? open : done);
    const before = repo.git("--git-dir", repo.origin, "show-ref");
    const expected = complete ? { kind: "blocked", blocker: { code: "pr-not-opened" } } : { kind: "unopened", opensAfter: ["1"] };
    expect(close()).toMatchObject(expected);
    expect(repo.git("--git-dir", repo.origin, "show-ref")).toBe(before);
    expect(reader.git("status", "--porcelain")).toBe("");
  }, REAL_GIT_MS);

  test("a failed record fetch cannot certify a clean checkout, even if branch probes work", () => {
    reader.git("update-ref", RECORD_TRACKING_REF, open);
    const failed: Runner = {
      run: (args, options) => args[1] === "fetch" && args.some((arg) => arg.includes(RECORD_REF))
        ? { code: 1, stderr: "timed out after 5000 ms", stdout: "" } : isolatedRunner.run(args, options),
    };
    expect(close(failed)).toMatchObject({ kind: "blocked", blocker: { code: "unreadable" } });
  });

  test("a plan changed during branch verification invalidates the earlier PR decision", () => {
    repo.git("--git-dir", repo.origin, "update-ref", RECORD_REF, open);
    reader.git("update-ref", RECORD_TRACKING_REF, open);
    const racing: Runner = {
      run(args, options) {
        if (args[1] === "fetch" && args.some((arg) => arg.startsWith("+refs/heads/main:"))) {
          repo.git("--git-dir", repo.origin, "update-ref", RECORD_REF, done);
        }
        return isolatedRunner.run(args, options);
      },
    };
    expect(close(racing).kind).toBe("blocked");
    expect(close()).toMatchObject({ kind: "blocked", blocker: { code: "pr-not-opened" } });
  }, REAL_GIT_MS);

  test("a local edit during the final board probe still blocks closing", () => {
    repo.git("--git-dir", repo.origin, "update-ref", RECORD_REF, open);
    const file = "docs/specs/alpha/CLAUDE.md";
    const editing: Runner = {
      run(args, options) {
        if (args[1] === "ls-remote" && args.includes(RECORD_REF)) reader.write(file, "Uncommitted handoff\n");
        return isolatedRunner.run(args, options);
      },
    };
    try {
      expect(close(editing)).toMatchObject({ kind: "blocked", blocker: { code: "dirty-docs" } });
    } finally {
      reader.git("restore", "--", file);
    }
  }, REAL_GIT_MS);

  test("a failed handoff stays local through close and lands once on explicit retry", async () => {
    repo.git("--git-dir", repo.origin, "update-ref", RECORD_REF, open);
    const file = join(repo.root, "handoff.md");
    const note = (text: string) => {
      writeFileSync(file, text);
      return phaseCommand(reader.dir, ["note", "alpha", "1", "--file", file], undefined, { runner: isolatedRunner, env: ENV, now: () => NOW });
    };
    expect(await note("Earlier note")).toContain("hand-off note on the board");
    const before = remoteTip();
    reader.git("remote", "set-url", "origin", join(repo.root, "missing.git"));
    expect(await note("Resume from here")).toEndWith("1 change not shared yet");
    reader.git("remote", "set-url", "origin", repo.origin);
    const dir = outboxDir(join(reader.dir, ".git"));
    const queued = listOutbox(dir);
    expect(queued).toHaveLength(1);
    expect(close()).toMatchObject({ kind: "blocked", blocker: { code: "pending-board" } });
    expect(listOutbox(dir)).toEqual(queued);
    expect(remoteTip()).toBe(before);
    expect(recordPhase(repo, "1").handoff?.note).toBe("Earlier note");

    const sync = () => recordCommand(reader.dir, ["sync"], { ...systemRecordDeps(), runner: isolatedRunner, env: ENV, now: () => NOW });
    expect(await sync()).toContain("sent 1 · nothing queued");
    const sent = remoteTip();
    expect(sent).not.toBe(before);
    expect(recordPhase(repo, "1").handoff).toMatchObject({ by: ENV.CLAUDE_CODE_SESSION_ID, note: "Resume from here" });
    expect(close()).toMatchObject({ kind: "unopened", opensAfter: ["1"] });
    expect(await sync()).toContain("nothing queued");
    expect(remoteTip()).toBe(sent);
    expect(reader.git("status", "--porcelain")).toBe("");
  }, REAL_GIT_MS);
});
