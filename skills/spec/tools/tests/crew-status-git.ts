import { expect } from "bun:test";
import { mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync, unlinkSync } from "node:fs";
import { hostname } from "node:os";
import { basename, join } from "node:path";
import { gitAt } from "../core/git";
import type { Tip } from "../core/land-on-ref";
import type { Runner } from "../core/run";
import { registerMachine } from "../crew/machine-index";
import type { WorkerHandle } from "../crew/worker-ownership";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { notOpenedPrDoc, prBranch } from "../plan/docs/pr-doc";
import { prDocPath, questionDocPath, specDocPath } from "../plan/kinds";
import { serializeDoc } from "../record/document";
import { META_PATH, RECORD_LAYOUT } from "../record/layout";
import { gitRecordPort } from "../record/ref";
import { inspectCandidate, type CandidateAssets } from "../runtime/codex/candidate";
import { CLAUDE_CODE_SOURCE } from "../sessions/own";
import { sessionDocPath } from "../sessions/session-doc";
import { nativeThread } from "./codex-fixture";
import type { StatusTrial } from "./crew-status-child";
import { unwrap } from "./crew-tick-fixture";
import type { TestRepo } from "./git-repo";
import { installedCommand, installedPath } from "./installed-commands";
import { copyCandidateFiles } from "./packaged-entry-fixture";
import { joinedDocs, phaseDoc, questionDoc, sessionDoc } from "./record-factories";
import { createTree } from "./tree";
const spec = "alpha";
const owner = { session: { source: LOCAL_CODEX, id: "private-controller" }, machine: hostname(), user: "spec-tests" };
const crew = ".git/spec-board/crew/";
const question = "Use the rounded subtotal?";

function controllerSocket(home: string, cwd: string, { root, version }: CandidateAssets) {
  const bin = join(home, "bin");
  mkdirSync(bin);
  const socketPath = join(home, "r.sock");
  installedCommand(bin, "codex", { socketPath, status: "running", cliVersion: "0.177.1", appServerVersion: "0.177.1" });
  const id = "spec-driven@trial";
  const plugin = { id, name: "spec-driven", localVersion: version, installed: true, enabled: true,
    availability: "AVAILABLE", disabledReason: null };
  const skill = { type: "skill", name: "spec-driven:spec", path: join(root, "skills/spec/SKILL.md") };
  const request = { type: "text", text: "status alpha" };
  const turn = { id: "status", status: "inProgress", items: [{ id: "status-user", type: "userMessage", content: [request, skill] }] };
  const thread = { ...nativeThread(owner.session.id, cwd).thread, status: { type: "active", activeFlags: [] }, turns: [turn] };
  const methods: string[] = [];
  const replies = new Map<string, unknown>([
    ["initialize", { codexHome: join(home, ".codex") }], ["initialized", null],
    ["thread/read", { thread }], ["thread/turns/list", { data: [turn], nextCursor: null }],
    ["plugin/installed", { marketplaces: [{ name: "trial", plugins: [plugin] }], marketplaceLoadErrors: [] }],
    ["skills/list", { data: [{ cwd, skills: [{ ...skill, enabled: true, pluginId: id }], errors: [] }] }],
  ]);
  const server = Bun.serve({ unix: socketPath,
    fetch(req, server) { return server.upgrade(req) ? undefined : new Response(null, { status: 400 }); },
    websocket: { message(ws, frame) {
      const { method, id, params } = JSON.parse(String(frame));
      const wrongThread = method?.startsWith("thread/") && params?.threadId !== owner.session.id;
      methods.push(wrongThread ? "unexpected thread" : method);
      if (id !== undefined) ws.send(JSON.stringify({ id, result: replies.get(method) ?? null }));
    } },
  });
  return { request, PATH: installedPath(bin), stop: () => server.stop(true), check() {
    const calls = methods.splice(0);
    expect(calls.filter(method => !replies.has(method))).toEqual([]);
    return calls;
  } };
}

function statusBoard(repo: TestRepo, runner: Runner, revision: string) {
  const cwd = realpathSync.native(repo.dir);
  const repository = join(cwd, ".git");
  const enroll = (repositories: string[]) => unwrap(registerMachine(repository, { runner, verify: () => "reconciled",
    scope: { repositories, machine: owner.machine, configured: [LOCAL_CODEX, CLAUDE_CODE_SOURCE] } }));
  enroll([repository]);
  const expected = { repository, run: spec, spec, generation: "crew-status-trial", runner: owner.user, owner };
  function lane(group: string, slot: number): WorkerHandle {
    const path = realpathSync.native(repo.addWorktree("alpha-" + group, prBranch(spec, group)).dir);
    return { session: { source: LOCAL_CODEX, id: "private-worker-" + slot }, turn: "private-turn-" + slot, reservation: {
      repository, run: spec, generation: expected.generation, launchKey: "private-key-" + slot,
      target: { kind: "execute", spec, id: String(slot) }, slot, machine: owner.machine, user: owner.user,
      source: LOCAL_CODEX, cwd: path, revision,
    } };
  }
  const first = lane("A", 1);
  const second = lane("B", 2);
  const base = repo.git("rev-parse", "HEAD");
  const stamp = { host: owner.machine, who: owner.user, spec, planVersion: 1, lastWriteAt: new Date().toISOString().split(".")[0] + "Z" };
  const controller = sessionDoc({ ...stamp, ref: owner.session, mode: "overseer", branch: "main", tree: basename(cwd) });
  const worker = (handle: WorkerHandle, group: string) => sessionDoc({ ...stamp, ref: handle.session,
    mode: "execute", branch: prBranch(spec, group), tree: basename(handle.reservation.cwd) });
  const port = gitRecordPort(gitAt(cwd, runner))!;
  let tip: Tip = { kind: "absent" };
  function publish(docs: Record<string, object>) {
    const changes = Object.entries(docs).map(([path, doc]) => ({ path, text: serializeDoc(doc) }));
    const sha = unwrap(port.commit(tip, changes, "Status fixture"));
    expect(port.push(sha, tip).kind).toBe("pushed");
    tip = { kind: "at", sha };
  }
  const asker = worker(first, "A");
  const plan = joinedDocs(spec, [phaseDoc({ pr: "A" }), phaseDoc({ id: "2", pr: "B" })], {
    layout: RECORD_LAYOUT, owner: owner.user, status: "active", specBranch: { cutFrom: base, shipAlone: ["B"] },
  });
  publish({
    [META_PATH]: { layout: RECORD_LAYOUT }, ...plan,
    ...Object.fromEntries(["A", "B", "default"].map(group => [prDocPath(spec, group), notOpenedPrDoc(spec, group)])),
    [sessionDocPath(owner.session)]: controller, [sessionDocPath(first.session)]: asker,
    [questionDocPath(spec, "q1")]: { ...questionDoc({ about: "alpha#1", askedBy: first.session.id,
      question, recommend: "private-recommendation" }), askedBySession: { ref: first.session, host: owner.machine } },
  });
  return { enroll, cwd, expected, first, second, publish, controller, asker, sibling: worker(second, "B"), plan: plan[specDocPath(spec)]! };
}
function snapshot(repo: TestRepo) {
  const state = join(repo.dir, ".git/spec-board");
  return [repo.git("show-ref"), repo.git("ls-remote", "origin"), readdirSync(state, { recursive: true }).sort(),
    ...["reservations.json", "run-alpha.md"].map(file => readFileSync(join(state, "crew", file), "utf8"))];
}

interface Check {
  fault?: StatusTrial["fault"];
  args?: string[];
  refusedAfter?: number;
  observed?: number[];
}

function statusReader(repo: TestRepo, home: string, assets: CandidateAssets, board: ReturnType<typeof statusBoard>) {
  const { cwd, expected, first, second } = board;
  const workers = [first];
  const socket = controllerSocket(home, cwd, assets);
  function save(count: number) {
    repo.write(crew + "reservations.json", JSON.stringify({ schemaVersion: 1, workers: workers.map(handle => ({ state: "owned", handle })) }));
    repo.write(crew + "run-alpha.md", [
      "---", "spec: alpha", "runner: " + owner.user, "state: running", "workers: " + count, "babysitters: 0", "---",
      "", "## Launched", "", "## Questions", "", "## Log", "",
    ].join("\n"));
  }
  async function status({ fault, args = [], refusedAfter, observed }: Check = {}) {
    const before = snapshot(repo);
    const trial: StatusTrial = { expected, workers, fault };
    const child = Bun.spawn([process.execPath, join(assets.root, "skills/spec/tools/tests/crew-status-child.ts"), "status", spec, ...args], {
      cwd, stdin: Buffer.from(JSON.stringify(trial)), stdout: "pipe", stderr: "pipe", timeout: 30_000,
      env: { HOME: home, TMPDIR: home, PATH: socket.PATH, CODEX_THREAD_ID: owner.session.id, GIT_ALLOW_PROTOCOL: "file",
        GIT_AUTHOR_NAME: owner.user, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" },
    });
    const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
    const methods = socket.check();
    expect(snapshot(repo)).toEqual(before);
    const ok = refusedAfter === undefined;
    const samples = refusedAfter ?? 2;
    const slots = observed ?? (samples < 2 ? [] : workers.map(w => w.reservation.slot).reverse());
    const trace = JSON.stringify({ samples, distinct: samples, observed: slots, attempts: [] });
    expect(code, err + out).toBe(ok ? 0 : 1);
    expect(err).toBe(trace + "\n" + (ok ? "" : "Verify the current controller, board and reservations. Keep all slots held.\n"));
    if (!ok) expect(out).toBeEmpty();
    if (samples) expect(methods).toContain("thread/read");
    for (const secret of [home, cwd, first.reservation.cwd, second.reservation.cwd, owner.machine, owner.user, "private-"])
      expect(out + err).not.toContain(secret);
    return out;
  }
  function uncertainStart() {
    repo.write(crew + "reservations.json", JSON.stringify({ schemaVersion: 1, workers: [
      { state: "outcome-unknown", reservation: first.reservation, session: first.session },
      { state: "owned", handle: second },
    ] }));
  }
  return { save, status, socket, uncertainStart, pair() { workers.push(second); save(2); } };
}

async function pairedChecks(board: ReturnType<typeof statusBoard>, reader: ReturnType<typeof statusReader>) {
  const { status } = reader;
  const { first, second, publish, controller, asker, sibling } = board;
  publish({ [sessionDocPath(second.session)]: sibling });
  reader.pair();
  const report = await status();
  const waiting = "Slot 2 held · alpha phase 2 (codex) · wait";
  expect(report).toContain("Slot 1 held · alpha phase 1 (codex) · attention\n  Board question q1");
  expect(report).toContain(waiting);
  expect(report.match(/Board question q1/g)).toHaveLength(1);
  expect(report).toContain('"answer alpha 1"');
  expect(report).not.toContain('"answer alpha 2"');
  expect(report).toContain("No eligible starts");
  expect(await status()).toBe(report);
  const changed = await status({ fault: "turn", observed: [2] });
  expect(changed).toContain("Slot 1 held · alpha phase 1 (codex) · reconcile\n  Worker status uncertain.");
  expect(changed).toContain(waiting);
  expect(changed).not.toContain("Board question");
  expect(changed).not.toContain("answer alpha");
  expect(changed).toContain("No eligible starts");
  reader.uncertainStart();
  expect(await status({ observed: [2] })).toBe(changed);
  reader.save(2);
  const offline = await status({ fault: "offline" });
  expect(offline).toContain("ownership unverified");
  expect(offline).toContain(waiting);
  expect(offline).not.toContain("Board question");
  await status({ fault: "controller", refusedAfter: 1 });
  await status({ fault: "coverage", refusedAfter: 1 });
  await status({ fault: "drift", refusedAfter: 2 });
  publish({ [sessionDocPath(first.session)]: { ...asker, planVersion: 2 } });
  const staleWriter = await status();
  expect(staleWriter).toContain("Board question q1");
  expect(staleWriter).not.toContain("answer alpha");
  publish({ [sessionDocPath(first.session)]: asker, [sessionDocPath(owner.session)]: { ...controller, planVersion: 2 } });
  await status({ refusedAfter: 1 });
  publish({ [sessionDocPath(owner.session)]: { ...controller, lastWriteAt: "2020-01-01T00:00:00Z" } });
  await status({ refusedAfter: 1 });
  publish({ [sessionDocPath(owner.session)]: controller, [specDocPath(spec)]: { ...board.plan, stale: "Needs review" } });
  await status({ refusedAfter: 1 });
}

export async function crewStatusCase(repo: TestRepo, runner: Runner) {
  const tree = createTree("crew-cli-");
  try {
    const home = realpathSync.native(tree.root);
    const root = join(home, "codex-package");
    copyCandidateFiles(root);
    const assets = unwrap(inspectCandidate(root));
    const board = statusBoard(repo, runner, assets.revision);
    const reader = statusReader(repo, home, assets, board);
    const { socket, status, save } = reader;
    try {
      save(2);
      const first = await status();
      expect(first).toContain("Slot 1 held · alpha phase 1");
      expect(first).toContain("Board question q1");
      expect(first).toContain(JSON.stringify(question));
      expect(first).toContain('original registered Codex session with "answer alpha 1"');
      expect(first).toContain("Eligible · alpha phase 2");
      expect(first).not.toContain("Eligible · alpha phase 1");
      expect(await status()).toBe(first);
      const foreign = realpathSync.native(repo.clone("quiet").dir) + "/.git";
      const index = board.enroll([board.expected.repository, foreign]);
      mkdirSync(join(foreign, "spec-board/crew"));
      const file = join(foreign, "spec-board/crew/reservations.json");
      const workers = Array.from({ length: 5 }, (_, i) => ({ state: "outcome-unknown", reservation: {
        ...board.first.reservation, repository: foreign, slot: i + 1, launchKey: "quiet-" + i,
        target: { kind: "execute", spec: "beta", id: String(i + 1) } } }));
      writeFileSync(file, JSON.stringify({ schemaVersion: 1, workers }));
      expect(await status()).toContain("No eligible starts");
      unlinkSync(file);
      expect(index.repositories).toHaveLength(2);
      save(1);
      expect(await status()).toContain("No eligible starts");
      await status({ refusedAfter: 0, args: ["--confirm"] });
      socket.request.text = "oversee-crew alpha";
      await status({ refusedAfter: 0 });
      socket.request.text = "status alpha";
      await pairedChecks(board, reader);
    } finally { await socket.stop(); }
  } finally { tree.cleanup(); }
}
