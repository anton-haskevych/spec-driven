import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { boardCommand, type BoardDeps } from "../commands/board";
import { listCommand } from "../commands/list";
import { gitAt } from "../core/git";
import { phaseDocPath, prDocPath, specDocPath, validateRecordDoc } from "../plan/kinds";
import { RECORD_REF } from "../record/layout";
import { writeRecord } from "../record/write";
import { joinedRepo } from "./joined-repo";
import { serializeDoc } from "../record/document";
import { gitRecordPort } from "../record/ref";
import { NOW } from "./board-factories";
import { isolatedAsyncRunner, isolatedRunner, repoWithOrigin, type TestRepo } from "./git-repo";
import { phaseDoc, specDoc, task } from "./record-factories";
import { loadRuntimeBoardInputs, type RuntimeBoardRunners } from "../board/load";
import { buildRuntimeBoard } from "../board/runtime-board";
import { attributeRuntimeSessions } from "../board/runtime-attribution";
import { phaseActivity } from "../board/activity";
import { runtimeFlightRows } from "../board/runtime-flight";
import { attachRuntimePrs } from "../board/runtime-prs";
import { claimDocument, claudeSource, codexSource, runtimeSession } from "./runtime-claim-factories";
import { cannedGh } from "./stub-runner";
import { claimRef } from "../claims/remote-payload";

const STUB = "> On the board since 2026-11-11. This list is frozen; the board is the source.\n";

interface LaneRow { spec: string; phase?: string; workspace?: string; reasons?: string[] }

describe("legacy views during writer cutover", () => {
  let fixture: TestRepo;
  beforeAll(async () => {
    fixture = joinedRepo("legacy-pr-display-");
    const port = gitRecordPort(gitAt(fixture.dir, isolatedRunner));
    if (!port) throw Error("no origin");
    const written = await writeRecord(port, () => ({ ops: [
      { op: "update", path: specDocPath("alpha"), patch: { layout: 2 } },
      { op: "create", path: prDocPath("alpha", "default"), doc: { group: "default", branch: "feat/alpha", state: "not-opened" } },
    ] }), { validate: validateRecordDoc });
    expect(written.kind).toBe("landed");
  });
  afterAll(() => fixture.cleanup());

  test("a floor keeps observed PR changes out of the shared record before the first managed claim", async () => {
    const merge = { number: 50, headRefName: "feat/alpha", headRefOid: "abc123", state: "MERGED", mergeCommit: { oid: "fff999" }, mergedAt: "2026-11-12T08:00:00Z", url: "u" };
    const asyncRunner = cannedGh(isolatedAsyncRunner, [
      [["gh", "pr", "list", "--state", "open"], { stdout: "[]" }],
      [["gh", "pr", "list", "--state", "all"], { stdout: JSON.stringify([merge]) }],
    ]);
    const deps = { runner: isolatedRunner, asyncRunner, claudeHome: fixture.root, now: NOW, env: {} };
    const tip = () => fixture.git("--git-dir", fixture.origin, "rev-parse", RECORD_REF);
    const before = tip();
    const installations = ["codex", "claude"].map((runtime) => ({
      source: { runtime, key: "home" }, root: "/" + runtime, revision: "sha256:" + "a".repeat(64),
    }));
    const floor = ".git/spec-board/writer-floor.json";
    fixture.write(floor, JSON.stringify({ schema: 1, contract: 1, installations }));
    expect(JSON.parse(await boardCommand(fixture.dir, ["--json"], deps)).board.version).toBe(3);
    expect(await listCommand(fixture.dir, [], deps)).toContain("spec board");
    expect(tip()).toBe(before);
    rmSync(join(fixture.dir, floor));
    await boardCommand(fixture.dir, [], deps);
    expect(tip()).not.toBe(before);
  }, 30_000);
});

describe("the board with a joined spec beside a file spec (real git)", () => {
  let repo: TestRepo;
  const claudeHome = mkdtempSync(join(tmpdir(), "spec-board-joined-claude-"));
  mkdirSync(join(claudeHome, "sessions"));
  const deps: BoardDeps = { runner: isolatedRunner, asyncRunner: isolatedAsyncRunner, claudeHome, now: NOW, env: {} };
  let joinedTree: string;
  let filesTree: string;

  beforeAll(() => {
    repo = repoWithOrigin("spec-board-joined-");
    repo.write("docs/specs/files/CLAUDE.md", "---\nstatus: active\n---\n");
    repo.write("docs/specs/files/progress.md", "- [ ] Phase 1 — Draft → `phases/phase-1.md`\n- [ ] Phase 2 — Send → `phases/phase-2.md`\n");
    repo.write("docs/specs/files/phases/phase-1.md", "---\nneeds: []\n---\n- [ ] draft\n- [ ] polish\n");
    repo.write("docs/specs/files/phases/phase-2.md", "---\nneeds: [1]\n---\n- [ ] send\n");
    repo.write("docs/specs/joined/CLAUDE.md", "---\nstatus: active\n---\n");
    repo.write("docs/specs/joined/progress.md", STUB);
    for (const id of ["1", "2", "3"]) repo.write(`docs/specs/joined/phases/phase-${id}.md`, `# Phase ${id}\n\n## Deliverables\n\n- [ ] frozen ${id}\n`);
    repo.commitAll("specs");
    repo.git("push", "-q", "origin", "main");

    const filesWork = repo.addWorktree("files-tree", "feat/files");
    filesWork.write("docs/specs/files/phases/phase-1.md", "---\nneeds: []\n---\n- [x] draft\n- [ ] polish\n");
    filesWork.commitAll("files: draft");
    filesTree = realpathSync(filesWork.dir);
    const joinedWork = repo.addWorktree("joined-tree", "feat/joined-pr-a");
    joinedWork.write("docs/specs/joined/phases/phase-3.md", "# Phase 3\n\n## Deliverables\n\n- [x] frozen 3\n");
    joinedWork.commitAll("joined: a hand tick the board must ignore");
    joinedTree = realpathSync(joinedWork.dir);

    const port = gitRecordPort(gitAt(repo.dir, isolatedRunner));
    if (!port) throw new Error("no origin");
    const sha = repo.git("rev-parse", "HEAD");
    const docs = {
      [specDocPath("joined")]: specDoc({ name: "joined", phases: ["1", "2", "3"] }),
      [phaseDocPath("joined", "1")]: phaseDoc({ id: "1", title: "Model", tasks: [task({ id: "1.1", text: "model", done: true, evidence: sha })] }),
      [phaseDocPath("joined", "2")]: phaseDoc({ id: "2", title: "Wire", needs: ["1"], tasks: [task({ id: "2.1", text: "wire", done: true, evidence: `${sha} on origin/feat/joined-pr-a` }), task({ id: "2.2", text: "test" })] }),
      [phaseDocPath("joined", "3")]: phaseDoc({ id: "3", title: "Ship", needs: ["2"], tasks: [task({ id: "3.1", text: "frozen 3" })] }),
    };
    const commit = port.commit({ kind: "absent" }, Object.entries(docs).map(([path, doc]) => ({ path, text: serializeDoc(doc) })), "record: join joined");
    if (!commit.ok) throw new Error(commit.reason);
    port.push(commit.value, { kind: "absent" });
  });

  afterAll(() => {
    repo.cleanup();
    rmSync(claudeHome, { recursive: true, force: true });
  });

  function observation() {
    const reads = { worktrees: 0, source: 0, partial: 0, remote: 0 };
    const session = runtimeSession(undefined, { cwd: filesTree });
    const runners: RuntimeBoardRunners = {
      runner: { run(argv, options) {
        if (argv.includes("worktree")) reads.worktrees++;
        if (argv.includes("push") || argv.includes("commit-tree") || argv.includes("ps") || argv.some(arg => arg.includes("spec-claims-remote")))
          throw new Error(`unexpected mutation or legacy read: ${argv.join(" ")}`);
        return isolatedRunner.run(argv, options);
      } },
      asyncRunner: cannedGh(isolatedAsyncRunner, [[["gh"], { stdout: "[]" }]]),
      readers: [
        { source: codexSource, read: async () => {
          reads.source++;
          return { sessions: [session], coverage: [{ source: codexSource, state: "complete" }] };
        } },
        { source: claudeSource, read: async () => { reads.partial++; throw new Error("unavailable"); } },
      ],
      remote: { holder: { user: "Anton", host: "laptop" }, legacySource: () => undefined, read: async () => {
        reads.remote++;
        const doc = claimDocument({ spec: "joined", phase: "2", workspace: "/desktop" });
        const record = { ...doc.record, holder: { user: "Anton", host: "desktop" } };
        return { ok: true, value: { remote: "origin", listing: [claimRef("joined", "2"), "a".repeat(40), JSON.stringify(record), ""].join("\0") } };
      } },
    };
    return { runners, reads, session };
  }

  test("one observation keeps qualified sessions and displaced claims alongside file and joined activity", async () => {
    const { runners, reads, session } = observation();
    const dir = join(repo.dir, ".git", "spec-board", "claims");
    mkdirSync(dir, { recursive: true });
    const store = (spec: string, phase: string, workspace: string) => {
      const bytes = JSON.stringify(claimDocument({ spec, phase, workspace }).record);
      const path = join(dir, `${spec}#${phase}.json`);
      writeFileSync(path, bytes);
      return { path, bytes };
    };
    const files = [store("files", "1", filesTree), store("joined", "2", joinedTree)];
    try {
      const loaded = await loadRuntimeBoardInputs(repo.dir, { local: false }, runners, NOW);
      if (!loaded.ok) throw new Error(loaded.reason);
      const inputs = loaded.value;
      expect(inputs.baseStates).toBe(inputs.states);
      expect(inputs.plans.isJoined("joined")).toBe(true);
      expect(inputs.plans.isJoined("files")).toBe(false);
      expect(inputs.joinedActivity.get("joined#2")?.wipIn).toEqual([joinedTree]);
      expect(inputs.workspaces.find(({ path }) => path === filesTree)?.states.has("files")).toBe(true);
      expect(inputs.documents).toHaveLength(2);
      expect(inputs.remoteDocuments?.[0]?.document.record.extension).toEqual({ preserve: true });
      expect(inputs.claimsByPhase.get("joined#2")?.status).toBe("remote");
      expect(inputs.claimsByPhase.get("files#1")?.status).toBe("live");
      expect(inputs.claimedWorktreePaths).toEqual(new Set([filesTree]));
      expect(inputs.snapshot.coverage.map(({ state }) => state)).toEqual(["complete", "unavailable"]);
      const attributed = attributeRuntimeSessions(inputs, new Set(["files", "joined"]));
      expect(attributed.bySpec.get("files")?.[0]).toBe(session);
      const activity = phaseActivity(inputs.states, inputs.workspaces, inputs.joinedActivity);
      const flights = attachRuntimePrs(runtimeFlightRows(activity, { ...inputs, attribution: attributed }), inputs);
      const local = flights.find(({ row }) => row.spec === "files" && row.phase === "1");
      const remote = flights.find(({ row }) => row.spec === "joined" && row.phase === "2");
      expect(local?.session).toEqual({ kind: "observed", observation: session });
      expect(remote?.row.workspace).toBe(joinedTree);
      expect(remote?.session).toEqual({ kind: "remote" });
      expect(remote?.claim?.document).toBe(inputs.remoteDocuments?.[0]?.document);
      const board = buildRuntimeBoard(inputs, NOW, "Anton", session.ref, "me");
      expect(board.lanes.inFlight.map((row) => [row.spec, row.phase, row.session?.status])).toEqual([
        ["files", "1", session.status], ["joined", "2", "remote"],
      ]);
      expect(board.lanes.blocked.map((row) => [row.spec, row.phase])).toEqual([["files", "2"], ["joined", "3"]]);
      expect(board.people?.[0]?.sessions?.[0]?.spec).toBe("files");
      expect(board.footer.sessions).toContain(claudeSource.key);
      expect(JSON.stringify(board)).not.toContain("extension");
      expect(reads).toEqual({ worktrees: 1, source: 1, partial: 1, remote: 1 });
      for (const { path, bytes } of files) expect(readFileSync(path, "utf8")).toBe(bytes);
    } finally {
      for (const { path } of files) rmSync(path);
    }
  });

  test("local observations skip remote, PR and native session reads", async () => {
    const { runners: { runner, asyncRunner, ...rest }, reads } = observation();
    const policy = { GIT_ALLOW_PROTOCOL: "", GIT_NO_LAZY_FETCH: "1", GIT_OPTIONAL_LOCKS: "0", GIT_NO_REPLACE_OBJECTS: "1" };
    let scans = 0;
    const loaded = await loadRuntimeBoardInputs(repo.dir, { local: true }, {
      ...rest,
      runner: { run(args, opts) {
        expect(opts?.env).toMatchObject(policy);
        return runner.run(args, opts);
      } },
      asyncRunner: { run(args, opts) {
        expect(args[0]).toBe("git");
        scans++;
        expect(opts?.env).toMatchObject(policy);
        return asyncRunner.run(args, opts);
      } },
    }, NOW);
    expect(scans).toBeGreaterThan(0);
    if (!loaded.ok) throw new Error(loaded.reason);
    expect(loaded.value.prs).toBe("local");
    expect(loaded.value.snapshot).toEqual({ sessions: [], coverage: [] });
    expect(loaded.value.remoteDocuments).toBeUndefined();
    expect(reads).toEqual({ worktrees: 1, source: 0, partial: 0, remote: 0 });
  });

  test("a failed origin claim read cannot fall back to an empty or legacy claim list", async () => {
    const { runners } = observation();
    const remote = { holder: { user: "Anton", host: "laptop" }, legacySource: () => undefined,
      read: async () => ({ ok: false as const, reason: "offline" }) };
    const loaded = await loadRuntimeBoardInputs(repo.dir, { local: false }, { ...runners, remote }, NOW);
    expect(loaded).toEqual({ ok: false, reason: "offline" });
  });

  test("lanes read the joined spec from the record and ignore its trees' frozen boxes", async () => {
    const { board } = JSON.parse(await boardCommand(repo.dir, ["--json", "--local"], deps));
    const rows = (lane: string) => (board.lanes[lane] as LaneRow[]).map(({ spec, phase, workspace, reasons }) => ({ spec, phase, ...(workspace ? { workspace } : {}), ...(reasons ? { reasons } : {}) }));
    expect({ flight: rows("inFlight"), ready: rows("ready"), blocked: rows("blocked") }).toEqual({
      flight: [
        { spec: "files", phase: "1", workspace: filesTree },
        { spec: "joined", phase: "2", workspace: joinedTree },
      ],
      ready: [],
      blocked: [
        { spec: "files", phase: "2", reasons: ["needs 1"] },
        { spec: "joined", phase: "3", reasons: ["needs 2"] },
      ],
    });
  });

  test("the list table counts the joined spec's phases from the record", async () => {
    const { specs } = JSON.parse(await listCommand(repo.dir, ["table", "--json"], deps));
    const progress = Object.fromEntries(specs.map((row: { name: string; progress: unknown }) => [row.name, row.progress]));
    expect(progress).toEqual({ files: { done: 0, total: 2 }, joined: { done: 1, total: 3 } });
  });
});
