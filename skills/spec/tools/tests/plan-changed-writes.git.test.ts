import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { hostname, tmpdir } from "node:os";
import { join } from "node:path";
import { contextPack } from "../commands/context";
import { phaseCommand } from "../commands/phase";
import { sessionCommand } from "../commands/session";
import { gitAt } from "../core/git";
import { specDocPath, validateRecordDoc } from "../plan/kinds";
import { PLAN_INTENTS } from "../plan/plan-intents";
import { sessionPlanMemory } from "../plan/plan-version";
import { RECORD_LAYOUT, RECORD_REF } from "../record/layout";
import { gitRecordPort } from "../record/ref";
import { writeRecord, type RecordPlan } from "../record/write";
import { runCodexObservation } from "../runtime/codex/observe";
import { legacyClaudeRef } from "../sessions/own";
import { sessionDocPath, type SessionDoc } from "../sessions/session-doc";
import { fixtureObserver, nativeThread } from "./codex-fixture";
import { isolatedAsyncRunner, isolatedRunner, type TestRepo, type WorkingCopy } from "./git-repo";
import { contextDeps } from "./context-fixture";
import { joinedRepo } from "./joined-repo";
import { ALPHA_PHASES, joinedDocs, sessionDoc } from "./record-factories";

const NOW = new Date("2026-11-12T10:00:00Z");
const REAL_GIT_MS = 30_000;

async function publish(repo: TestRepo, plan: RecordPlan) {
  const port = gitRecordPort(gitAt(repo.dir, isolatedRunner));
  if (!port) throw Error("missing board");
  const result = await writeRecord(port, plan, { validate: validateRecordDoc });
  if (result.kind !== "landed") throw Error(result.kind);
}

describe("published plan attribution (real git)", () => {
  let repo: TestRepo;
  beforeAll(() => { repo = joinedRepo("spec-edit-author-"); });
  afterAll(() => repo.cleanup());

  test("Codex reads the Claude task stamp after end, even with another session at the tip, only while live", async () => {
    const peer = repo.clone("observer");
    const cwd = realpathSync(peer.dir);
    const read = async (mode = "context") => {
      const refs = repo.git("--git-dir", repo.origin, "show-ref");
      const result = await runCodexObservation({ cwd, revision: "test", command: [mode, "alpha", "2"] }, {
        env: { CODEX_THREAD_ID: "writer", CLAUDE_CONFIG_DIR: join(repo.root, "empty") },
        runner: isolatedRunner, asyncRunner: isolatedAsyncRunner, now: () => NOW.toISOString(),
        assets: { root: cwd, version: "test", revision: "test" },
        observe: fixtureObserver({ writer: nativeThread("writer", cwd) }, []),
      });
      if (!result.ok) throw Error(result.reason);
      expect(repo.git("--git-dir", repo.origin, "show-ref")).toBe(refs);
      expect(peer.git("status", "--porcelain")).toBe("");
      return result.value;
    };
    const deps = (id: string) => ({ runner: isolatedRunner, env: { CLAUDE_CODE_SESSION_ID: id }, now: () => NOW });
    expect(await read()).toContain("Board: live · plan v1");
    const edit = ["task", "alpha", "2", "--edit", "2.3"];
    expect(await phaseCommand(repo.dir, [...edit, "Shared task"], undefined, deps("writer"))).toContain("plan v2");
    expect(await sessionCommand(repo.dir, ["end"], deps("writer"))).toContain("ended");
    const line = `Last plan change: v2 by spec-tests on ${hostname()} · claude/claude-code · session writer`;
    const ended = await read();
    expect(ended).toContain("2.3 Shared task");
    expect(ended).not.toMatch(/^Session: /m);
    expect(ended).toContain(line);
    await publish(repo, () => ({
      ops: [
        { op: "update", path: specDocPath("alpha"), patch: { focus: "must" } },
        ...Object.entries(joinedDocs("beta", ALPHA_PHASES, { layout: RECORD_LAYOUT })).map(([path, doc]) => ({ op: "create" as const, path, doc })),
      ],
    }));
    const beta = PLAN_INTENTS.task.plan({ spec: "beta", action: "edit", phase: "2", task: "2.3", text: "Other plan" });
    await publish(repo, view => {
      const change = beta(view);
      const doc = sessionDoc({ spec: "beta", planVersion: 2, who: "spec-tests" });
      return "ops" in change ? { ...change, alongside: [{ op: "create", path: sessionDocPath(doc.ref), doc }] } : change;
    });
    expect(await sessionCommand(repo.dir, ["register", "review", "alpha"], deps("peer"))).toContain("registered");
    const live = await read();
    expect(live.match(/^Session: /gm)).toHaveLength(1);
    expect(live).toContain(line);
    expect(live).not.toContain("Other plan");
    peer.git("remote", "set-url", "origin", join(repo.root, "missing.git"));
    const cached = await read("status");
    expect(cached).toContain("Board: local copy");
    expect(cached).not.toContain("Last plan change:");
    peer.git("remote", "set-url", "origin", repo.origin);
    expect(await phaseCommand(repo.dir, [...edit, "by writer"], undefined, { ...deps("writer"), env: {} })).toContain("plan v3");
    expect(await sessionCommand(repo.dir, ["register", "review", "alpha"], deps("peer"))).toContain("registered");
    expect(repo.git("--git-dir", repo.origin, "log", "-1", "--format=%s", RECORD_REF)).toContain("review session");
    const unstamped = await read();
    expect(unstamped).toContain("2.3 by writer");
    expect(unstamped).not.toContain("Last plan change:");
  }, REAL_GIT_MS);
});

describe("ambiguous plan authors (real git)", () => {
  let repo: TestRepo;
  beforeAll(async () => {
    repo = joinedRepo("spec-ambiguous-author-");
    await publish(repo, () => ({ ops: [{ op: "update", path: specDocPath("alpha"), patch: { layout: RECORD_LAYOUT } }] }));
  });
  afterAll(() => repo.cleanup());

  test("rejects stamps from a different user, plan or version and multiple stamps on one edit", async () => {
    const stamp = (version: number, patch: Partial<SessionDoc> = {}) =>
      sessionDoc({ who: "spec-tests", spec: "alpha", planVersion: version, ref: legacyClaudeRef("editor-" + version), ...patch });
    const cases = [
      [stamp(2, { who: "Someone else" })],
      [stamp(3, { spec: "beta" })],
      [stamp(4, { planVersion: 3 })],
      [stamp(5), stamp(5, { ref: legacyClaudeRef("other") })],
      [stamp(6)],
    ];
    for (const [index, docs] of cases.entries()) {
      const version = index + 2;
      const edit = PLAN_INTENTS.task.plan({ spec: "alpha", action: "edit", phase: "2", task: "2.3", text: "Edit " + version });
      await publish(repo, view => {
        const change = edit(view);
        if (!("ops" in change)) return change;
        return { ...change, alongside: docs.map(doc => ({ op: "create", path: sessionDocPath(doc.ref), doc })) };
      });
      const pack = await contextPack(repo.dir, { mode: "execute", name: "alpha" }, contextDeps({ runner: isolatedRunner, now: () => NOW }));
      expect(pack).toContain("Board: live · plan v" + version);
      if (version === 6) expect(pack).toContain("Last plan change: v6 by spec-tests on mbp");
      else expect(pack).not.toContain("Last plan change:");
    }
  }, REAL_GIT_MS);
});

describe("a write tells the session the plan changed since it last saw it (real git)", () => {
  let repo: TestRepo;
  let memoryDir: string;

  function session(copy: WorkingCopy, id: string) {
    const deps = { runner: isolatedRunner, env: { CLAUDE_CODE_SESSION_ID: id }, now: () => NOW, memory: sessionPlanMemory(id, memoryDir) };
    return (...args: string[]) => Promise.resolve(phaseCommand(copy.dir, args, undefined, deps));
  }

  beforeAll(() => {
    repo = joinedRepo("spec-plan-changed-");
    memoryDir = mkdtempSync(join(tmpdir(), "spec-plan-changed-memory-"));
  });
  afterAll(() => {
    repo.cleanup();
    rmSync(memoryDir, { recursive: true, force: true });
  });

  test("its own change is never news; another session's is named once, before the result line, even on a refusal", async () => {
    const a = session(repo.clone("pr-a"), "sa");
    const b = session(repo.clone("pr-b"), "sb");

    expect(await a("set", "alpha", "3", "--title", "Renamed")).toStartWith("set: phase 3");
    expect(await b("add", "alpha", "Polish", "--needs", "3")).toStartWith("add: phase 4 — Polish");

    const heard = await a("deployed", "alpha", "2", "--date", "2026-11-12");
    expect(heard.split("\n")[0]).toBe("Plan changed since this session loaded it (v2 → v3): phase 4 added");
    expect(heard.split("\n").at(-1)).toBe("phase deployed: Phase 2 is not ticked; only a finished phase can be deployed");

    expect(await a("park", "alpha", "3", "Ship today?")).toStartWith("question: q1 open on phase 3");
    expect(await b("park", "alpha", "4", "Copy ok?")).toStartWith("question: q2 open on phase 4");
  }, REAL_GIT_MS);
});

describe("a pack tells the session the plan changed since its last pack (real git)", () => {
  let repo: TestRepo;
  let memoryDir: string;

  beforeAll(() => {
    repo = joinedRepo("spec-plan-changed-pack-");
    memoryDir = mkdtempSync(join(tmpdir(), "spec-plan-changed-pack-memory-"));
  });
  afterAll(() => {
    repo.cleanup();
    rmSync(memoryDir, { recursive: true, force: true });
  });

  test("under the Board line, once per version; the first pack only remembers", async () => {
    const deps = contextDeps({ runner: isolatedRunner, now: () => NOW, memory: sessionPlanMemory("sp", memoryDir) });
    const pack = () => contextPack(repo.dir, { mode: "resume", name: "alpha" }, deps).then((text) => text.split("\n").filter((line) => !line.startsWith("Card ")).slice(1, 3));
    expect(await pack()).toEqual(["Board: live · plan v1", ""]);

    const other = repo.clone("pr-b");
    const add = { runner: isolatedRunner, env: {}, now: () => NOW };
    expect(await phaseCommand(other.dir, ["add", "alpha", "Polish", "--needs", "3"], undefined, add)).toStartWith("add: phase 4 — Polish");

    expect(await pack()).toEqual(["Board: live · plan v2", "Plan changed since this session loaded it (v1 → v2): phase 4 added"]);
    expect(await pack()).toEqual(["Board: live · plan v2", ""]);
  }, REAL_GIT_MS);
});
