import { expect } from "bun:test";
import { existsSync, readdirSync, readFileSync, realpathSync, renameSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { claimOriginKey } from "../claims/managed-store";
import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { phaseDocPath, specDocPath } from "../plan/kinds";
import { RECORD_REF } from "../record/layout";
import type { prepareBoardInvocation, confirmBoardInvocation, endBoardInvocation } from "../runtime/codex/board-invocation";
import type { BoardRequest } from "../runtime/codex/board-invocation-target";
import { inspectCandidate } from "../runtime/codex/candidate";
import { CLAUDE_CODE_SOURCE, sessionDocPath } from "../sessions/session-doc";
import { boardEndChecks } from "./board-end-remote";
import { staleClaudeReader } from "./claude-board-read";
import { nativeThread } from "./codex-fixture";
import type { TestRepo } from "./git-repo";
import { checkInstalledRestart } from "./installed-restart-fixture";
import { SPEC } from "./join-fixtures";
import { copyCandidateFiles } from "./packaged-entry-fixture";
import { createTree } from "./tree";

export async function nativeBoardChecks(repo: TestRepo, runner: Runner) {
  const tree = createTree("bi-");
  try {
    const home = realpathSync(tree.root);
    const root = join(home, "codex-package");
    copyCandidateFiles(root);
    const assets = inspectCandidate(root);
    if (!assets.ok) throw Error(assets.reason);
    const { version, revision } = assets.value;
    const origin = claimOriginKey(gitAt(repo.dir, runner));
    if (!origin.ok || !origin.value) throw Error("missing origin");
    const installations = [
      { source: CLAUDE_CODE_SOURCE, candidate: { root: join(home, "claude-package"), version, revision } },
      { source: LOCAL_CODEX, candidate: { root, version, revision } },
    ];
    const floor = { schemaVersion: 1, generation: crypto.randomUUID(), installations, originKey: origin.value };
    const writeFloor = (generation = floor.generation) => repo.write(".git/spec-board/writer-floor.json", JSON.stringify({ ...floor, generation }));
    writeFloor();
    await checkInstalledRestart(repo, home, assets.value, async ({ cwd, sessionId, bin, replies }) => {
      const remote = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
      const refs = () => remote("show-ref");
      const before = refs();
      const main = remote("rev-parse", "main");
      const file = join(root, "skills/spec/tools/runtime/codex/board-invocation.ts");
      const thread = { ...nativeThread(sessionId, cwd).thread, status: { type: "active", activeFlags: [] }, threadSource: null, ephemeral: false };
      const skill = { type: "skill", name: "spec-driven:spec", path: join(root, "skills/spec/SKILL.md") };
      const message = { type: "text", text: "join " + SPEC };
      const first = { type: "userMessage", id: "join-request", content: [skill, message] };
      const question = { type: "agentMessage", id: "join-question", phase: "final_answer", text: "" };
      const answer = { type: "text", text: "Yes, join this spec" };
      const approval = { id: "reply", status: "inProgress", items: [{ type: "userMessage", id: "answer", content: [answer] }] };
      let turn = "join";
      let isolated = false;
      let intervening = false;
      async function invoke(request?: BoardRequest | "end") {
        const other = { id: "superseding", status: "completed", items: [] };
        const turns = request && request !== "end" ? [{ id: turn, status: "inProgress", items: [first] }]
          : [{ id: turn, status: "completed", items: [first, question] }, ...(intervening ? [other] : []), approval];
        replies["thread/read"] = { thread: { ...thread, turns } };
        replies["thread/turns/list"] = { data: turns.map(({ id, status }) => ({ id, status })).reverse(), nextCursor: null };
        const script = `
          const api = await import(process.argv[1]);
          const catalogs = process.argv[3] ? (await import(process.argv[3])).isolatedCatalogs() : undefined;
          const result = process.argv[2] === "end" ? await api.endBoardInvocation(catalogs)
            : process.argv[2] ? await api.prepareBoardInvocation(JSON.parse(process.argv[2]), catalogs)
            : catalogs ? await api.confirmBoardInvocation(catalogs) : await api.confirmBoardInvocation();
          console.log(JSON.stringify(result));`;
        const qa = isolated ? join(root, "skills/spec/tools/tests/managed-invocation-fixture.ts") : "";
        const requestArg = request === "end" ? "end" : request ? JSON.stringify(request) : "";
        const child = Bun.spawn([process.execPath, "-e", script, file, requestArg, qa], {
          cwd, stdout: "pipe", stderr: "pipe", timeout: 90000, env: {
            HOME: home, TMPDIR: home, PATH: bin + ":" + process.env.PATH, CODEX_THREAD_ID: sessionId,
            GIT_ALLOW_PROTOCOL: "file", GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1",
            GIT_AUTHOR_NAME: "spec-tests", GIT_AUTHOR_EMAIL: "spec-tests@example.com",
            GIT_COMMITTER_NAME: "spec-tests", GIT_COMMITTER_EMAIL: "spec-tests@example.com",
          },
        });
        const [out, errors, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
        expect(code, errors + out).toBe(0);
        const result: Awaited<ReturnType<typeof prepareBoardInvocation | typeof confirmBoardInvocation | typeof endBoardInvocation>> = JSON.parse(out);
        return result;
      }
      // The local daemon can advertise a stable link to its active Unix socket.
      const endpoint = join(home, "r.sock");
      const target = join(home, "actual.sock");
      renameSync(endpoint, target);
      symlinkSync(target, endpoint);
      const joinRequest = { action: "join", spec: SPEC } as const;
      const preview = await invoke(joinRequest);
      if (!preview.ok) throw Error(preview.reason);
      if (typeof preview.value !== "string") throw Error("missing question");
      expect(preview.value).toContain(main);
      expect(preview.value).toContain("Alpha");
      expect(refs()).toBe(before);
      const dir = join(cwd, ".git/spec-board");
      const fileName = readdirSync(join(cwd, ".git")).find(name => name.startsWith("spec-driven-board-proposal-"));
      if (!fileName) throw Error("missing proposal");
      const path = join(cwd, ".git", fileName);
      const saved = readFileSync(path, "utf8");
      question.text = preview.value;
      answer.text = "Yes";
      expect((await invoke()).ok).toBeFalse();
      answer.text = "Yes, join this spec";
      intervening = true;
      expect((await invoke()).ok).toBeFalse();
      intervening = false;
      writeFileSync(path, saved.replace(/"proposedAt":"[^"]+"/, '"proposedAt":"invalid"'));
      expect((await invoke()).ok).toBeFalse();
      writeFileSync(path, saved);
      writeFloor(crypto.randomUUID());
      expect((await invoke()).ok).toBeFalse();
      writeFloor();
      expect((await invoke()).ok).toBeFalse();
      expect(refs()).toBe(before);
      // A new link to the same target is a new endpoint binding.
      turn = "replaced-link";
      first.id = "link-request";
      question.id = "link-question";
      approval.id = "link-reply";
      const linked = await invoke(joinRequest);
      if (!linked.ok || typeof linked.value !== "string") throw Error("missing link-bound question");
      question.text = linked.value;
      renameSync(endpoint, join(home, "before.sock"));
      symlinkSync(target, endpoint);
      expect((await invoke()).ok).toBeFalse();
      expect(refs()).toBe(before);
      turn = "second-join";
      first.id = "second-request";
      question.id = "second-question";
      approval.id = "second-reply";
      const fresh = await invoke(joinRequest);
      if (!fresh.ok) throw Error(fresh.reason);
      if (typeof fresh.value !== "string") throw Error("missing fresh question");
      expect(fresh.value).not.toBe(preview.value);
      question.text = fresh.value;
      const joined = await invoke();
      if (!joined.ok) throw Error(joined.reason);
      const board = remote("rev-parse", RECORD_REF);
      expect(joined).toMatchObject({ value: { kind: "joined", sha: board }, mayEnd: true });
      expect(remote("rev-parse", "main^")).toBe(main);
      expect((await invoke()).ok).toBeFalse();
      const receipts = () => readdirSync(join(cwd, ".git")).filter(name => name.startsWith("spec-driven-board-proposal-"));
      const spent = () => receipts().filter(name => /^\{"spent":"[0-9a-f]{64}"\}$/.test(readFileSync(join(cwd, ".git", name), "utf8")));
      expect(spent()).toHaveLength(1);
      isolated = true;
      writeFileSync(join(home, "wrong-version"), "disabled native catalog");
      writeFileSync(join(bin, "claude"), "#!/bin/sh\nexit 99\n");
      repo.git("merge", "-q", "--ff-only", remote("rev-parse", "main"));
      const readEdit = await staleClaudeReader(repo, home, bin, sessionId);
      turn = "edit";
      first.id = "edit-request";
      question.id = "edit-question";
      approval.id = "edit-approval";
      message.text = "update " + SPEC;
      const edit = { action: "edit", spec: SPEC, task: "Alpha", text: "Preserve both discounts" } as const;
      const plan = await invoke(edit);
      if (!plan.ok) throw Error(plan.reason);
      if (typeof plan.value !== "string") throw Error("missing plan question");
      expect(plan.value).toContain(edit.text);
      expect(plan.value).toContain("plan v1 to v2");
      expect(plan.value).toContain(board);
      answer.text = "Yes, update this plan";
      question.text = plan.value.replace(edit.text, "Different task");
      expect((await invoke()).ok).toBeFalse();
      expect(remote("rev-parse", RECORD_REF)).toBe(board);
      question.text = plan.value;
      const landed = await invoke();
      if (!landed.ok) throw Error(landed.reason);
      expect(landed).toMatchObject({ mayEnd: true });
      expect(landed).toMatchObject({ value: { kind: "landed" }, attemptedBy: { ref: { source: LOCAL_CODEX, id: sessionId } } });
      const read = (name: string) => JSON.parse(remote("show", RECORD_REF + ":" + name));
      expect(remote("rev-parse", RECORD_REF + "^")).toBe(board);
      expect(read(phaseDocPath(SPEC, "2"))).toMatchObject({ tasks: [{ text: edit.text }, { text: "Beta" }] });
      expect(read(specDocPath(SPEC))).toMatchObject({ planVersion: 2 });
      expect(spent()).toHaveLength(2);
      expect(readdirSync(dir).filter(name => name.includes("board-proposal"))).toBeEmpty();
      expect(read(sessionDocPath({ source: LOCAL_CODEX, id: sessionId }))).toMatchObject({ planVersion: 2 });
      await readEdit(edit.text, "live");
      const end = () => invoke("end");
      answer.text = "Yes";
      expect((await end()).ok).toBeFalse();
      answer.text = "Yes, update this plan";
      approval.id = "different-turn";
      expect((await end()).ok).toBeFalse();
      approval.id = "edit-approval";
      const register = await boardEndChecks(repo, runner, sessionId, end);
      await register();
      turn = "drop";
      first.id = "drop-request";
      question.id = "drop-question";
      approval.id = "drop-approval";
      const drop = await invoke({ action: "drop", spec: SPEC, task: "Beta" });
      if (!drop.ok) throw Error(drop.reason);
      if (typeof drop.value !== "string") throw Error("missing drop question");
      expect(drop.value).toContain('Remove the task "Beta"');
      question.text = drop.value;
      const previous = remote("rev-parse", RECORD_REF);
      const moved = remote("commit-tree", previous + "^{tree}", "-p", previous, "-m", "another writer moved the board");
      remote("update-ref", RECORD_REF, moved, previous);
      expect((await invoke()).ok).toBeFalse();
      expect(remote("rev-parse", RECORD_REF)).toBe(moved);
      expect(read(specDocPath(SPEC))).toMatchObject({ planVersion: 2 });
      turn = "another-edit";
      first.id = "another-edit-request";
      question.id = "another-edit-question";
      approval.id = "another-edit-reply";
      const update = await invoke({ ...edit, task: edit.text, text: "Leave execution open" });
      if (!update.ok || typeof update.value !== "string") throw Error("missing edit question");
      question.text = update.value;
      expect(await invoke()).toMatchObject({ ok: true, mayEnd: false, value: { kind: "landed" } });
      expect((await end()).ok).toBeFalse();
      expect(read(sessionDocPath({ source: LOCAL_CODEX, id: sessionId }))).toMatchObject({ mode: "execute", planVersion: 3 });
      expect(existsSync(join(dir, "workspace.lock"))).toBeFalse();
      expect(repo.git("status", "--porcelain")).toBe("");
    });
  } finally { tree.cleanup(); }
}
