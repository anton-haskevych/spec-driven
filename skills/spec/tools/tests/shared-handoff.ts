import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { claimRef } from "../claims/remote-payload";
import { managedBoard } from "../commands/managed-board";
import { gitAt } from "../core/git";
import type { AsyncRunner, Runner } from "../core/run";
import { phaseDocPath } from "../plan/kinds";
import { SETTINGS_FILE } from "../playbook/settings";
import { serializeDoc } from "../record/document";
import { RECORD_LAYOUT, RECORD_REF } from "../record/layout";
import { gitRecordPort } from "../record/ref";
import { recordViewOf } from "../record/read";
import type { CycleEntryRequest } from "../runtime/codex/cycle-entry";
import { managedEnd } from "../runtime/codex/managed-end";
import { enterManaged } from "../runtime/codex/managed-entry";
import { runSharedHandoff, withSharedHandoffEvidence, type SharedHandoffRequest } from "../runtime/codex/shared-handoff";
import { sessionDocPath } from "../sessions/session-doc";
import { claimPath, target } from "./claims-managed-fixture";
import { checkClaudePairedJoined } from "./claude-paired-joined-fixture";
import type { TestRepo } from "./git-repo";
import { fixture, ports } from "./managed-entry";
import { joinedDocs, phaseDoc } from "./record-factories";
import { claimant, claudeSource } from "./runtime-claim-factories";
import { cannedGh, routeGh, stubRunner } from "./stub-runner";
import { joinedFiles } from "./tree";

const notePath = "docs/specs/alpha/in-flight/phase-1.md";
const note = "Continue after the handoff.\n";

export function joinedFixture(repo: TestRepo, runner: Runner, withNext = false, tasks?: ReturnType<typeof phaseDoc>["tasks"],
  docsPolicy: "main" | "branch" = "main") {
  const phase = phaseDoc({ ...(tasks && { tasks }), handoff: { note: "Previous.\n", by: "peer", at: "2026-11-11T21:00:00Z" } });
  const phases = withNext ? [phase, phaseDoc({ id: "2", needs: ["1"] })] : [phase];
  joinedFiles(repo, phases);
  repo.write(SETTINGS_FILE, "---\ndocs: " + docsPolicy + "\nboard:\n  record: on\n---\n");
  repo.commitAll("joined phase");
  repo.git("push", "-q", "origin", "main");
  const branch = "feat/alpha";
  repo.git("checkout", "-q", "-b", branch);
  repo.git("push", "-q", "origin", branch);
  const port = gitRecordPort(gitAt(repo.dir, runner));
  if (!port) throw Error("missing origin");
  const docs = joinedDocs(target.spec, phases, { layout: RECORD_LAYOUT });
  const files = Object.entries(docs).map(([path, data]) => ({ path, text: serializeDoc(data) }));
  const commit = port.commit({ kind: "absent" }, files, "join");
  if (!commit.ok) throw Error(commit.reason);
  expect(port.push(commit.value, { kind: "absent" }).kind).toBe("pushed");
  return { shared: true, generation: crypto.randomUUID(),
    target: { ...target, branch, head: repo.git("rev-parse", "HEAD"), docs: "main", defaultBranch: "main" } } as const;
}

export function sharedHandoffChecks(create: (prefix: string) => TestRepo, isolated: Runner, git: AsyncRunner) {
  describe("shared handoff after the joined note", () => {
    let repo: TestRepo;
    beforeEach(() => { repo = create("post-note-"); });
    afterEach(() => repo.cleanup());
    test("Claude preserves the claim if a project client arrives alongside an unrelated client", async () => {
      await checkClaudePairedJoined(repo, "inventory", isolated);
    }, 180_000);
    test("Claude publishes once if only an unrelated Codex thread arrives after the note", async () => {
      await checkClaudePairedJoined(repo, "external", isolated);
    }, 180_000);
  });
  const asyncRunner = cannedGh(git, [[["gh"], { stdout: "[]" }]]);
  const runner = routeGh(stubRunner([[["gh", "pr", "view", "feat/alpha"], { code: 1, stderr: "no pull requests found" }]]), isolated);
  describe.each(["branch", "main", "joined", "lost", "unrelated"] as const)("shared handoff %s", (scenario) => {
    let repo: TestRepo;
    beforeAll(() => { repo = create("shared-handoff-"); });
    afterAll(() => repo.cleanup());
    test("only the exact original receipt dispatches once across separate calls", async () => {
      const start = scenario === "joined" ? joinedFixture(repo, runner) : fixture(repo, scenario === "main" ? "main" : "branch");
      const own = scenario === "branch" ? { ...claimant, source: claudeSource } : claimant;
      const { cwd, board, claims } = ports(repo, own, start.generation, { runner, asyncRunner });
      const enter = async () => {
        if (scenario !== "main") return enterManaged(cwd, { ...start, action: "execute" }, { board, claims });
        const first = { ...start, action: "resume", orientationTurn: "turn-one" } as const;
        const result = await enterManaged(cwd, first, { board, claims });
        if (!result.ok || result.value.kind !== "orientation" || !result.value.confirmation) throw Error("orientation missing");
        return enterManaged(cwd, { ...first, action: "confirm", confirmed: true, confirmation: result.value.confirmation }, { board, claims });
      };
      const ready = await enter();
      if (!ready.ok) throw Error(ready.reason);
      if (ready.value.kind !== "ready") throw Error("entry missing");
      const { receipt, expected } = ready.value;
      let plan: SharedHandoffRequest["plan"] = { kind: "files" };
      if (scenario === "joined") {
        const read = await claims.read();
        if (!read.ok) throw Error(read.reason);
        const phaseVersion = recordViewOf(read.value.plans.record)?.version(phaseDocPath(target.spec, target.phase));
        if (!phaseVersion) throw Error("missing initial phase");
        const result = await managedBoard(cwd, { ...target, generation: start.generation, action: "note", note, phaseVersion, expected },
          { ...board, read: claims.read, holder: claims.holder });
        if (!result.ok) throw Error(result.reason);
        if (result.value.kind !== "landed") throw Error("missing note");
        plan = { kind: "joined", recordHead: result.value.sha };
      } else {
        repo.write(notePath, note);
        if (scenario === "unrelated") repo.write("src/alpha.ts", "another change");
        repo.commitAll("phase handoff");
      }
      const input = { ...start, cwd, runtime: own.source.runtime, expectedOwn: own, revision: "fixture",
        codexRoot: "/codex", claudeRoot: "/claude", action: "handoff", head: repo.git("rev-parse", "HEAD"), receipt, note, plan } as const;
      const calls: CycleEntryRequest[] = [];
      const deps = { ...claims, installations: board.installations, inspectCandidate: board.inspectCandidate,
        async read() {
          const result = await claims.read();
          if (result.ok) result.value.snapshot.sessions = result.value.snapshot.sessions.map((row) => ({ ...row, status: "busy" }));
          return result;
        },
        async cycle(request: CycleEntryRequest) {
          calls.push(request);
          if (request.operation.action !== "handoff") throw Error("unexpected operation");
          if (scenario === "lost") throw Error(cwd);
          return managedEnd(cwd, request.operation, claims);
        },
      };
      const before = repo.git("ls-remote", "origin");
      const send = (change: Partial<SharedHandoffRequest> = {}) => runSharedHandoff(JSON.parse(JSON.stringify({ ...input, ...change })), { ...deps });
      if (scenario === "unrelated") {
        expect((await send()).ok).toBeFalse();
        repo.write("src/alpha.ts", "code");
        repo.commitAll("hide unrelated history from the final tree diff");
        expect((await send({ head: repo.git("rev-parse", "HEAD") })).ok).toBeFalse();
        expect(calls).toHaveLength(0);
        expect(repo.git("ls-remote", "origin")).toBe(before);
        expect(existsSync(join(cwd, claimPath))).toBeTrue();
        return;
      }
      for (const change of [{ generation: crypto.randomUUID() }, { expectedOwn: { ...own, id: "peer" } },
        { receipt: { ...receipt, nonce: "peer" } }, { target: { ...input.target, phase: "2" } }]) {
        expect((await send(change)).ok).toBeFalse();
      }
      if (scenario === "branch") {
        const widened = { ...input, also: ["beta"] };
        expect((await runSharedHandoff(widened, deps)).ok).toBeFalse();
        expect((await send({ note: "stale" })).ok).toBeFalse();
        expect((await runSharedHandoff(input, { ...deps, read: claims.read })).ok).toBeFalse();
      }
      if (scenario === "joined" && receipt.registration.kind === "registered") {
        const stale = { kind: "joined", recordHead: receipt.registration.sha } as const;
        const refused = await withSharedHandoffEvidence(() => send({ plan: stale }));
        expect(refused.result.ok).toBeFalse();
        expect(refused.refusal).toEqual({ stage: "current-scope" });
        const unreadable = await withSharedHandoffEvidence(() => runSharedHandoff(input, {
          ...deps, async read() { return { ok: false, reason: cwd }; },
        }));
        expect(unreadable.refusal).toEqual({ stage: "board-read" });
        expect(JSON.stringify(unreadable)).not.toContain(cwd);
        expect((await send({ plan: { kind: "files" } })).ok).toBeFalse();
      }
      expect(calls).toHaveLength(0);
      expect(repo.git("ls-remote", "origin")).toBe(before);
      const { result: outcome, refusal } = await withSharedHandoffEvidence(send);
      expect(refusal).toEqual(scenario === "lost" ? { stage: "cycle", threw: true } : undefined);
      expect(calls).toHaveLength(1);
      expect(calls[0]?.operation).toEqual({ action: "handoff", generation: start.generation,
        request: { ...target, head: input.head, defaultBranch: "main", docs: input.target.docs, note, plan, expected } });
      expect(JSON.stringify(outcome)).not.toContain(cwd);
      if (scenario === "lost") {
        expect(outcome).toMatchObject({ ok: false, reason: expect.stringContaining("reconcile") });
        expect(repo.git("ls-remote", "origin")).toBe(before);
        expect(existsSync(join(cwd, claimPath))).toBeTrue();
      } else {
        if (!outcome.ok) throw Error(outcome.reason);
        expect(outcome.value).toMatchObject({ kind: "unopened", branch: input.target.branch });
        expect(repo.git("ls-remote", "origin", claimRef(target.spec, target.phase))).toBe("");
        const remote = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
        expect(remote("rev-parse", input.target.branch)).toBe(input.head);
        if (scenario === "joined") expect(remote("ls-tree", input.head, "--", notePath)).toBe("");
        else expect(remote("show", (scenario === "main" ? "main" : input.target.branch) + ":" + notePath)).toBe(note.trim());
        if (scenario !== "branch") expect(remote("ls-tree", RECORD_REF, "--", sessionDocPath(own))).toBe("");
      }
      expect((await send()).ok).toBeFalse();
      expect(calls).toHaveLength(1);
    }, 90_000);
  });
}
