import { expect } from "bun:test";
import { existsSync, realpathSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { basename, join } from "node:path";
import { claimOriginKey } from "../claims/managed-store";
import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { specDocPath, validateRecordDoc } from "../plan/kinds";
import { fieldPlan } from "../plan/ops/field";
import type { readPlans } from "../plan/read-plans";
import { RECORD_LAYOUT, RECORD_REF } from "../record/layout";
import { listOutbox, outboxDir } from "../record/outbox";
import { gitRecordPort } from "../record/ref";
import { writeRecord } from "../record/write";
import { inspectCandidate } from "../runtime/codex/candidate";
import type { applyFieldRequest, FieldRequest } from "../runtime/codex/field-request";
import { fieldText } from "../runtime/codex/field-request-target";
import { CLAUDE_CODE_SOURCE, sessionDocPath } from "../sessions/session-doc";
import { nativeThread } from "./codex-fixture";
import type { TestRepo, WorkingCopy } from "./git-repo";
import type { checkHostRestart } from "./host-restart-fixture";
import { checkInstalledRestart } from "./installed-restart-fixture";
import { copyCandidateFiles } from "./packaged-entry-fixture";
import { sessionDoc } from "./record-factories";
import { createTree } from "./tree";

type Host = Parameters<typeof checkHostRestart>[0];
type Mode = "standalone" | "registered" | "offline" | "lost";

function fixture(host: Host, isolated: boolean) {
  const { cwd, home, sessionId, bin, replies, codexRoot: root } = host;
  const skill = { type: "skill", name: "spec-driven:spec", path: join(root, "skills/spec/SKILL.md") };
  const text = { type: "text", text: "" };
  const input = { type: "userMessage", id: "input", content: [skill, text] };
  const original = { id: "original", status: "inProgress", items: [input] };
  const thread = { ...nativeThread(sessionId, cwd).thread, status: { type: "active", activeFlags: [] }, threadSource: null, ephemeral: false };
  if (isolated) {
    writeFileSync(join(home, "wrong-version"), "");
    writeFileSync(join(bin, "claude"), "#!/bin/sh\nexit 99\n");
  }
  const tool = join(root, "skills/spec/tools");
  const script = 'const api = await import(process.argv[1]); const catalogs = process.argv[3] ? (await import(process.argv[3])).isolatedCatalogs() : undefined;'
    + 'console.log(JSON.stringify(await (api.runFieldCommand ?? api.runRecordSync)(JSON.parse(process.argv[2]), catalogs)))';
  let command = "";
  const invoke = async (request?: FieldRequest, message?: string) => {
    if (request) {
      original.id = crypto.randomUUID();
      command = fieldText(request);
      text.text = message ?? command;
    }
    const turns = [original];
    replies["thread/read"] = { thread: { ...thread, turns } };
    replies["thread/turns/list"] = { data: turns.map(({ id, status }) => ({ id, status })).reverse(), nextCursor: null };
    const child = Bun.spawn([process.execPath, "-e", script, join(tool, "runtime/codex", command === "record sync" ? "record-sync.ts" : "field-command.ts"),
      JSON.stringify(command.split(" ")), isolated ? join(tool, "tests/managed-invocation-fixture.ts") : ""], {
      cwd, stdout: "pipe", stderr: "pipe", timeout: 60_000, env: {
        HOME: home, TMPDIR: home, PATH: bin + ":" + process.env.PATH, CODEX_THREAD_ID: sessionId,
        GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_ALLOW_PROTOCOL: "file",
        GIT_AUTHOR_NAME: "spec-tests", GIT_AUTHOR_EMAIL: "fixture@example.com",
        GIT_COMMITTER_NAME: "spec-tests", GIT_COMMITTER_EMAIL: "fixture@example.com",
      },
    });
    const [out, errors, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
    expect(code, errors + out).toBe(0);
    expect(existsSync(join(cwd, ".git/spec-board/workspace.lock"))).toBeFalse();
    const result: Awaited<ReturnType<typeof applyFieldRequest>> = JSON.parse(out);
    return result;
  };
  return { invoke };
}

function network(bin: string) {
  const git = Bun.which("git");
  if (!git) throw Error("missing git");
  const mode = join(bin, "network");
  const count = join(bin, "pushes");
  writeFileSync(join(bin, "git"), [
    "#!/bin/sh", "for last do :; done",
    'mode=$(cat "' + mode + '")',
    'case "$mode:$1" in initial:ls-remote|initial:fetch) exit 1 ;; esac',
    'case "$1:$last" in push:*:' + RECORD_REF + ')',
    '  echo "$last" >> "' + count + '"',
    '  echo ready > "' + mode + '"',
    '  if test "$mode" = offline; then exit 1; fi',
    '  if test "$mode" = lost; then "' + git + '" "$@" >/dev/null 2>&1 || exit 2; echo lost >&2; exit 1; fi',
    '  ;; esac', 'exec "' + git + '" "$@"',
  ].join("\n"), { mode: 0o755 });
  writeFileSync(mode, "ready");
  return { count, set: (value: string) => writeFileSync(mode, value) };
}

async function setup(repo: TestRepo, peer: WorkingCopy, runner: Runner, host: Host) {
  const { cwd, home, sessionId, bin } = host;
  const spec = "alpha";
  const path = specDocPath(spec);
  const own = { source: LOCAL_CODEX, id: sessionId };
  const session = sessionDocPath(own);
  const common = join(cwd, ".git");
  const dir = outboxDir(common);
  const sources = [CLAUDE_CODE_SOURCE, LOCAL_CODEX];
  const queue = () => listOutbox(dir, sources);
  const remote = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
  const tip = () => remote("rev-parse", RECORD_REF);
  const peerGit = gitAt(peer.dir, runner);
  const port = gitRecordPort(peerGit);
  if (!port) throw Error("missing origin");
  const otherHost: typeof readPlans = (await import(join(home, "claude-package/skills/spec/tools/plan/read-plans.ts"))).readPlans;
  const read = () => {
    const plans = otherHost(peerGit, { fetch: true, now: new Date(), sources });
    if (plans.record.kind !== "read" || !plans.record.live) throw Error("missing live record");
    expect(plans.record.view.tip).toEqual({ kind: "at", sha: tip() });
    expect(plans.record.view.version(path)).toBe(remote("rev-parse", RECORD_REF + ":" + path));
    return plans.record.view;
  };
  const advance = async () => {
    const result = await writeRecord(port, fieldPlan({ spec, key: "status", value: "paused", expected: "active" }), { validate: validateRecordDoc });
    if (result.kind !== "landed") throw Error(result.kind);
    return result.tip;
  };
  const register = async (ref: Parameters<typeof sessionDocPath>[0] = own) => {
    const doc = sessionDoc({ host: hostname(), who: "spec-tests", ref, spec, tree: basename(cwd), branch: "main", planVersion: 1 });
    const result = await writeRecord(port, () => ({ ops: [{ op: "create", path: sessionDocPath(ref), doc }] }), { validate: validateRecordDoc });
    if (result.kind !== "landed") throw Error(result.kind);
  };
  return { queue, dir, read, remote, tip, advance, register, own, path, session, ...network(bin) };
}

type Scenario = Awaited<ReturnType<typeof setup>> & ReturnType<typeof fixture>;
export async function fieldFixture(repo: TestRepo, runner: Runner, mode: Mode, check: (f: Scenario) => Promise<void>) {
  return fieldHostFixture(repo, runner, async (session, host) => {
    if (mode === "registered") await session.register();
    await check({ ...session, ...fixture(host, mode === "offline") });
  });
}

export async function fieldHostFixture(repo: TestRepo, runner: Runner,
  check: (session: Awaited<ReturnType<typeof setup>>, host: Host) => Promise<void>) {
  const tree = createTree("field-");
  try {
    const home = realpathSync(tree.root);
    const root = join(home, "codex-package");
    copyCandidateFiles(root);
    const assets = inspectCandidate(root);
    const git = gitAt(repo.dir, runner);
    const port = gitRecordPort(git);
    const origin = claimOriginKey(git);
    if (!assets.ok || !port || !origin.ok || !origin.value) throw Error("missing fixture");
    const upgraded = await writeRecord(port, () => ({ ops: [{ op: "update", path: specDocPath("alpha"),
      patch: { layout: RECORD_LAYOUT, status: "active" } }] }), { validate: validateRecordDoc });
    if (upgraded.kind !== "landed") throw Error(upgraded.kind);
    const { version, revision } = assets.value;
    const installations = [
      { source: CLAUDE_CODE_SOURCE, candidate: { root: join(home, "claude-package"), version, revision } },
      { source: LOCAL_CODEX, candidate: { root, version, revision } },
    ];
    const generation = crypto.randomUUID();
    const floor = JSON.stringify({ schemaVersion: 1, generation, installations, originKey: origin.value });
    repo.write(".git/spec-board/writer-floor.json", floor);
    const peer = repo.clone("observer");
    await checkInstalledRestart(repo, home, assets.value, async host => {
      const session = await setup(repo, peer, runner, host);
      const main = session.remote("rev-parse", "main");
      await check(session, host);
      expect(session.remote("rev-parse", "main")).toBe(main);
      expect(repo.git("status", "--porcelain")).toBe("");
    });
  } finally { tree.cleanup(); }
}
