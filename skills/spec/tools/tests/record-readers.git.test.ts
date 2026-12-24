import { buildRuntimeBoard } from "../board/runtime-board";
import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { readFileSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { pushClaim } from "./claims-in-hub";
import { contextPack } from "../commands/context";
import { systemOriginReads } from "../context/pick-up";
import type { ContextRequest } from "../context/request";
import { claim as claimOf } from "./factories";
import { phaseCommand } from "../commands/phase";
import { doctorReport } from "../commands/doctor";
import { readyCommand } from "../commands/ready";
import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import { resolveSpec } from "../core/spec-folders";
import { isFinished, loadNodes } from "../graph/nodes";
import { issuesForWrittenFile } from "../hooks/spec-file-check";
import { readLocalPlans, specStatesAt } from "../plan/read-plans";
import type { PhaseDoc } from "../plan/docs/phase-doc";
import { phaseDocPath, specDocPath } from "../plan/kinds";
import { serializeDoc } from "../record/document";
import { RECORD_REF } from "../record/layout";
import { gitRecordPort } from "../record/ref";
import { roundFor } from "./after-round";
import { contextDeps } from "./context-fixture";
import { isolatedAsyncRunner, isolatedRunner, repoWithOrigin, type TestRepo } from "./git-repo";
import { fixtureObserver, nativeThread } from "./codex-fixture";
import { runCodexObservation } from "../runtime/codex/observe";
import type { TickIntent } from "../plan/ops/tick";
import { clearUnsent, saveUnsent } from "./unsent-fixture";
import { waitingHere } from "../record/changes-here";
import { phaseDoc, specDoc, task } from "./record-factories";

const NOW = new Date("2026-11-11T20:00:00Z");
const STUB = "> On the board since 2026-11-11. This list is frozen; the board is the source.\n";

function counting(): Runner & { recordFetches: number } {
  const runner = {
    recordFetches: 0,
    run: (argv: readonly string[], options?: Parameters<Runner["run"]>[1]) => {
      if (argv.includes("fetch") && argv.some((arg) => arg.includes(RECORD_REF))) runner.recordFetches += 1;
      return isolatedRunner.run(argv, options);
    },
  };
  return runner;
}

describe("one-spec readers of a joined spec (real git)", () => {
  let repo: TestRepo;
  const spec = (path: string) => join(repo.dir, "docs/specs/alpha", path);

  beforeAll(() => {
    repo = repoWithOrigin("spec-record-readers-");
    repo.write("docs/specs/_playbook/settings.md", "---\ndocs: main\nboard:\n  record: on\n---\n");
    repo.write("docs/specs/alpha/CLAUDE.md", "---\nstatus: active\n---\n# Alpha\n");
    repo.write("docs/specs/alpha/progress.md", STUB);
    repo.write("docs/specs/alpha/ledger/INDEX.md", "# Ledger\n");
    repo.write("docs/specs/alpha/phases/phase-1.md", "# Phase 1\n\n**Goal:** one.\n\n## Deliverables\n\n- [x] frozen\n");
    repo.write("docs/specs/alpha/phases/phase-2.md", "# Phase 2\n\n**Goal:** two.\n\n## Deliverables\n\n- [ ] frozen two\n");
    repo.write("docs/specs/beta/CLAUDE.md", "---\nstatus: active\n---\n# Beta\n");
    repo.write("docs/specs/beta/progress.md", "- [ ] Phase 1 — Use → `phases/phase-1.md`\n");
    repo.write("docs/specs/beta/phases/phase-1.md", "---\nneeds: [alpha#1]\n---\n- [ ] use alpha\n");
    repo.write("docs/specs/gamma/CLAUDE.md", "---\nstatus: active\n---\n# Gamma\n");
    repo.write("docs/specs/gamma/progress.md", STUB);
    repo.write("docs/specs/gamma/phases/phase-1.md", "# Phase 1\n\n## Deliverables\n\n- [ ] frozen\n");
    repo.commitAll("alpha");
    repo.git("push", "-q", "origin", "main");
    const port = gitRecordPort(gitAt(repo.dir, isolatedRunner));
    if (!port) throw new Error("no origin");
    const docs = {
      [specDocPath("alpha")]: specDoc({ name: "alpha", phases: ["1", "2"] }),
      [phaseDocPath("alpha", "1")]: phaseDoc({ id: "1", file: "phases/phase-1.md", tasks: [task({ id: "1.1", text: "first", done: true })] }),
      [phaseDocPath("alpha", "2")]: phaseDoc({ id: "2", file: "phases/phase-2.md", needs: ["1"], tasks: [task({ id: "2.1", text: "second" })] }),
      [specDocPath("gamma")]: specDoc({ name: "gamma", phases: ["1"] }),
      [phaseDocPath("gamma", "1")]: phaseDoc({ id: "1", file: "phases/phase-1.md", tasks: [task({ id: "1.1", text: "only", done: true })] }),
    };
    const commit = port.commit({ kind: "absent" }, Object.entries(docs).map(([path, doc]) => ({ path, text: serializeDoc(doc) })), "record: join alpha");
    if (!commit.ok) throw new Error(commit.reason);
    port.push(commit.value, { kind: "absent" });
  });

  afterAll(() => repo.cleanup());

  describe("continuing a phase that Taras worked on from another machine", () => {
    const branch = "feat/alpha";
    const origin = systemOriginReads(isolatedRunner, { run: async (argv, options) => isolatedRunner.run(argv, options) });
    const pack = (request: Partial<ContextRequest> = {}) => contextPack(repo.dir, { mode: "execute", name: "alpha", ...request }, contextDeps({ runner: isolatedRunner, now: () => NOW, origin }));
    const newer = "# Phase 2\n\n**Goal:** two, as Taras left it.\n\n## Deliverables\n";
    let taras: ReturnType<TestRepo["clone"]>;

    beforeAll(() => {
      taras = repo.clone("taras");
      taras.git("checkout", "-q", "-b", branch);
      taras.write("docs/specs/alpha/phases/phase-2.md", newer);
      taras.write("docs/specs/alpha/design.md", "# Design\n");
      taras.commitAll("taras works");
      taras.git("push", "-q", "origin", branch);
    });
    afterAll(() => {
      repo.git("push", "-q", "origin", "--delete", branch);
      repo.git("update-ref", "-d", "refs/remotes/origin/" + branch);
    });
    afterEach(() => { repo.git("checkout", "-q", "--", "."); });

    test("the documents are the branch's, and linked ones say where to read them", async () => {
      const text = await pack();
      expect(text).toContain("two, as Taras left it.");
      expect(text).toContain("- [ ] 2.1 second");
      const [, tree] = /show ([0-9a-f]{40}):\.\/<file>/.exec(text) ?? [];
      expect(repo.git("show", `${tree}:docs/specs/alpha/design.md`)).toBe("# Design");
      expect(repo.git("status", "--porcelain")).toBe("");
    });

    test("unsaved edits here are never hidden behind the branch's text", async () => {
      repo.write("docs/specs/alpha/phases/phase-2.md", "# Phase 2\n\n**Goal:** two, edited here.\n");
      const text = await pack();
      expect(text).toContain("two, edited here.");
      expect(text).toContain(`Changed here and on origin/${branch}, shown as in this folder: phases/phase-2.md.`);
    });

    test("his claim shows with his last sign, and a pack without a phase still tells it", async () => {
      const holder = { user: "Taras", host: "tmac" };
      const claim = claimOf({ spec: "alpha", phase: "2", sessionId: "s-taras", claimedAt: "2026-11-11T14:00:00Z", branch });
      expect(pushClaim(gitAt(taras.dir, isolatedRunner), { claim, holder }, { kind: "absent" })).toMatchObject({ kind: "pushed" });
      try {
        const line = 'Taras still holds phase 2 on tmac, last sign 6h ago: 0 of 1 tasks. Next: 2.1 second. Say "continue" to go on where it stopped.';
        const unpicked = await pack();
        expect(unpicked).toContain("Every ready phase is in flight in another session: 2 (in flight: Taras@tmac)");
        expect(unpicked).toContain(line);
        expect(await pack({ hint: "2" })).toContain(line);
        expect(await pack({ mode: "resume" })).toContain(line);
        expect(await pack({ mode: "status" })).not.toContain("Taras");
      } finally { deleteClaims(); }
    });

    test("after his hand-off the note names him, whoever edited the plan since", async () => {
      const as = (name: string, at: string) => gitRecordPort(gitAt(repo.dir, { run: (argv, options) =>
        isolatedRunner.run(argv, { ...options, env: { ...options?.env, GIT_AUTHOR_NAME: name, GIT_AUTHOR_DATE: at } }) }))!;
      const write = (name: string, at: string, message: string, doc: Partial<PhaseDoc>) => {
        const port = as(name, at), tip = port.fetchTip();
        if (tip.kind !== "at") throw new Error("no record");
        const text = serializeDoc(phaseDoc({ id: "2", file: "phases/phase-2.md", needs: ["1"], tasks: [task({ id: "2.1", text: "second" })], ...doc }));
        const commit = port.commit(tip, [{ path: phaseDocPath("alpha", "2"), text }], message);
        if (!commit.ok) throw new Error(commit.reason);
        expect(port.push(commit.value, tip)).toMatchObject({ kind: "pushed" });
      };
      const handoff = { at: "2026-11-11T14:00:00Z", by: "s-taras", note: "Start with the parser." };
      write("Taras", "2026-11-11T14:00:00Z", "record: note alpha 2", { handoff });
      write("Anton", "2026-11-11T19:00:00Z", "record: set alpha (plan v1)", { handoff, outcome: "reworded" });
      try {
        expect(await pack()).toContain("Taras stopped here 6h ago: phase 2, 0 of 1 tasks. Next: 2.1 second.");
      } finally { write("Taras", "2026-11-11T14:00:00Z", "record: note alpha 2", {}); }
    });

    test("an unreadable claim or an unreachable origin leaves the pack whole and says so", async () => {
      taras.git("push", "-q", "origin", "HEAD:refs/spec-claims/alpha/2");
      try {
        const text = await pack();
        expect(text).toContain("Picked: Phase 2");
        expect(text).toContain("Claims of other machines were not checked:");
      } finally { deleteClaims(); }
      repo.git("remote", "set-url", "origin", join(repo.root, "missing.git"));
      try {
        const text = await pack();
        expect(text).toContain("Picked: Phase 2");
        expect(text).toContain("Claims of other machines were not checked:");
        expect(text).toContain(`Newer ones on origin/${branch} could not be read`);
      } finally { repo.git("remote", "set-url", "origin", repo.origin); }
    });

    const deleteClaims = () => { repo.git("push", "-q", "origin", "--delete", "refs/spec-claims/alpha/2"); };
  });

  test("the pack of a joined spec with a stub progress.md reads the last round and asks for nothing", async () => {
    await roundFor(repo.dir, NOW);
    const runner = counting();
    const pack = await contextPack(repo.dir, { mode: "execute", name: "alpha" }, contextDeps({ runner, now: () => NOW }));
    expect(pack).toContain("Phase 2");
    expect(pack).toContain("- [ ] 2.1 second");
    expect(pack).not.toContain("frozen two");
    expect(pack.split("\n")[1]).toBe("Board: live · plan v1");
    expect(runner.recordFetches).toBe(0);
  });

  test("ready reads the joined spec's phases from the record", async () => {
    expect(await readyCommand(repo.dir, ["alpha"], isolatedRunner)).toBe("Ready now: 2 Phase 2\n\nPR (no pr field): phases 1 ✓, 2");
  });

  test("the doctor and the spec-file hook never fetch, and skip the frozen progress.md", () => {
    const runner = counting();
    const report = doctorReport(repo.dir, "alpha", runner);
    expect(issuesForWrittenFile(spec("phases/phase-2.md"), repo.dir, runner)).toEqual([]);
    expect(runner.recordFetches).toBe(0);
    expect(report).not.toContain("progress.md");
  });

  test("a lazy spec source opens the board on the first spec asked for, once and never before", () => {
    let calls = 0;
    const runner: Runner = { run: (argv, options) => { calls++; return isolatedRunner.run(argv, options); } };
    const states = specStatesAt(repo.dir, { runner }, NOW);
    expect(calls).toBe(0);
    const alpha = resolveSpec(repo.dir, "alpha");
    if (typeof alpha === "string") throw new Error(alpha);
    expect(states(alpha).phases[1]?.entry).toContain("- [ ] 2.1 second");
    const opened = calls;
    states(alpha);
    expect(calls).toBe(opened);
  });

  test("a spec that needs a joined spec's finished phase is unblocked by the record's marks", async () => {
    expect(await readyCommand(repo.dir, ["beta"], isolatedRunner)).toStartWith("Ready now: 1 Use");
  });

  test("a joined spec whose record tasks are all done is finished, though its progress.md is a stub", () => {
    const nodes = loadNodes(repo.dir, readLocalPlans(repo.dir, { runner: isolatedRunner }, NOW));
    expect(nodes.get("gamma")?.phases).toEqual([{ id: "1", done: true, deployed: false }]);
    expect(isFinished(nodes.get("gamma")!)).toBe(true);
    expect(isFinished(loadNodes(repo.dir).get("gamma")!)).toBe(false);
  });

  test("a tick and a move name tasks by id on a joined spec, and the files stay alone", async () => {
    const deps = { runner: isolatedRunner, env: {}, now: () => NOW };
    const before = readFileSync(spec("phases/phase-2.md"), "utf8");
    expect(await phaseCommand(repo.dir, ["tick", "alpha", "2", "#1"], deps)).toBe('phase tick: no task "#1" in phase 2; alpha is on the board, where a task is named by its id. Open tasks:\n2.1 second');
    expect(await phaseCommand(repo.dir, ["move", "alpha", "9.9", "--to", "2"], deps)).toBe("phase move: no task 9.9 in alpha");
    expect(readFileSync(spec("phases/phase-2.md"), "utf8")).toBe(before);
  });

  test("a pack says how to repair files that disagree with the board", async () => {
    const path = spec("phases/phase-2.md");
    const before = readFileSync(path, "utf8");
    try {
      writeFileSync(path, before.replace("- [ ] frozen two", "- [x] second"));
      const request = { mode: "execute", name: "alpha", hint: "2" };
      const managed = await contextPack(repo.dir, request, contextDeps({ runner: isolatedRunner }));
      expect(managed).toContain("Run join alpha --from-tree");
      expect(managed).toContain("run join alpha --tidy");
    } finally {
      writeFileSync(path, before);
    }
  });

  test("the spec-file hook blocks a hand tick in a joined spec, not a prose edit", () => {
    const path = spec("phases/phase-2.md");
    const before = readFileSync(path, "utf8");
    try {
      writeFileSync(path, before.replace("**Goal:** two.", "**Goal:** two, reworded."));
      expect(issuesForWrittenFile(path, repo.dir, isolatedRunner)).toEqual([]);
      writeFileSync(path, before.replace("- [ ] frozen two", "- [x] frozen two"));
      expect(issuesForWrittenFile(path, repo.dir, isolatedRunner)).toEqual([
        expect.objectContaining({ severity: "error", problem: expect.stringContaining("alpha is on the board: its checkboxes live in the record") }),
      ]);
      writeFileSync(spec("progress.md"), `${STUB}- [x] Phase 1 — One → \`phases/phase-1.md\`\n`);
      expect(issuesForWrittenFile(spec("progress.md"), repo.dir, isolatedRunner)).toEqual([
        expect.objectContaining({ problem: expect.stringContaining("its phase list lives") }),
      ]);
    } finally {
      writeFileSync(path, before);
      writeFileSync(spec("progress.md"), STUB);
    }
  });

  test("Codex views a live joined plan and offline queued overlays without replay or publication", async () => {
    const cwd = realpathSync(repo.dir);
    const calls: string[] = [];
    const runner = counting();
    const observe = async (...command: string[]) => {
      const result = await runCodexObservation({ cwd, revision: "test", command }, {
        env: { CODEX_THREAD_ID: "current", CLAUDE_CONFIG_DIR: join(repo.root, "absent") }, runner,
        asyncRunner: isolatedAsyncRunner, now: () => NOW.toISOString(), assets: { root: cwd, version: "test", revision: "test" },
        observe: fixtureObserver({ current: nativeThread("current", cwd) }, calls),
      });
      if (!result.ok) throw new Error(result.reason);
      return result.value;
    };
    const tip = () => repo.git("--git-dir", repo.origin, "rev-parse", RECORD_REF);
    const baseline = tip();
    const git = gitAt(repo.dir, isolatedRunner);
    const tick: TickIntent = { spec: "alpha", phase: "2", task: "2.1", evidence: "queued", at: NOW.toISOString(), tree: "here", session: "q" };
    saveUnsent(git, { command: "tick", args: tick });
    const saved = waitingHere(git);
    try {
      const status = await observe("status", "alpha");
      expect(status).toContain("Board: live · plan v1 · 1 change not sent yet");
      expect(status).toContain("2 of 2 done");
      expect(status).not.toMatch(/mode="execute"|Picked:|frozen two/);
      expect(calls).toEqual([]);
      const context = await observe("context", "alpha", "2");
      expect(calls).toContain("thread/read");
      calls.length = 0;
      expect(context).toContain("- [x] 2.1 second");
      expect(context).not.toContain("frozen two");
      renameSync(repo.origin, repo.origin + ".away");
      const table = JSON.parse(await observe("list", "table", "all", "alpha", "--json"));
      expect(table.specs[0]).toMatchObject({ name: "alpha", progress: { done: 2, total: 2 } });
      expect(table.warnings).toEqual([expect.stringContaining("not sent yet")]);
      expect(runner.recordFetches).toBe(0);
      expect(await observe("status", "alpha", "--local")).toContain("Board: local copy");
      expect(runner.recordFetches).toBe(0);
      expect(calls).toEqual([]);
      expect(waitingHere(git)).toEqual(saved);
      renameSync(repo.origin + ".away", repo.origin);
      expect(tip()).toBe(baseline);
      expect(repo.git("status", "--porcelain")).toBe("");
    } finally {
      clearUnsent(git);
    }
  });
});

describe("explicit local file status", () => {
  let repo: TestRepo;
  beforeAll(() => { repo = repoWithOrigin("local-status-");
    for (const name of ["alpha", "safe-to-close"]) repo.write("docs/specs/" + name + "/CLAUDE.md", "# Spec\n");
    repo.write("docs/specs/safe-to-close/progress.md", STUB);
    repo.write("docs/specs/alpha/progress.md", "- [ ] Phase 1 — Build → `phases/phase-1.md`\n");
    repo.write("docs/specs/alpha/phases/phase-1.md", "# Build\n- [ ] do it\n");
    repo.commitAll("file and frozen");
    repo.git("push", "-q", "origin", "main");
  });
  afterAll(() => repo.cleanup());
  test("isolates an unrelated frozen plan without granting ownership", async () => {
    const cwd = realpathSync(repo.dir), runner = counting();
    const observe = (...command: string[]) => runCodexObservation({ cwd, revision: "test", command }, {
      env: { CODEX_THREAD_ID: "current" }, runner, buildRuntimeBoard, asyncRunner: isolatedAsyncRunner, now: () => NOW.toISOString(),
      assets: { root: cwd, version: "test", revision: "test" }, observe: fixtureObserver({ current: nativeThread("current", cwd) }, []),
    });
    const result = await observe("status", "--local", "alpha");
    if (!result.ok) throw Error(result.reason);
    expect(result.value).toContain("Build");
    expect(result.value).toContain("Read only. Live sessions not checked.");
    expect(result.value).not.toContain("Initiating:");
    for (const command of [["status", "safe-to-close"], ["context", "alpha"], ["list", "table", "all"], ["board"]])
      expect(await observe(...command, "--local")).toMatchObject({ ok: false, reason: expect.stringContaining("frozen") });
    expect((await observe("status", "missing", "--local")).ok).toBeFalse();
    expect(await observe("status", "alpha")).toMatchObject({ ok: false, reason: expect.stringContaining("frozen") });
    expect(runner.recordFetches).toBe(0);
    expect(repo.git("status", "--porcelain")).toBe("");
    repo.write("nested/docs/specs/alpha/CLAUDE.md", "# Duplicate");
    expect((await observe("status", "alpha", "--local")).ok).toBeFalse();
  });
});
