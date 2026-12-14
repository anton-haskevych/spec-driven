import assert from "node:assert/strict";
import { readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { cardDocPath, sourceDocPath } from "../../cards/paths";
import { claimOriginKey } from "../../claims/managed-store";
import { managedBoard } from "../../commands/managed-board";
import { specPaths } from "../../commands/record-export";
import { managedJoin } from "../../commands/managed-join";
import { managedTidy } from "../../commands/managed-tidy";
import { gitAt } from "../../core/git";
import type { AsyncRunner, Runner } from "../../core/run";
import { validateRecordDoc } from "../../plan/kinds";
import { readPlansAt } from "../../plan/read-plans";
import { RECORD_REF } from "../../record/layout";
import { gitRecordPort } from "../../record/ref";
import { openRecordView } from "../../record/view";
import { writeRecord } from "../../record/write";
import { runBoardAction } from "../../runtime/codex/board-action";
import { isolatedAsyncRunner, isolatedRunner, type TestRepo } from "../git-repo";
import { conversation } from "./join-conversation";
import { specFiles } from "../join-fixtures";
import { cardDoc, sourceDoc } from "../record-factories";
import { claimant, claudeSource, runtimeSession } from "../runtime-claim-factories";

export const spec = "alpha";
export const folder = "docs/specs/alpha/";
export const progress = folder + "progress.md";
export const allowed = { ok: true, value: true } as const;
export const denied = { ok: false, reason: "wrong scope" } as const;
export const approve = (expected: object) => (actual: object) => isDeepStrictEqual(actual, expected) ? allowed : denied;
const now = () => new Date("2026-12-12T12:00:00Z");

function recording() {
  const unexpected: string[][] = [];
  const guard = (args: readonly string[]) => {
    if (args[0] !== "git") unexpected.push([...args]);
    assert.equal(args[0], "git");
  };
  const runner: Runner = { run(args, options) { guard(args); return isolatedRunner.run(args, options); } };
  const asyncRunner: AsyncRunner = { run(args, options) { guard(args); return isolatedAsyncRunner.run(args, options); } };
  return { runner, asyncRunner, unexpected };
}

export function project(repo: TestRepo) {
  const cwd = realpathSync(repo.dir);
  const { runner, asyncRunner, unexpected } = recording();
  const git = gitAt(cwd, runner);
  const origin = claimOriginKey(git);
  assert(origin.ok && origin.value);
  const originKey = origin.value;
  const generation = crypto.randomUUID();
  const root = realpathSync(join(import.meta.dir, "../../../../.."));
  const candidate = { root, version: "test", revision: "sha256:" + "a".repeat(64) };
  const own = claimant;
  const installations = [{ source: claudeSource, candidate: { ...candidate, root: join(repo.root, "other") } },
    { source: own.source, candidate }];
  repo.write(".git/spec-board/writer-floor.json", JSON.stringify({ schemaVersion: 1, generation, installations, originKey }));
  const deps = {
    runner, asyncRunner, installations, own, env: { CODEX_THREAD_ID: own.id }, now,
    inspectCandidate: (root: string) => ({ ok: true, value: { ...candidate, root } } as const),
    refreshSessions: async () => ({ ok: true as const, value: {
      sessions: [runtimeSession(own, { cwd })],
      coverage: installations.map(({ source }) => ({ source, state: "complete" as const })),
    } }),
  };
  const port = gitRecordPort(git);
  assert(port && port.fetchTip().kind === "absent");
  const remote = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
  const tip = () => remote("rev-parse", RECORD_REF);
  const read = (file: string) => readFileSync(join(cwd, file), "utf8");
  const plans = () => readPlansAt(cwd, deps, now());
  const scope = (request: object) => approve({ ...request, projectDir: cwd, own });
  return { repo, git, port, remote, tip, read, plans, scope, cwd, generation, originKey, deps, unexpected };
}

export type Project = ReturnType<typeof project>;

export async function joinFiles(p: Project) {
  const { repo, cwd, generation, originKey, port, remote, deps } = p;
  repo.write("docs/specs/_playbook/settings.md", "---\ndocs: main\nboard:\n  record: on\n---\n");
  repo.write(folder + "CLAUDE.md", "---\nstatus: active\n---\n# Alpha\n");
  for (const [path, text] of specFiles([
    { id: "1", done: true, tasks: [["Prove it — `abcdef1`", true]] },
    { id: "2", edges: "needs: [1]", tasks: ["Review it"] },
  ])) repo.write(folder + path, text);
  repo.commitAll("File plan with progress");
  repo.git("push", "-q", "origin", "main");
  const seeded = await writeRecord(port, () => ({ ops: [
    { op: "create", path: cardDocPath("c96"), doc: cardDoc() },
    { op: "create", path: sourceDocPath("c96", "a"), doc: sourceDoc() },
  ] }), { validate: validateRecordDoc });
  assert.equal(seeded.kind, "landed");
  const base = { spec, generation, originKey, defaultBranch: "main" };
  const request = { ...base, action: "join", main: remote("rev-parse", "main") } as const;
  const joined = await managedJoin(cwd, request, { ...deps, authorize: p.scope(request) });
  assert(joined.ok, JSON.stringify(joined));
  const { sha, main } = joined.value;
  const tidy = { ...base, action: "join-tidy", banner: main, main, recordSha: sha } as const;
  const tidied = await managedTidy(cwd, tidy, { ...deps, authorize: p.scope(tidy) });
  assert(tidied.ok && tidied.value.kind === "tidied", JSON.stringify(tidied));
  repo.git("fetch", "-q", "origin", "main");
  repo.git("merge", "--ff-only", "origin/main");
  assert.match(p.read(progress), /Read it by hand/);
  return { initial: seeded.tip, joined: sha, main: tidied.value.main, original: request.main };
}

export async function publishSnapshot(p: Project) {
  const { repo, cwd, deps, generation, tip } = p;
  const { initial, joined } = await joinFiles(p);
  const staleExport = conversation(p, ["record", "export", spec]);
  await staleExport.ask();
  const edit = ["update", spec, "edit", "2.1", "Review the proof", "--from", "2"];
  const changed = await runBoardAction(edit, { cwd, generation, expectedTip: joined },
    async scope => scope.planVersion === 1 && scope.previousText === "Review it" ? allowed : denied, deps);
  assert(changed.ok, JSON.stringify(changed));
  assert.equal(p.plans().joined(spec)?.spec.planVersion, 2);
  const answer = "Yes, export this snapshot";
  assert.equal((await staleExport.reply(answer)).ok, false);
  const entry = conversation(p, ["record", "export", spec]);
  const prompt = await entry.ask();
  assert.match(prompt, /Review the proof/);
  assert.match(prompt, /Plan version 2/);
  const exported = await entry.reply(answer);
  assert(exported.ok && exported.value.kind === "exported", JSON.stringify(exported));
  assert.equal((await entry.reply(answer)).ok, false);
  assert.match(p.read(progress), /On the board/);
  assert.match(p.read(progress), /\[x\] Phase 1/);
  repo.commitAll("Publish the reviewed snapshot, still frozen");
  repo.git("push", "-q", "origin", "main");
  const ended = await managedBoard(cwd, { action: "end", generation }, deps);
  assert(ended.ok, JSON.stringify(ended));
  const sha = tip();
  const view = openRecordView(p.port, { kind: "at", sha });
  assert(view.ok);
  return { initial, scope: { tip: sha, remove: specPaths(view.value, spec) } };
}
