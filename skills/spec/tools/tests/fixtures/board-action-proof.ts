import assert from "node:assert/strict";
import { gitAt } from "../../core/git";
import type { Runner } from "../../core/run";
import { validateRecordDoc } from "../../plan/kinds";
import { RECORD_LAYOUT } from "../../record/layout";
import { gitRecordPort } from "../../record/ref";
import { writeRecord } from "../../record/write";
import { boardActionChecks } from "../board-action-remote";
import { isolatedRunner, repoWithOrigin, type TestRepo } from "../git-repo";
import { joinedDocs, phaseDoc } from "../record-factories";
import { joinedFiles, withSettings } from "../tree";

export async function seedBoardAction(repo: TestRepo, runner: Runner) {
  const phases = [phaseDoc(), phaseDoc({ id: "2" })];
  const port = gitRecordPort(gitAt(repo.dir, runner));
  assert(port && port.fetchTip().kind === "absent", "Use a fresh board");
  withSettings(repo);
  joinedFiles(repo, phases);
  repo.commitAll("Join alpha for the task edit proof");
  repo.git("push", "-q", "origin", "main");
  const main = repo.git("rev-parse", "HEAD");
  const docs = joinedDocs("alpha", phases, { layout: RECORD_LAYOUT, status: "active", joinedFrom: main });
  const written = await writeRecord(port, () => ({
    ops: Object.entries(docs).map(([path, doc]) => ({ op: "create", path, doc })),
  }), { validate: validateRecordDoc });
  assert.equal(written.kind, "landed");
  return { main, tip: written.tip };
}

if (import.meta.main) {
  const env = process.env;
  const allowed = new Set(["GIT_CONFIG_GLOBAL", "GIT_CONFIG_NOSYSTEM", "GIT_ALLOW_PROTOCOL", "GIT_CEILING_DIRECTORIES"]);
  assert(Bun.argv.length === 2 && env.GIT_CONFIG_GLOBAL === "/dev/null" && env.GIT_CONFIG_NOSYSTEM === "1"
    && env.GIT_ALLOW_PROTOCOL === "file" && !Object.keys(env).some(key => key.startsWith("GIT_") && !allowed.has(key)),
    "Run with an isolated Git environment and file-only transport");
  const unexpected: string[][] = [];
  const runner: Runner = { run(argv, options) {
    if (argv[0] !== "git") {
      unexpected.push([...argv]);
      throw Error("Only disposable Git is allowed");
    }
    return isolatedRunner.run(argv, options);
  } };
  const repo = repoWithOrigin("spec-driven-board-action-");
  try {
    const seed = await seedBoardAction(repo, runner);
    const result = await boardActionChecks(repo, runner, seed);
    assert.deepEqual(unexpected, []);
    console.log(JSON.stringify({ ...seed, ...result, unexpected }));
  } finally {
    repo.cleanup();
  }
}
