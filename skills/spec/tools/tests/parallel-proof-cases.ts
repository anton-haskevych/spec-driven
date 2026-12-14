import { expect } from "bun:test";
import { readdirSync, realpathSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isRecord } from "../core/frontmatter";
import { gitAt } from "../core/git";
import { parseJson } from "../core/json";
import type { Runner } from "../core/run";
import { phaseDocPath, specDocPath } from "../plan/kinds";
import { planChangedLine, planShapeOf } from "../plan/plan-diff";
import { readWritablePlan } from "../plan/state-source";
import { RECORD_REF } from "../record/layout";
import { gitRecordPort } from "../record/ref";
import { readRecordSnapshot } from "../record/view";
import type { TestRepo } from "./git-repo";
import { joinedTarget } from "./installed-joined-target";

export function parallelSeedChecks(repo: TestRepo, runner: Runner) {
  const parent = realpathSync(repo.root);
  const script = join(import.meta.dir, "fixtures", "parallel-proof.ts");
  const env = { PATH: process.env.PATH, TMPDIR: parent, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1",
    GIT_ALLOW_PROTOCOL: "file", PROOF_PARALLEL: "1" };
  const invoke = (args: string[], denied = false, flags = env) => {
    const child = Bun.spawnSync([process.execPath, script, ...args], { env: flags, cwd: parent, timeout: 30_000 });
    const output = child.stdout.toString();
    expect(child.exitCode, output + child.stderr).toBe(denied ? 1 : 0);
    if (denied) { expect(output).toBe(""); return {}; }
    const result = parseJson(output);
    if (!isRecord(result)) throw Error("no parallel setup");
    return result;
  };
  invoke(["seed", parent], true);
  invoke(["seed"], true, { ...env, GIT_ALLOW_PROTOCOL: "https" });
  const { root, pilot, peer, origin, main, tip } = invoke(["seed"]);
  if (typeof root !== "string" || typeof pilot !== "string" || typeof peer !== "string" || typeof origin !== "string"
    || typeof main !== "string" || typeof tip !== "string") throw Error("missing fixture scope");
  expect(root).toStartWith(parent + "/spec-driven-parallel-");
  const git = (dir: string, ...args: string[]) => repo.git("-C", dir, ...args);
  for (const [cwd, phase, branch] of [[pilot, "1", "feat/alpha"], [peer, "2", "feat/alpha-pr-b"]] as const) {
    expect(git(cwd, "branch", "--show-current")).toBe(branch);
    expect(git(cwd, "rev-parse", "HEAD")).toBe(main);
    expect(git(cwd, "rev-parse", "--path-format=absolute", "--git-common-dir")).toBe(join(cwd, ".git"));
    expect(git(cwd, "remote", "get-url", "origin")).toBe(origin);
    expect(joinedTarget({ cwd, origin }, { spec: "alpha", phase })).toMatchObject({ tip, planVersion: 1 });
    expect(readdirSync(join(cwd, ".git"))).not.toContain("spec-board");
  }
  const refs = () => git(origin, "show-ref");
  const prior = refs();
  const advance = ["advance", root];
  const flag = join(root, ".spec-driven-parallel-proof");
  renameSync(flag, flag + ".old");
  invoke(advance, true);
  renameSync(flag + ".old", flag);
  expect(refs()).toBe(prior);
  const dirty = join(pilot, "preexisting");
  writeFileSync(dirty, "preserve");
  invoke(advance, true);
  unlinkSync(dirty);
  git(peer, "remote", "add", "extra", repo.origin);
  invoke(advance, true);
  git(peer, "remote", "remove", "extra");
  expect(refs()).toBe(prior);
  git(origin, "update-ref", "refs/fixtures/moved", main);
  const moved = refs();
  invoke(advance, true);
  expect(refs()).toBe(moved);
  git(origin, "update-ref", "-d", "refs/fixtures/moved", main);
  const changed = invoke(advance);
  const fresh = git(origin, "rev-parse", RECORD_REF);
  expect(changed).toMatchObject({ fixture: "phase-title", previous: tip, tip: fresh, version: 2 });
  expect(refs()).toBe(prior.replace(tip, fresh));
  expect(git(origin, "log", "-1", "--format=%s", fresh)).toContain("QA fixture only");
  expect(git(origin, "diff", "--name-only", tip, fresh)).toBe([phaseDocPath("alpha", "2"), specDocPath("alpha")].join("\n"));
  const port = gitRecordPort(gitAt(join(root, "work"), runner));
  if (!port) throw Error("missing fixture board");
  const shape = (sha: string) => {
    const read = readRecordSnapshot(port, sha);
    const plan = read.ok && readWritablePlan(read.value, "alpha");
    if (!plan) throw Error("missing fixture plan");
    return planShapeOf(plan);
  };
  expect(planChangedLine(shape(tip), shape(fresh))).toBe("Plan changed since this session loaded it (v1 → v2): plan edited");
  const after = joinedTarget({ cwd: peer, origin }, { spec: "alpha", phase: "2" });
  expect(after).toMatchObject({ tip: fresh, planVersion: 2, tasks: [{ id: "2.1", done: false }, { id: "2.2", done: false }] });
  invoke(advance, true);
  expect(refs()).toBe(prior.replace(tip, fresh));
}
