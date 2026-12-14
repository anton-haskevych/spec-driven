import { expect } from "bun:test";
import { existsSync, readFileSync, readdirSync, realpathSync, rmSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { claimOriginKey } from "../claims/managed-store";
import { payloadCommit } from "../claims/remote";
import { claimRef } from "../claims/remote-payload";
import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { inspectCandidate } from "../runtime/codex/candidate";
import { nativeThread } from "./codex-fixture";
import type { TestRepo } from "./git-repo";
import { checkInstalledRestart } from "./installed-restart-fixture";
import { copyCandidateFiles } from "./packaged-entry-fixture";
import { claimDocument } from "./runtime-claim-factories";
import { createTree } from "./tree";

export async function managedTargetChecks(repo: TestRepo, runner: Runner) {
  const tree = createTree("mt-");
  try {
    const home = realpathSync(tree.root);
    const root = join(home, "codex-package");
    copyCandidateFiles(root);
    const assets = inspectCandidate(root);
    if (!assets.ok) throw Error(assets.reason);
    const spec = "alpha";
    const branch = "feat/alpha";
    const phases = ["1", "2a"];
    repo.write("docs/specs/alpha/CLAUDE.md", "---\nowner: spec-tests\n---\n# Alpha\n");
    repo.write("docs/specs/alpha/progress.md", phases.map(id => "- [ ] Phase " + id + " — Work (phases/phase-" + id + ".md)\n").join(""));
    for (const phase of phases)
      repo.write("docs/specs/alpha/phases/phase-" + phase + ".md", "---\nneeds: []\n---\n# Phase " + phase + "\n");
    repo.commitAll("publish independent phases");
    repo.git("push", "-q", "origin", "main");
    repo.git("switch", "-qc", branch);
    repo.git("push", "-q", "origin", branch);
    const git = gitAt(repo.dir, runner);
    const key = claimOriginKey(git);
    if (!key.ok || !key.value) throw Error("no claim origin");
    await checkInstalledRestart(repo, home, assets.value, async ({ sessionId, cwd, bin, replies }) => {
      const script = join(root, "skills/spec/tools/tests/managed-target-child.ts");
      const thread = { ...nativeThread(sessionId, cwd).thread, status: { type: "active", activeFlags: [] },
        threadSource: null, ephemeral: false };
      const turn = { id: "first", status: "inProgress" };
      replies["thread/turns/list"] = { data: [turn], nextCursor: null };
      const claims = join(cwd, ".git/spec-board/claims");
      const snapshot = () => ({
        refs: repo.git("ls-remote", "origin"), status: repo.git("status", "--porcelain"),
        claims: readdirSync(claims).map(name => [name, readFileSync(join(claims, name), "utf8")]),
      });
      async function resolve(name: string, text: string, args: string[], steer = false) {
        const before = snapshot();
        const signal = join(home, "steer");
        const skill = { type: "skill", name: "spec-driven:" + name, path: join(root, "skills", name, "SKILL.md") };
        replies["thread/read"] = () => {
          const input = { type: "text", text: existsSync(signal) ? "different request" : text };
          const item = { id: "first-request", type: "userMessage", content: [skill, input] };
          return { thread: { ...thread, turns: [{ ...turn, items: [item] }] } };
        };
        const child = Bun.spawn([process.execPath, script, steer ? "steer" : "observe", ...args], {
          cwd, stdout: "pipe", stderr: "pipe", timeout: 30_000, env: {
            HOME: home, TMPDIR: home, PATH: bin + ":" + process.env.PATH, CODEX_THREAD_ID: sessionId,
            GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_ALLOW_PROTOCOL: "file",
            GIT_AUTHOR_NAME: "spec-tests", GIT_AUTHOR_EMAIL: "spec-tests@example.com",
          },
        });
        const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
        expect(code, err + out).toBe(0);
        if (steer) rmSync(signal);
        expect(snapshot()).toEqual(before);
        expect(readdirSync(join(cwd, ".git/spec-board")).some(path => path.startsWith("entry-") || path === "writer-floor.json")).toBeFalse();
        return JSON.parse(out);
      }
      expect(await resolve("spec", "execute alpha", ["execute", spec])).toMatchObject({
        ok: true, current: true, request: "execute alpha", target: { spec, phase: "1", choice: "ready", ownership: "unclaimed" },
      });
      expect(await resolve("spec-resume", "alpha phase 2a", ["resume", spec, "phase", "2a"])).toMatchObject({
        ok: true, current: true, request: "alpha phase 2a", target: { spec, phase: "2a", choice: "explicit" },
      });
      expect(await resolve("spec", "execute alpha", ["execute", spec, "1"])).toMatchObject({ ok: false });
      expect(await resolve("spec", "resume alpha", ["resume", spec], true)).toMatchObject({ ok: true, current: false });
      const ref = { source: LOCAL_CODEX, id: sessionId };
      const claim = claimDocument({ ref, spec, phase: "2a", branch, workspace: cwd });
      const record = { ...claim.record, claimGeneration: crypto.randomUUID(), holder: { user: "spec-tests", host: hostname() } };
      const commit = payloadCommit(git, JSON.stringify(record));
      if (!commit.ok) throw Error(commit.reason);
      repo.git("push", "-q", "origin", commit.value + ":" + claimRef(spec, "2a"));
      expect(await resolve("spec", "resume alpha", ["resume", spec])).toMatchObject({ ok: false });
      repo.write(".git/spec-board/claims/alpha#2a.json", JSON.stringify({ ...record, originKey: key.value, originClaimSha: commit.value }));
      expect(await resolve("spec-execute", spec, ["execute", spec])).toMatchObject({
        ok: true, current: true, target: { spec, phase: "2a", choice: "held", ownership: "self" },
      });
    });
  } finally { tree.cleanup(); }
}
