import { expect } from "bun:test";
import { existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { claimOriginKey } from "../claims/managed-store";
import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { phaseDocPath, specDocPath } from "../plan/kinds";
import { RECORD_REF } from "../record/layout";
import type { confirmActiveClaudePlan, prepareActiveClaudePlan } from "../runtime/claude/active-plan";
import { inspectCandidate } from "../runtime/codex/candidate";
import { CLAUDE_CODE_SOURCE, legacyClaudeRef } from "../sessions/own";
import { sessionDocPath } from "../sessions/session-doc";
import { activeBoardDrift } from "./active-board-drift";
import { activeJoinChecks } from "./active-plan-join";
import { activePlanRefresh } from "./active-plan-refresh";
import { nativeTurns } from "./claude-handoff-authority-fixture";
import type { TestRepo } from "./git-repo";
import { checkInstalledRestart } from "./installed-restart-fixture";
import { SPEC } from "./join-fixtures";
import { copyCandidateFiles } from "./packaged-entry-fixture";
import { createTree } from "./tree";

export async function activePlanChecks(repo: TestRepo, runner: Runner, mode: "edit" | "join" | "lost" | "drift" | "refresh" = "edit") {
  const tree = createTree("ca-plan-");
  try {
    const home = realpathSync(tree.root);
    const root = join(home, "codex-package");
    const claudeRoot = join(home, "claude-package");
    copyCandidateFiles(root);
    const assets = inspectCandidate(root);
    if (!assets.ok) throw Error(assets.reason);
    const { version, revision } = assets.value;
    const git = gitAt(repo.dir, runner);
    const origin = claimOriginKey(git);
    if (!origin.ok || !origin.value) throw Error("missing local origin");
    const installations = [
      { source: CLAUDE_CODE_SOURCE, candidate: { root: claudeRoot, version, revision } },
      { source: LOCAL_CODEX, candidate: { root, version, revision } },
    ];
    const generation = crypto.randomUUID();
    const floor = JSON.stringify({ schemaVersion: 1, generation, installations, originKey: origin.value });
    repo.write(".git/spec-board/writer-floor.json", floor);
    await checkInstalledRestart(repo, home, assets.value, async ({ cwd, bin, session, sessionPath, replies }) => {
      replies["thread/loaded/list"] = { data: [], nextCursor: null };
      const sessionId = crypto.randomUUID();
      const own = legacyClaudeRef(sessionId);
      const live = JSON.stringify({ ...session, sessionId, status: "busy" });
      writeFileSync(sessionPath, live);
      const log = tree.write(".claude/projects/-fixture/" + sessionId + ".jsonl", "");
      const turns = nativeTurns(log, cwd, sessionId);
      const main = join(claudeRoot, "skills/spec/tools/spec.ts");
      const preload = join(claudeRoot, "skills/spec/tools/tests/active-plan-child.ts");
      const remote = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
      const refs = () => remote("show-ref");
      const before = refs();
      const base = remote("rev-parse", "main");
      const invoke = async (step: string, turn = "", command: "join" | "edit" = mode === "edit" ? "edit" : "join") => {
        const child = Bun.spawn([process.execPath, "--preload", preload, main, "context", "-"], {
          cwd, stdin: Buffer.from((command === "edit" ? "update " : "join ") + SPEC + "\n"), stdout: "pipe", stderr: "pipe", timeout: 45_000, env: {
            FIXTURE_MODE: command,
            HOME: home, TMPDIR: home, PATH: bin + ":" + process.env.PATH, GIT_CONFIG_GLOBAL: "/dev/null",
            GIT_CONFIG_NOSYSTEM: "1", GIT_ALLOW_PROTOCOL: "file", GIT_AUTHOR_NAME: "spec-tests", GIT_AUTHOR_EMAIL: "fixture@example.com",
            GIT_COMMITTER_NAME: "spec-tests", GIT_COMMITTER_EMAIL: "fixture@example.com", FIXTURE_STEP: step, FIXTURE_TURN: turn,
          },
        });
        const [out, errors, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
        expect(code, errors + out).toBe(0);
        expect(existsSync(join(cwd, ".git/spec-board/workspace.lock"))).toBeFalse();
        const result: Awaited<ReturnType<typeof prepareActiveClaudePlan | typeof confirmActiveClaudePlan>> = JSON.parse(out);
        return result;
      };
      if (mode === "refresh") return activePlanRefresh(repo, { turns, invoke, own });
      if (mode === "drift") return activeBoardDrift(repo, runner, { bin, own, turns, invoke, replies, root, revision, home, cwd });
      if (mode !== "edit") return activeJoinChecks(repo, { bin, own, turns, invoke, mode });
      const tip = remote("rev-parse", RECORD_REF);
      const preview = async () => {
        turns.user("update " + SPEC);
        const result = await invoke("question");
        if (!result.ok || typeof result.value !== "string") throw Error(result.ok ? "missing question" : result.reason);
        expect(result.value).toContain("Approved wording");
        expect(result.value).toContain(tip);
        expect(refs()).toBe(before);
        return result.value;
      };
      turns.final((await preview()) + " Changed");
      expect((await invoke("approve", turns.user("Yes, update this plan"))).ok).toBeFalse();
      turns.final("No changes made.");
      turns.final(await preview());
      expect((await invoke("approve", turns.user("Yes"))).ok).toBeFalse();
      turns.final("Approval was not exact.");
      turns.final(await preview());
      const withdrawn = turns.user("Yes, update this plan");
      expect((await invoke("withdraw", withdrawn)).ok).toBeFalse();
      expect((await invoke("approve", withdrawn)).ok).toBeFalse();
      expect(refs()).toBe(before);
      turns.final("The approval was withdrawn.");
      turns.final(await preview());
      const reply = turns.user("Yes, update this plan");
      for (const [step, id] of [["decline", reply], ["mutate", reply], ["approve", crypto.randomUUID()], ["replace", reply]] as const) {
        expect((await invoke(step, id)).ok).toBeFalse();
        writeFileSync(sessionPath, live);
        expect(refs()).toBe(before);
      }
      const result = await invoke("approve", reply);
      if (!result.ok) throw Error(result.reason);
      const landed = remote("rev-parse", RECORD_REF);
      expect(result).toMatchObject({ value: { kind: "landed", sha: landed }, attemptedBy: { ref: own } });
      expect(remote("rev-parse", landed + "^")).toBe(tip);
      const doc = (path: string) => JSON.parse(remote("show", landed + ":" + path));
      expect(doc(specDocPath(SPEC)).planVersion).toBe(2);
      expect(doc(phaseDocPath(SPEC, "2")).tasks).toMatchObject([{ text: "Approved wording" }, { text: "Beta" }]);
      expect(doc(sessionDocPath(own))).toMatchObject({ ref: own, planVersion: 2 });
      expect((await invoke("approve", reply)).ok).toBeFalse();
      expect(remote("rev-parse", RECORD_REF)).toBe(landed);
      expect(remote("rev-parse", "main")).toBe(base);
      expect(readFileSync(join(cwd, ".git/spec-board/writer-floor.json"), "utf8")).toBe(floor);
      expect(repo.git("status", "--porcelain")).toBe("");
    });
  } finally { tree.cleanup(); }
}
