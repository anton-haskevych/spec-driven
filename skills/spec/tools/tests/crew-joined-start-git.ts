import { startChecks } from "./crew-joined-start-checks";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { readFileSync, realpathSync, rmSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { boardChecks, boardFiles, boardTrees } from "./crew-board-git";
import { unattendedChecks } from "./crew-unattended-git";
import { heldChecks } from "./crew-joined-held-git";
import { laneCycle } from "./crew-joined-lane-git";
import { joinedPorts } from "./crew-joined-ports";
import { claimOriginKey } from "../claims/managed-store";
import { gitAt } from "../core/git";
import type { AsyncRunner, Runner } from "../core/run";
import { reservationDocument } from "../crew/reservations-document";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { notOpenedPrDoc } from "../plan/docs/pr-doc";
import { prDocPath } from "../plan/kinds";
import { SETTINGS_FILE } from "../playbook/settings";
import { META_PATH, RECORD_LAYOUT, RECORD_REF, RECORD_TRACKING_REF } from "../record/layout";
import { serializeDoc } from "../record/document";
import { gitRecordPort } from "../record/ref";
import { inspectCandidate } from "../runtime/codex/candidate";
import { runCodexCommand } from "../codex";
import { concurrencyChecks } from "./crew-joined-concurrency-git";
import { installedChecks } from "./crew-packaged-git";
import { exclusive, exclusiveChecks } from "./crew-exclusive-git";
import { nativeChecks } from "./crew-native-git";
import { refillChecks } from "./crew-joined-refill-git";
import { joinedSocket } from "./crew-joined-socket";
import { unwrap } from "./crew-tick-fixture";
import type { TestRepo, WorkingCopy } from "./git-repo";
import { pairedFixture } from "./paired-board-remote";
import { joinedDocs, phaseDoc } from "./record-factories";
import { runtimeSession } from "./runtime-claim-factories";
import { joinedFiles } from "./tree";
let isolatedRunner: Runner, isolatedAsyncRunner: AsyncRunner;
let repo: TestRepo, socket: ReturnType<typeof joinedSocket>;
const assets = unwrap(inspectCandidate(realpathSync(join(import.meta.dir, "../../../.."))));
const own = { source: LOCAL_CODEX, id: "controller" };
const holder = { host: hostname(), user: "spec-tests" };
const usual = [phaseDoc({ pr: "A" }), phaseDoc({ id: "2", pr: "B" }), phaseDoc({ id: "3", pr: "A", needs: ["1"] }),
  phaseDoc({ id: "4", pr: "B", needs: ["2"] })];
let phases = usual;
const workers = new Map<string, WorkingCopy>();
function setUp(create: (prefix: string) => TestRepo, board: boolean, auto: boolean, mode: string) {
  const lanes = mode === "lanes" || mode === "refill" || mode === "terminal" || mode === "installed";
  phases = lanes ? [phaseDoc({ pr: "A" }), phaseDoc({ id: "2", pr: mode === "lanes" ? "B" : "A", needs: ["1"] })] : usual;
  repo = create("joined-start-");
  if (lanes) repo.git("remote", "set-url", "origin", realpathSync(repo.origin));
  joinedFiles(repo, phases);
  if (mode === "installed") {
    repo.write("AGENTS.md", "Use the assigned worker gate.\n");
    repo.write("CLAUDE.md", "Only edit the assigned files.\n");
    repo.write(".gitattributes", "docs/specs/**/INDEX.md merge=union\n");
    repo.write("docs/specs/alpha/design.md", "# Design\nCount each input exactly once.\n");
    repo.write("docs/specs/alpha/technical.md", "# Implementation\nNo dependencies beyond Bun.\n");
    repo.write("docs/specs/alpha/code-map.md", "# Map\nUse a matching root test module.\n");
  }
  if (board) boardFiles(repo);
  repo.write("docs/specs/alpha/reviews/trial.md", "# Trial review\n");
  const policy = auto ? "auto\n  merge: squash\ndeploy:\n  paths: [infra/**]\n  gate: publish" : "hold-for-review";
  const gates = lanes ? "crew:\n  workers: 1\ngates:\n  per-commit: unit\n" : "";
  if (lanes) repo.write("docs/specs/_playbook/gates.md", "## unit\n- [ ] " + (mode === "installed" ? "bun test passes" : "Test phase changes") + "\n");
  repo.write(SETTINGS_FILE, "---\ndocs: main\nboard:\n  record: on\npr:\n  ship: " + policy + "\n" + gates + "---\n");
  repo.commitAll("Joined project");
  repo.git("push", "-q", "origin", "main");
  if (board) boardTrees(repo);
  workers.clear();
  for (const id of mode === "refill" || mode === "terminal" || mode === "installed" ? ["a"] : ["a", "b"]) {
    const copy = repo.addWorktree("alpha-" + id, "feat/alpha-pr-" + id);
    if (auto) copy.write("infra/" + id, "fixture");
    if (mode !== "refill" && mode !== "terminal" && mode !== "installed") copy.commitAll("Keep lane " + id.toUpperCase());
    workers.set(id, copy);
  }
}

export function joinedStartChecks(create: (prefix: string) => TestRepo, runner: Runner, asyncRunner: AsyncRunner) {
  describe.each(["installed", "terminal", "lanes", "refill", "named", "board", "auto", "census", "exclusive", "exclusive-native", "exclusive-floor", "exclusive-positive", "positive", "native", "lost", "changed", "replaced"] as const)("joined crew command %s", mode => {
    const board = mode === "board";
    const protocol = process.env.GIT_ALLOW_PROTOCOL;
    beforeAll(() => {
      process.env.GIT_ALLOW_PROTOCOL = "file";
      isolatedRunner = runner;
      isolatedAsyncRunner = asyncRunner;
      setUp(create, board, mode === "auto", mode);
    });
    afterAll(() => {
      repo?.cleanup();
      if (protocol === undefined) delete process.env.GIT_ALLOW_PROTOCOL;
      else process.env.GIT_ALLOW_PROTOCOL = protocol;
    });
    beforeEach(() => {
      repo.git("--git-dir", repo.origin, "update-ref", "-d", RECORD_REF);
      repo.git("update-ref", "-d", RECORD_TRACKING_REF);
      rmSync(join(repo.dir, ".git/spec-board"), { recursive: true, force: true });
      socket = joinedSocket(realpathSync(repo.root), realpathSync(repo.dir), assets);
    });
    afterEach(() => {
      socket.stop();
      repo.git("--git-dir", repo.origin, "update-ref", "-d", "refs/heads/feat/alpha");
      expect(socket.unexpected).toEqual([]);
    });
    if (mode === "terminal") return test("exclusive lane verifies both closes before retiring", () =>
      laneCycle(exclusive({ repo, workers, socket, phases, assets, runner, asyncRunner }, true, true)), 600000);
    if (mode === "installed") return installedChecks(() => ({ repo, workers, socket, phases, assets, runner, asyncRunner }));
    if (mode === "lanes" || mode === "refill") return test("one request follows two dependent phases through verified close " + mode, () =>
      laneCycle({ ...fixture(false, false, true), repo, socket, workers }), 600_000);
    if (mode === "census" || mode === "exclusive" || mode === "exclusive-native" || mode === "exclusive-floor" || mode === "exclusive-positive")
      return exclusiveChecks(mode, () => ({ repo, workers, socket, phases, assets, runner, asyncRunner }));
    if (mode === "auto") return unattendedChecks(() => ({ ...fixture(), socket, repo, workers }));
    if (board) return boardChecks(() => ({ ...fixture(), socket, repo, workers }));
    if (mode !== "named") return nativeChecks(mode, () => ({ ...fixture(), socket, repo, workers }), runner);
    heldChecks(() => ({ ...fixture(), socket, repo, workers }));
    startChecks((a, b) => ({ ...fixture(a, b), repo, socket, workers }));
    concurrencyChecks(() => ({ ...fixture(false, false, true), socket, repo, workers }));
    refillChecks(() => ({ ...fixture(), socket, repo, workers }));
  });
}
function project(alias: boolean, files: boolean, lanes: boolean) {
  const hooks = { beforePush: undefined as (() => void) | undefined };
  const runner: Runner = { run(args, opts) {
    if (lanes && args.length === 3 && args[0] === process.execPath && args[1] === "test" && args[2] === "./src"
      && [...workers.values()].some(copy => realpathSync(copy.dir) === opts?.cwd)) return isolatedRunner.run(args, opts);
    if (args[0] !== "git") throw Error("unexpected external call");
    if (args[1] === "push" && hooks.beforePush) {
      const move = hooks.beforePush;
      delete hooks.beforePush;
      move();
    }
    return isolatedRunner.run(args, opts);
  } };
  const pair = pairedFixture(repo, runner, own.id);
  const { common, cwd, activity, snapshot, generation, installations } = pair;
  if (alias) {
    activity.selected = pair.overseer;
    socket.state.skill = socket.skills[1]!;
    socket.state.request = "alpha";
  }
  const { selection, deps } = pair.writer("codex");
  pair.claudeProcesses.clear();
  const self = runtimeSession(own, { cwd, status: "busy" });
  snapshot.sessions = [self];
  const git = gitAt(cwd, runner);
  const port = gitRecordPort(git)!;
  const originKey = unwrap(claimOriginKey(git));
  repo.write(".git/spec-board/writer-floor.json", JSON.stringify({ schemaVersion: 1, generation, installations, originKey }));
  function publish(docs: Record<string, object>) {
    const tip = port.fetchTip();
    if (tip.kind !== "at" && tip.kind !== "absent") throw Error("unavailable fixture");
    const sha = unwrap(port.commit(tip, Object.entries(docs).map(([path, doc]) => ({ path, text: serializeDoc(doc) })), "Trial"));
    expect(port.push(sha, tip).kind).toBe("pushed");
  }
  const specBranch = lanes ? { cutFrom: repo.git("rev-parse", "main"), shipAlone: [] } : undefined;
  if (lanes) repo.git("push", "-q", "origin", "main:refs/heads/feat/alpha");
  if (!files) publish({ [META_PATH]: { layout: RECORD_LAYOUT },
    ...joinedDocs("alpha", phases, { owner: holder.user, status: "active", layout: RECORD_LAYOUT, specBranch }),
    ...Object.fromEntries((lanes ? [...new Set(phases.map(p => p.pr!)), "default"] : ["A", "B"]).map(g => [prDocPath("alpha", g), notOpenedPrDoc("alpha", g)])) });
  return { runner, pair, selection, deps, self, publish, hooks };
}
export function fixture(alias = false, files = false, lanes = false) {
  const { runner, pair, selection, deps, self, publish, hooks } = project(alias, files, lanes);
  const { common, cwd, snapshot, generation } = pair;
  const { crew, delegation } = joinedPorts({ cwd, common, snapshot, daemon: socket.daemon }, runner, isolatedAsyncRunner);
  crew.writer = { generation, selection, deps: { ...deps, memoryDir: repo.root }, authorize: async scope =>
    scope.selectionId === pair.activity.codex && scope.operation.generation === generation
      && scope.own.id === own.id && scope.cwd === cwd && scope.common === common
      && scope.operation.spec === (socket.state.request === "oversee-crew" ? null : "alpha")
      ? { ok: true, value: true } : { ok: false, reason: "writer refused" } };
  function invoke(bound = true, ...command: string[]) {
    const { request, skill } = socket.state;
    const args = ["--request", request, "--skill", skill.path, "--revision", assets.revision, "--legacy-project", cwd];
    if (command.length) args.push("--", ...command);
    return runCodexCommand(args, cwd, {
      crew: bound ? crew : undefined, runner, assets, env: deps.env, now: () => new Date().toISOString(),
      observe: async () => { throw Error("unexpected pilot"); },
    });
  }
  const run = join(common, "spec-board/crew/run-alpha.md"), file = join(common, "spec-board/crew/reservations.json");
  const worker = () => reservationDocument(readFileSync(file, "utf8"), common)?.[0];
  return { invoke, worker, run, file, publish, snapshot, self, hooks, delegation, crew, runner, generation, installations: pair.installations, assets };
}
