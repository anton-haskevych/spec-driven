import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { renameSync, writeFileSync } from "node:fs";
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
import { gitRecordPort } from "../record/ref";
import { contextDeps } from "./context-fixture";
import { isolatedRunner, type TestRepo, type WorkingCopy } from "./git-repo";
import { joinedRepo, recordPhase } from "./joined-repo";
import { ghPrViewJson } from "./pr-factories";
import { phaseDoc, task } from "./record-factories";
import { roundFor } from "./after-round";
import { phaseDeps } from "./command-deps";
import { sendHere } from "./send-here";
import { routeGh, stubRunner } from "./stub-runner";

const NOW = new Date("2026-11-12T10:00:00Z");
// A remote that didn't answer is asked again after a minute.
const aMinuteLater = () => Date.now() + 61_000;
const REAL_GIT_MS = 30_000;
const ENV = { CLAUDE_CODE_SESSION_ID: "s-offline" };
const BRANCH = "feat/alpha-pr-a";

describe("ticks made while origin is unreachable (real git)", () => {
  let repo: TestRepo;
  let tree: WorkingCopy;
  const work = (file: string) => {
    tree.write(`src/${file}.ts`, `${file}\n`);
    tree.commitAll(file);
    return tree.git("rev-parse", "HEAD");
  };
  const deps = phaseDeps({ runner: isolatedRunner, env: ENV, now: () => NOW });
  const tick = (task: string) => phaseCommand(tree.dir, ["tick", "alpha", task.split(".")[0] ?? "", task], deps);
  const status = () => recordCommand(tree.dir, ["status"], { ...systemRecordDeps(), ...deps });
  const offline = () => renameSync(repo.origin, repo.origin + ".away");
  const online = () => renameSync(repo.origin + ".away", repo.origin);
  const send = () => sendHere({ commonDir: join(tree.dir, ".git") }, isolatedRunner, aMinuteLater);
  const close = () => {
    const gh = stubRunner([[["gh", "pr", "view", BRANCH], { stdout: ghPrViewJson({ headRefName: BRANCH }) }]]);
    return closeCheckReport(tree.dir, ["alpha", "--json"], routeGh(gh, isolatedRunner), NOW);
  };

  beforeAll(async () => {
    repo = joinedRepo("spec-record-offline-");
    tree = repo.clone("pr-a");
    tree.git("checkout", "-q", "-b", BRANCH);
    await roundFor(tree.dir, new Date());
  });

  afterAll(() => repo.cleanup());

  test("two ticks are saved here, shown done, and leave together with their commits", async () => {
    offline();
    const first = work("one");
    expect(await tick("2.3")).toContain("saved here, not sent yet");
    const second = work("two");
    expect(await tick("2.4")).toContain("saved here, not sent yet");

    const pack = await contextPack(tree.dir, { mode: "execute", name: "alpha" }, contextDeps({ runner: isolatedRunner, now: () => NOW }));
    expect(pack).toContain("- [x] 2.3 three");
    expect(pack).toContain("- [x] 2.4 four");
    expect(pack).toContain("· 2 changes not sent yet");

    online();
    await send();
    expect(await status()).toContain("everything is sent");
    expect(recordPhase(repo, "2").tasks[0]?.doneBySession).toEqual({ host: hostname(), ref: legacyClaudeRef(ENV.CLAUDE_CODE_SESSION_ID) });
    expect(recordPhase(repo, "2").tasks.slice(0, 2)).toEqual([
      expect.objectContaining({ id: "2.3", done: true, evidence: `${first} on origin/${BRANCH}` }),
      expect.objectContaining({ id: "2.4", done: true, evidence: `${second} on origin/${BRANCH}` }),
    ]);
    expect(recordPhase(repo, "2").tasks[0]?.unpushed).toBeUndefined();
    expect(repo.git("--git-dir", repo.origin, "rev-parse", `refs/heads/${BRANCH}`)).toBe(second);
  }, REAL_GIT_MS);

  test("pushing the branch alone leaves the tick waiting", async () => {
    offline();
    work("branch-only");
    await tick("3.1");
    online();
    tree.git("push", "-q", "origin", BRANCH);
    expect(JSON.parse(close()).verdict).toMatchObject({ kind: "blocked", open: expect.arrayContaining([expect.objectContaining({ code: "pending-board" })]) });
    expect(recordPhase(repo, "3").tasks[0]?.done).toBe(false);
    await send();
    expect(JSON.parse(close()).verdict).toMatchObject({ where: { kind: "pr" } });
    expect(recordPhase(repo, "3").tasks[0]?.done).toBe(true);
  }, REAL_GIT_MS);

  test("a tick whose commit left the branch is given back", async () => {
    offline();
    const dropped = work("dropped");
    await tick("2.5");
    tree.git("reset", "-q", "--hard", "HEAD~1");
    online();
    work("instead");
    tree.git("push", "-q", "origin", BRANCH);

    await send();
    expect(await status()).toContain(`Your tick on alpha 2.5 (text five) was not kept: ${dropped.slice(0, 7)} is no longer on ${BRANCH}. Tick it again on the new commit.`);
    expect(JSON.parse(close()).verdict).toMatchObject({ where: { kind: "pr" } });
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
    const expected = complete ? { kind: "safe", open: [expect.objectContaining({ code: "pr-not-opened" })] } : { kind: "safe", where: { kind: "unopened", opensAfter: ["1"] } };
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
    expect(close(failed)).toMatchObject({ kind: "blocked", open: expect.arrayContaining([expect.objectContaining({ code: "unreadable" })]) });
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
    expect(close(racing)).toMatchObject({ kind: "blocked" });
    expect(close()).toMatchObject({ kind: "safe", open: [expect.objectContaining({ code: "pr-not-opened" })] });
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
      expect(close(editing)).toMatchObject({ kind: "blocked", open: expect.arrayContaining([expect.objectContaining({ code: "dirty-docs" })]) });
    } finally {
      reader.git("restore", "--", file);
    }
  }, REAL_GIT_MS);

  test("a hand-off note stays here through close and lands once", async () => {
    repo.git("--git-dir", repo.origin, "update-ref", RECORD_REF, open);
    const file = join(repo.root, "handoff.md");
    const note = (text: string) => {
      writeFileSync(file, text);
      return phaseCommand(reader.dir, ["note", "alpha", "1", "--file", file], phaseDeps({ runner: isolatedRunner, env: ENV, now: () => NOW }));
    };
    await roundFor(reader.dir, new Date());
    expect(await note("Earlier note")).toContain("hand-off note on the board");
    const before = remoteTip();
    renameSync(repo.origin, repo.origin + ".away");
    await note("Resume from here");
    renameSync(repo.origin + ".away", repo.origin);
    expect(close()).toMatchObject({ kind: "blocked", open: expect.arrayContaining([expect.objectContaining({ code: "pending-board" })]) });
    expect(remoteTip()).toBe(before);
    expect(recordPhase(repo, "1").handoff?.note).toBe("Earlier note");

    await sendHere({ commonDir: join(reader.dir, ".git") }, isolatedRunner, aMinuteLater);
    const sent = remoteTip();
    expect(sent).not.toBe(before);
    expect(recordPhase(repo, "1").handoff).toMatchObject({ by: ENV.CLAUDE_CODE_SESSION_ID, note: "Resume from here" });
    expect(close()).toMatchObject({ kind: "safe", where: { kind: "unopened", opensAfter: ["1"] } });
    await sendHere({ commonDir: join(reader.dir, ".git") }, isolatedRunner, aMinuteLater);
    expect(remoteTip()).toBe(sent);
    expect(reader.git("status", "--porcelain")).toBe("");
  }, REAL_GIT_MS);
});
