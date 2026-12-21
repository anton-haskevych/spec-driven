import { expect } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { changeIfUnchanged } from "../claims/atomic-file";
import { claimFile, attemptClaim } from "../claims/store";
import { deleteClaim, pushClaim } from "../claims/remote";
import { claimRef } from "../claims/remote-payload";
import { gitAt, stateDirIn } from "../core/git";
import type { Runner } from "../core/run";
import { ownsExecutionClaim, recoverableClaim, releaseStoppedClaim } from "../crew/claim-recovery";
import type { OwnedWorker } from "../crew/worker-ownership";
import { unwrap } from "./crew-tick-fixture";

export function claimRaces(worker: OwnedWorker, runner: Runner) {
  const { reservation: r } = worker.handle;
  const git = gitAt(r.cwd, runner);
  const dir = stateDirIn(r.repository, "claims");
  const file = claimFile(dir, r.target.spec, r.target.id);
  const bytes = readFileSync(file, "utf8");
  const claim = JSON.parse(bytes);
  const head = unwrap(git.out(["rev-parse", "HEAD"]));
  const id = recoverableClaim(git, worker, head);
  if (!id) throw Error("missing acquisition");
  expect(ownsExecutionClaim(git, worker, head)).toBe(id);
  const ref = claimRef(r.target.spec, r.target.id);
  const remote = () => unwrap(git.out(["ls-remote", "origin", ref])).split("\t")[0]!;
  const original = remote();
  const holder = { user: "spec-tests", host: "fixture" };
  const sibling = { ...claim, phase: "8b", sessionId: "other-worker", workspace: r.cwd + "-b" };
  expect(attemptClaim(dir, sibling, () => false).outcome.kind).toBe("taken");
  const mirror = pushClaim(git, { claim: sibling, holder }, { kind: "absent" });
  if (mirror.kind !== "pushed") throw Error("missing 8b");
  const replacement = { ...claim, claimedAt: "2026-12-01T10:00:00.000Z" };
  const changed = gitAt(r.cwd, { run(argv, options) {
    if (argv[1] === "remote" && argv[2] === "get-url") return { code: 0, stdout: "git@host:changed\n", stderr: "" };
    return runner.run(argv, options);
  } });
  expect(releaseStoppedClaim(changed, worker, head, id, () => true)).toBeFalse();
  expect(remote()).toBe(original);
  const racing = gitAt(r.cwd, { run(argv, options) {
    if (argv[1] === "push") {
      const next = pushClaim(git, { claim: replacement, holder }, { kind: "at", sha: original });
      if (next.kind !== "pushed") throw Error("race failed");
    }
    return runner.run(argv, options);
  } });
  expect(releaseStoppedClaim(racing, worker, head, id, () => true)).toBeFalse();
  const replaced = remote();
  expect(replaced).toHaveLength(40);
  expect(replaced).not.toBe(original);
  expect(readFileSync(file, "utf8")).toBe(bytes);
  unwrap(git.out(["push", "--force-with-lease=" + ref + ":" + replaced, "origin", original + ":" + ref]));
  interrupt(worker, runner, head, id, file, bytes, JSON.stringify(replacement));
  expect(remote()).toBe("");
  expect(ownsExecutionClaim(git, worker, head)).toBeUndefined();
  return () => {
    expect(existsSync(file)).toBeFalse();
    expect(remote()).toBe("");
    expect(readFileSync(claimFile(dir, sibling.spec, "8b"), "utf8")).toBe(JSON.stringify(sibling));
    const other = claimRef(sibling.spec, "8b");
    expect(unwrap(git.out(["ls-remote", "origin", other]))).toBe(mirror.sha + "\t" + other);
    expect(deleteClaim(git, sibling.spec, "8b", mirror.sha).kind).toBe("pushed");
    expect(changeIfUnchanged(claimFile(dir, sibling.spec, "8b"), JSON.stringify(sibling))).toBeTrue();
  };
}

function interrupt(worker: OwnedWorker, runner: Runner, head: string, id: string, file: string, before: string, after: string) {
  const { cwd } = worker.handle.reservation;
  const lost = gitAt(cwd, { run(argv, options) {
    const reply = runner.run(argv, options);
    if (argv[1] !== "push" || reply.code) return reply;
    writeFileSync(file, after);
    return { code: 1, stdout: "", stderr: "lost response" };
  } });
  expect(releaseStoppedClaim(lost, worker, head, id, () => true)).toBeFalse();
  expect(readFileSync(file, "utf8")).toBe(after);
  expect(recoverableClaim(lost, worker, head)).toBeUndefined();
  expect(changeIfUnchanged(file, after, before)).toBeTrue();
}
