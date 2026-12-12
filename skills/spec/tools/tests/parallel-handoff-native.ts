import { expect } from "bun:test";
import { existsSync, readFileSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { claimOriginKey } from "../claims/managed-store";
import { CLAIM_REFS, claimRef } from "../claims/remote-payload";
import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { prBranch } from "../plan/docs/pr-doc";
import { phaseDocPath } from "../plan/kinds";
import { RECORD_REF } from "../record/layout";
import { inspectCandidate } from "../runtime/codex/candidate";
import type { ManagedInvocation, runManagedInvocation } from "../runtime/codex/managed-invocation";
import { CLAUDE_CODE_SOURCE, sessionDocPath } from "../sessions/session-doc";
import { nativeThread } from "./codex-fixture";
import { claudePort } from "./cross-host-trial-ports";
import type { TestRepo } from "./git-repo";
import { checkInstalledRestart } from "./installed-restart-fixture";
import { copyCandidateFiles } from "./packaged-entry-fixture";
import { createTree } from "./tree";

export async function activePeers(repo: TestRepo, runner: Runner) {
  const first = repo.clone("claude");
  const second = repo.clone("codex");
  first.git("switch", "-q", "--track", "origin/feat/alpha");
  const branch = prBranch("alpha", "B");
  second.git("switch", "-q", "--track", "origin/" + branch);
  const remote = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
  const cwd = realpathSync(second.dir);
  const tree = createTree("peer-");
  try {
    const home = realpathSync(tree.root);
    const root = join(home, "codex-package");
    copyCandidateFiles(root);
    const assets = inspectCandidate(root);
    if (!assets.ok) throw Error(assets.reason);
    await checkInstalledRestart(first, home, assets.value, async host => {
      const { bin, replies, sessionId: id } = host;
      const claude = { ...assets.value, root: join(home, "claude-package") };
      const installations = [{ source: CLAUDE_CODE_SOURCE, candidate: claude }, { source: LOCAL_CODEX, candidate: assets.value }];
      const generations = [crypto.randomUUID(), crypto.randomUUID()];
      for (const [i, copy] of [first, second].entries()) {
        const origin = claimOriginKey(gitAt(copy.dir, runner));
        if (!origin.ok) throw Error(origin.reason);
        copy.write(".git/spec-board/writer-floor.json", JSON.stringify({
          schemaVersion: 1, generation: generations[i], installations, originKey: origin.value,
        }));
      }
      writeFileSync(join(bin, "gh"), "#!/bin/sh\necho 'no pull requests found' >&2\nexit 1\n");
      const actor = claudePort(host, id, generations[0]!, claude);
      const turns: { id: string; status: string; items: unknown[] }[] = [];
      replies["thread/loaded/list"] = { data: [id], nextCursor: null };
      replies["thread/read"] = { thread: { ...nativeThread(id, cwd).thread, status: { type: "active", activeFlags: [] }, turns } };
      replies["thread/turns/list"] = ({ limit }: { limit: number }) => ({
        data: turns.toReversed().slice(0, limit).map(({ id, status }) => ({ id, status })), nextCursor: null,
      });
      const catalog = (name: string) => ({ name: "spec-driven:" + name, path: join(root, "skills", name, "SKILL.md"),
        pluginId: "spec-driven@spec-driven-marketplace", enabled: true });
      replies["skills/list"] = ({ cwds: [cwd] }: { cwds: string[] }) => ({ data: [
        { cwd, skills: ["spec", "spec-execute", "spec-handoff"].map(catalog), errors: [] },
      ] });
      function select(mode: "execute" | "handoff") {
        const last = turns.at(-1);
        if (last) last.status = "completed";
        const { name, path } = catalog("spec-" + mode);
        const content = [{ type: "skill", name, path }, { type: "text", text: "alpha 2" }];
        turns.push({ id: mode, status: "inProgress", items: [{ type: "userMessage", id: "request-" + mode, content }] });
      }
      async function invoke(input: ManagedInvocation) {
        const module = join(root, "skills/spec/tools/runtime/codex/managed-invocation.ts");
        const script = "const api=await import(process.argv[1]);console.log(JSON.stringify(await api.runManagedInvocation(JSON.parse(process.argv[2]))));";
        const child = Bun.spawn([process.execPath, "-e", script, module, JSON.stringify(input)], {
          cwd, stdout: "pipe", stderr: "pipe", timeout: 130_000, env: {
            HOME: home, TMPDIR: home, PATH: bin + ":" + process.env.PATH, CODEX_THREAD_ID: id,
            GIT_ALLOW_PROTOCOL: "file", GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1",
            GIT_AUTHOR_NAME: "spec-tests", GIT_AUTHOR_EMAIL: "tests@example.com",
            GIT_COMMITTER_NAME: "spec-tests", GIT_COMMITTER_EMAIL: "tests@example.com",
          },
        });
        const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
        expect(code, err + out).toBe(0);
        const result: Awaited<ReturnType<typeof runManagedInvocation>> = JSON.parse(out);
        return result;
      }
      select("execute");
      expect(await actor.orient(false)).toContain("Continue A.");
      expect(await actor.confirm(false)).toContain("Continue A.");
      const dir = join(first.dir, ".git");
      const file = readdirSync(dir).find(name => name.startsWith("spec-driven-peer-"));
      if (!file) throw Error("missing active Claude peer binding");
      const path = join(dir, file);
      const stamp = readFileSync(path, "utf8");
      const execute = { action: "execute", spec: "alpha", phase: "2" } as const;
      const initial = remote("show-ref");
      writeFileSync(path, "{}");
      expect((await invoke(execute)).ok).toBeFalse();
      writeFileSync(path, stamp);
      expect(remote("show-ref")).toBe(initial);
      const ready = await invoke(execute);
      if (!ready.ok) throw Error(ready.reason);
      expect(ready.value).toMatchObject({ kind: "working", plan: "joined" });
      for (const [i, source] of [CLAUDE_CODE_SOURCE, LOCAL_CODEX].entries()) {
        const ref = { source, id };
        expect(JSON.parse(remote("log", "-1", "--format=%B", claimRef("alpha", String(i + 1))))).toMatchObject({ ref });
        expect(JSON.parse(remote("show", RECORD_REF + ":" + sessionDocPath(ref)))).toMatchObject({ ref });
      }
      const held = remote("show-ref");
      const peer = sessionDocPath({ source: LOCAL_CODEX, id });
      const preserved = () => [
        remote("rev-parse", claimRef("alpha", "2")),
        remote("show", RECORD_REF + ":" + peer),
        readFileSync(join(cwd, ".git/spec-board/claims/alpha#2.json"), "utf8"),
      ];
      const prior = preserved();
      const active = turns.at(-1)!;
      active.id = "different";
      const note = "Claude finished its part.\n";
      await expect(actor.publish(note, true)).rejects.toThrow();
      expect(remote("show-ref")).toBe(held);
      active.id = "execute";
      await actor.publish(note, true);
      expect(preserved()).toEqual(prior);
      const phase = phaseDocPath("alpha", "1");
      const firstNote = remote("show", RECORD_REF + ":" + phase);
      expect(JSON.parse(firstNote)).toMatchObject({ handoff: { note, actor: { ref: { source: CLAUDE_CODE_SOURCE, id } } } });
      expect(remote("ls-tree", RECORD_REF, "--", sessionDocPath({ source: CLAUDE_CODE_SOURCE, id }))).toBe("");
      select("handoff");
      const request = { spec: "alpha", phase: "2", note: "Codex finished its part.\n" };
      const preview = await invoke({ ...request, action: "handoff" });
      if (!preview.ok) throw Error(preview.reason);
      if (preview.value.kind !== "publication") throw Error("expected handoff question");
      const prompt = turns.at(-1)!;
      prompt.status = "completed";
      prompt.items.push({ id: "question", type: "agentMessage", phase: "final_answer", text: preview.value.question });
      turns.push({ id: "approval", status: "inProgress",
        items: [{ id: "approved", type: "userMessage", content: [{ type: "text", text: "Yes, publish and hand off" }] }] });
      const closed = await invoke({ ...request, action: "confirm-handoff" });
      if (!closed.ok) throw Error(closed.reason);
      expect(closed.value.kind).toBe("closed");
      expect(remote("show", RECORD_REF + ":" + phase)).toBe(firstNote);
      expect(remote("for-each-ref", CLAIM_REFS)).toBe("");
      expect(remote("ls-tree", RECORD_REF, "--", "sessions/")).toBe("");
      expect(existsSync(join(cwd, ".git/spec-board/claims/alpha#2.json"))).toBeFalse();
    });
  } finally { tree.cleanup(); }
}
