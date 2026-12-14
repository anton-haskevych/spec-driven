import { expect } from "bun:test";
import { existsSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { claimOriginKey } from "../claims/managed-store";
import { payloadCommit } from "../claims/remote";
import { claimRef } from "../claims/remote-payload";
import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { validateRecordDoc } from "../plan/kinds";
import { PLAN_INTENTS } from "../plan/plan-intents";
import { gitRecordPort } from "../record/ref";
import { writeRecord } from "../record/write";
import { inspectCandidate } from "../runtime/codex/candidate";
import type { runCoordinationRequest } from "../runtime/codex/coordination-request";
import { CLAUDE_CODE_SOURCE } from "../sessions/own";
import { nativeThread } from "./codex-fixture";
import type { TestRepo } from "./git-repo";
import { checkInstalledRestart } from "./installed-restart-fixture";
import { seedFeedback, selectedFeedback } from "./managed-feedback";
import { copyCandidateFiles } from "./packaged-entry-fixture";
import { claimDocument } from "./runtime-claim-factories";
import { joinedFixture } from "./shared-handoff";
import { createTree } from "./tree";

function filePhases(repo: TestRepo, branch: string) {
  seedFeedback(repo);
  const phases = ["1", "2a"];
  repo.write("docs/specs/_playbook/settings.md", "---\ndocs: main\nboard:\n  record: on\n---\n");
  repo.write("docs/specs/alpha/CLAUDE.md", "---\nowner: spec-tests\n---\n# Alpha\n");
  repo.write("docs/specs/alpha/progress.md", phases.map(id => "- [ ] Phase " + id + " — Work (phases/phase-" + id + ".md)\n").join(""));
  for (const id of phases) {
    repo.write("docs/specs/alpha/phases/phase-" + id + ".md", "---\nneeds: []\n---\n# Phase " + id + "\n");
    repo.write("docs/specs/alpha/in-flight/phase-" + id + ".md", "Continue phase " + id + ".\n");
  }
  repo.commitAll("two available phases");
  repo.git("push", "-q", "origin", "main");
  repo.git("switch", "-qc", branch);
  repo.write("src/alpha.ts", "code\n");
  repo.commitAll("work");
  repo.git("push", "-q", "origin", branch);
}

export async function managedOrientationChecks(repo: TestRepo, runner: Runner, scenario: "resume" | "alternative" | "execute" | "joined" | "sync") {
  const tree = createTree("ma-");
  try {
    const home = realpathSync(tree.root);
    const root = join(home, "codex-package");
    copyCandidateFiles(root);
    const assets = inspectCandidate(root);
    if (!assets.ok) throw Error(assets.reason);
    const { version, revision } = assets.value;
    const spec = "alpha";
    const branch = "feat/alpha";
    const mode = scenario === "execute" ? "execute" : "resume";
    if (scenario === "joined") joinedFixture(repo, runner, true);
    else filePhases(repo, branch);
    if (scenario === "sync") {
      for (const current of ["main", branch]) {
        repo.git("switch", "-q", current);
        repo.write("docs/specs/alpha/in-flight/phase-1.md", "Same note on two different commits.\n");
        repo.commitAll("publish docs separately");
        repo.git("push", "-q", "origin", current);
      }
    }
    const git = gitAt(repo.dir, runner);
    const origin = claimOriginKey(git);
    if (!origin.ok || !origin.value) throw Error("no origin");
    const installations = [
      { source: CLAUDE_CODE_SOURCE, candidate: { root: join(home, "claude-package"), version, revision } },
      { source: LOCAL_CODEX, candidate: { root, version, revision } },
    ];
    repo.write(".git/spec-board/writer-floor.json", JSON.stringify({
      schemaVersion: 1, generation: crypto.randomUUID(), installations, originKey: origin.value,
    }));
    await checkInstalledRestart(repo, home, assets.value, async ({ sessionId, cwd, bin, replies }) => {
      const command = join(root, "skills/spec/tools/runtime/codex/coordination-request.ts");
      const state = join(cwd, ".git/spec-board");
      const chosen = scenario === "alternative" ? "2a" : "1";
      const claim = join(state, "claims/alpha#" + chosen + ".json");
      const alias = mode === "execute" || scenario === "joined";
      const name = alias ? "spec-" + mode : "spec";
      const skill = { type: "skill", name: "spec-driven:" + name, path: join(root, "skills", name, "SKILL.md") };
      const request = { type: "text", text: alias ? spec : mode + " " + spec };
      const items: unknown[] = [{ type: "userMessage", id: "request", content: [skill, request] }];
      const first = { id: "original", status: "inProgress", items };
      const turns = [first];
      const thread = { ...nativeThread(sessionId, cwd).thread, status: { type: "active", activeFlags: [] },
        threadSource: null, ephemeral: false, turns };
      let lockedReads = 0;
      replies["thread/read"] = () => {
        if (existsSync(claim + ".lock")) lockedReads++;
        return { thread };
      };
      replies["thread/turns/list"] = ({ limit }: { limit: number }) => ({
        data: turns.toReversed().slice(0, limit).map(({ id, status }) => ({ id, status })), nextCursor: null,
      });
      async function invoke(...args: string[]) {
        const child = Bun.spawn([process.execPath, command, ...args], { cwd, stdout: "pipe", stderr: "pipe", timeout: 100_000,
          env: { HOME: home, TMPDIR: home, PATH: bin + ":" + process.env.PATH, CODEX_THREAD_ID: sessionId,
            GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_ALLOW_PROTOCOL: "file",
            GIT_AUTHOR_NAME: "spec-tests", GIT_AUTHOR_EMAIL: "fixture@example.com",
            GIT_COMMITTER_NAME: "spec-tests", GIT_COMMITTER_EMAIL: "fixture@example.com" },
        });
        const [out, error, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
        const result: Awaited<ReturnType<typeof runCoordinationRequest>> = JSON.parse(out);
        expect(code, error + out).toBe(result.ok ? 0 : 1);
        return result;
      }
      const refs = () => repo.git("ls-remote", "origin");
      const original = refs();
      const entries = () => readdirSync(state).filter(name => name.startsWith("entry-")).sort();
      expect((await invoke(mode, spec, "1")).ok).toBeFalse();
      expect(entries()).toEqual([]);
      const args = [mode, spec];
      if (mode === "resume") {
        const preview = await invoke(...args);
        if (!preview.ok) throw Error(preview.reason);
        if (preview.value.kind !== "orientation") throw Error("no orientation");
        const { finalAnswer, commentary } = preview.value;
        expect(finalAnswer).toContain("Resume alpha phase 1");
        expect(commentary).toContain("Stage A");
        expect(finalAnswer).not.toMatch(/Pickup check|Yes, resume/);
        expect(refs()).toBe(original);
        expect(existsSync(claim)).toBeFalse();
        const prior = () => entries().map(name => readFileSync(join(state, name), "utf8"));
        const saved = prior();
        first.status = "completed";
        items.push({ id: "question", type: "agentMessage", phase: "final_answer", text: finalAnswer });
        const answer = { type: "text", text: "Phase 2a?" };
        turns.push({ id: "confirm", status: "inProgress", items: [{ type: "userMessage", id: "approval", content: [answer] }] });
        args.unshift("reply");
        expect((await invoke(...args)).ok).toBeFalse();
        answer.text = scenario === "alternative" ? "Actually, let’s do phase 2a first." : "Sounds good!";
        expect((await invoke(...args, "1")).ok).toBeFalse();
        if (scenario === "sync") {
          expect(finalAnswer).toContain("Yes, sync");
          expect((await invoke(...args)).ok).toBeFalse();
          expect(refs()).toBe(original);
          expect(prior()).toEqual(saved);
          const old = repo.git("rev-parse", "HEAD");
          answer.text = "Yes, sync";
          const synced = await invoke(...args);
          if (!synced.ok) throw Error(synced.reason);
          const head = repo.git("rev-parse", "HEAD");
          expect(synced.value).toMatchObject({ kind: "reorient", head });
          expect(head).not.toBe(old);
          expect(refs()).toBe(original.replace(old, head));
          expect(existsSync(claim)).toBeFalse();
          expect((await invoke(...args)).ok).toBeFalse();
          expect(refs()).toBe(original.replace(old, head));
          return;
        }
        if (scenario === "joined") {
          const port = gitRecordPort(git);
          if (!port) throw Error("missing joined plan");
          const edit = PLAN_INTENTS.task.plan({ spec, action: "add", phase: "1", texts: ["Added after orientation"] });
          const updated = await writeRecord(port, edit, { validate: validateRecordDoc });
          if (updated.kind !== "landed") throw Error(updated.kind);
          const changed = refs();
          expect((await invoke(...args)).ok).toBeFalse();
          expect(refs()).toBe(changed);
          expect(prior()).toEqual(saved);
          expect(existsSync(claim)).toBeFalse();
          turns.at(-1)!.status = "completed";
          const next: typeof first = { id: "fresh", status: "inProgress", items: [
            { type: "userMessage", id: "new-input", content: [skill, request] },
          ] };
          turns.push(next);
          const refreshed = await invoke(mode, spec);
          if (!refreshed.ok || refreshed.value.kind !== "orientation") throw Error("missing new orientation");
          expect(refreshed.value.finalAnswer).toBe(finalAnswer);
          expect(refs()).toBe(changed);
          next.status = "completed";
          next.items.push({ id: "fresh-question", type: "agentMessage", phase: "final_answer", text: refreshed.value.finalAnswer });
          turns.push({ id: "fresh-reply", status: "inProgress", items: [{ type: "userMessage", id: "new-answer", content: [answer] }] });
          const accepted = await invoke(...args);
          if (!accepted.ok) throw Error(accepted.reason);
          expect(accepted.value).toMatchObject({ kind: "working", plan: "joined", pack: expect.stringContaining("Added after orientation") });
          expect(refs()).toContain(claimRef(spec, "1"));
          expect(refs()).not.toContain(claimRef(spec, "2"));
          return;
        }
        const other = claimDocument({ ref: { source: LOCAL_CODEX, id: "peer" }, spec, phase: chosen });
        const peer = payloadCommit(git, JSON.stringify({ ...other.record, holder: { host: "peer", user: "another" } }));
        if (!peer.ok) throw Error(peer.reason);
        const ref = claimRef(spec, chosen);
        repo.git("push", "-q", "origin", peer.value + ":" + ref);
        const occupied = refs();
        expect((await invoke(...args)).ok).toBeFalse();
        expect(refs()).toBe(occupied);
        expect(prior()).toEqual(saved);
        repo.git("--git-dir", repo.origin, "update-ref", "-d", ref, peer.value);
      }
      expect(refs()).toBe(original);
      const started = await invoke(...args);
      if (!started.ok) throw Error(started.reason);
      expect(started.value).toMatchObject({ kind: "working", plan: "files", selectedPhase: chosen });
      expect(started.value).toMatchObject({ pack: expect.stringContaining("Picked: Phase " + chosen + " —") });
      expect(turns).toHaveLength(mode === "execute" ? 1 : 2);
      expect(lockedReads).toBeGreaterThan(0);
      expect(refs()).toContain(claimRef(spec, chosen));
      expect(refs()).not.toContain(claimRef(spec, chosen === "1" ? "2a" : "1"));
      expect(JSON.parse(readFileSync(claim, "utf8"))).toMatchObject({ ref: { id: sessionId, source: LOCAL_CODEX } });
      const held = refs();
      const current = turns.at(-1)!;
      await selectedFeedback({ root, home, bin, cwd, sessionId, replies, current }, chosen);
      expect(refs()).toBe(held);
      expect((await invoke(...args)).ok).toBeFalse();
      expect(refs()).toBe(held);
    });
  } finally { tree.cleanup(); }
}
