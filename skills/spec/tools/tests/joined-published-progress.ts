import { expect } from "bun:test";
import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import { phaseDocPath } from "../plan/kinds";
import { sendPublication } from "../publish/managed-handoff";
import { SETTINGS_FILE } from "../playbook/settings";
import { RECORD_REF } from "../record/layout";
import { serializeDoc } from "../record/document";
import { gitRecordPort } from "../record/ref";
import { openRecordView, viewWith } from "../record/view";
import { joinedHistory, publishedJoinedCode } from "../runtime/codex/shared-handoff-scope";
import type { TestRepo } from "./git-repo";
import { phaseDoc, task } from "./record-factories";
import { claimant } from "./runtime-claim-factories";
import { joinedFixture } from "./shared-handoff";

export function verifyPublishedFeature(repo: TestRepo, runner: Runner) {
  const { target } = joinedFixture(repo, runner);
  const remote = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
  const main = remote("rev-parse", "main");
  const board = remote("rev-parse", RECORD_REF);
  const plan = { kind: "joined", recordHead: board } as const;
  const pushes: string[][] = [];
  const git = gitAt(repo.dir, { run(argv, options) {
    if (argv[1] === "push") pushes.push([...argv]);
    return runner.run(argv, options);
  } });
  repo.write("src/progress.ts", "export const progress = true;\n");
  repo.commitAll("work after pickup");
  const head = repo.git("rev-parse", "HEAD");
  const verify = () => sendPublication(git, target, head, { main }, { main, branch: head, board }, plan);
  expect(verify().ok).toBeFalse();
  expect(publishedJoinedCode(git, target, head)).toBeFalse();
  repo.git("push", "-q", "origin", target.branch);
  const before = remote("show-ref");
  expect(verify().ok).toBeTrue();
  expect(publishedJoinedCode(git, target, head)).toBeTrue();
  const unrelated = repo.git("commit-tree", head + "^{tree}", "-m", "another root");
  expect(publishedJoinedCode(git, { ...target, head: unrelated }, head)).toBeFalse();
  expect(publishedJoinedCode(git, { ...target, branch: "another" }, head)).toBeFalse();
  expect(remote("show-ref")).toBe(before);
  remote("update-ref", "refs/heads/" + target.branch, target.head, head);
  expect(verify().ok).toBeFalse();
  expect(publishedJoinedCode(git, target, head)).toBeFalse();
  const publish = (path: string) => {
    repo.write(path, "protected change\n");
    expect(publishedJoinedCode(git, target, repo.git("rev-parse", "HEAD"))).toBeFalse();
    repo.commitAll("protected change");
    repo.git("push", "-q", "origin", target.branch);
    const published = repo.git("rev-parse", "HEAD");
    expect(publishedJoinedCode(git, target, published)).toBeFalse();
    return published;
  };
  remote("update-ref", "refs/heads/" + target.branch, head, target.head);
  publish("docs/specs/alpha/CLAUDE.md");
  publish(SETTINGS_FILE);
  expect(pushes).toBeEmpty();
}

export function mixedJoinedHistory(repo: TestRepo, runner: Runner) {
  const { target } = joinedFixture(repo, runner, false, [task(), task({ id: "1.2" })]);
  const git = gitAt(repo.dir, runner);
  const port = gitRecordPort(git);
  const tip = port?.fetchTip();
  if (!port || tip?.kind !== "at") throw Error("missing board");
  const pickup = openRecordView(port, tip);
  if (!pickup.ok) throw Error(pickup.reason);
  const registration = { kind: "registered", sha: tip.sha } as const;
  const actor = { own: claimant, holder: { user: "spec-tests", host: "fixture-host" } };
  const doneBySession = { ref: claimant, host: actor.holder.host };
  const commit = (file: string) => {
    repo.write(file, "work " + file + "\n");
    repo.commitAll(file);
    return repo.git("rev-parse", "HEAD");
  };
  const prefix = commit("src/original.ts");
  repo.git("push", "-q", "origin", target.branch);
  const next = commit("src/more.ts");
  const head = commit("tests/more.ts");
  const taskAt = (id: string, sha: string) => task({ id, done: true, doneBySession, doneBy: claimant.id,
    evidence: sha + " on origin/" + target.branch + " · work" });
  const calculate = (local: string, first = prefix, second?: string) => {
    const tasks = [taskAt("1.1", first), second ? taskAt("1.2", second) : task({ id: "1.2" })];
    const view = viewWith(pickup.value, [{ path: phaseDocPath(target.spec, target.phase), text: serializeDoc(phaseDoc({ tasks })) }]);
    return joinedHistory(git, target, local, view, actor, registration);
  };
  expect(calculate(head)).toEqual({ published: prefix,
    commits: [{ sha: next, files: ["src/more.ts"] }, { sha: head, files: ["tests/more.ts"] }] });
  expect(calculate(head, next)).toBeUndefined();
  expect(calculate(head, prefix, next)).toBeUndefined();
  repo.git("push", "-q", "origin", next + ":refs/heads/" + target.branch);
  expect(calculate(head)).toBeUndefined();
  expect(calculate(head, prefix, next)).toEqual({ published: next, commits: [{ sha: head, files: ["tests/more.ts"] }] });
  const protectedTip = commit("docs/specs/other/plan.md");
  expect(calculate(protectedTip, prefix, next)).toBeUndefined();
  const restored = commit("src/safe.ts");
  expect(calculate(restored, prefix, next)).toBeUndefined();
}
