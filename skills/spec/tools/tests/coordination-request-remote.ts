import { expect } from "bun:test";
import { appendFileSync, existsSync, readFileSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import { readPhaseDoc } from "../plan/docs/phase-doc";
import { phaseDocPath, specDocPath, validateRecordDoc } from "../plan/kinds";
import { PLAN_INTENTS } from "../plan/plan-intents";
import { RECORD_REF } from "../record/layout";
import { gitRecordPort } from "../record/ref";
import { writeRecord } from "../record/write";
import { inspectCandidate } from "../runtime/codex/candidate";
import type { runCoordinationRequest } from "../runtime/codex/coordination-request";
import { staleClaudeReader } from "./claude-board-read";
import { nativeThread } from "./codex-fixture";
import type { TestRepo } from "./git-repo";
import { checkInstalledRestart } from "./installed-restart-fixture";
import { SPEC } from "./join-fixtures";
import { tidyChecks, treeChecks } from "./join-maintenance-remote";
import { copyCandidateFiles } from "./packaged-entry-fixture";
import { phaseSplitChecks, phaseStructureChecks } from "./phase-structure-remote";
import { taskBatchChecks } from "./phase-task-batch-remote";
import { createTree } from "./tree";

export async function coordinationRequestChecks(repo: TestRepo, runner: Runner, mode?: "selectors" | "structure" | "split" | "batch" | "tidy" | "tree") {
  const tree = createTree("coord-");
  try {
    const home = realpathSync(tree.root);
    const root = join(home, "codex-package");
    copyCandidateFiles(root);
    const assets = inspectCandidate(root);
    if (!assets.ok) throw Error(assets.reason);
    await checkInstalledRestart(repo, home, assets.value, async ({ cwd, sessionId, bin, replies }) => {
      const module = join(root, "skills/spec/tools/runtime/codex/coordination-request.ts");
      const floor = join(cwd, ".git/spec-board/writer-floor.json");
      const remote = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
      const thread = { ...nativeThread(sessionId, cwd).thread, status: { type: "active", activeFlags: [] }, threadSource: null, ephemeral: false };
      const turns: { id: string; status: string; items: unknown[] }[] = [];
      replies["thread/read"] = () => ({ thread: { ...thread, turns } });
      replies["thread/turns/list"] = ({ limit }: { limit: number }) => ({
        data: turns.toReversed().slice(0, limit).map(({ id, status }) => ({ id, status })), nextCursor: null,
      });

      function message(text: string, skill?: string) {
        const prior = turns.at(-1);
        if (prior) prior.status = "completed";
        const id = "turn-" + turns.length;
        const content = [{ type: "text", text }, ...(skill ? [{
          type: "skill", name: "spec-driven:" + skill, path: join(root, "skills", skill, "SKILL.md"),
        }] : [])];
        turns.push({ id, status: "inProgress", items: [{ id: "user-" + id, type: "userMessage", content }] });
      }

      async function invoke(...args: string[]) {
        const child = Bun.spawn([process.execPath, module, ...args], {
          cwd, stdout: "pipe", stderr: "pipe", timeout: 110_000, env: {
            HOME: home, TMPDIR: home, PATH: bin + ":" + process.env.PATH, CODEX_THREAD_ID: thread.id,
            GIT_ALLOW_PROTOCOL: "file", GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1",
            GIT_AUTHOR_NAME: "spec-tests", GIT_AUTHOR_EMAIL: "spec-tests@example.com",
            GIT_COMMITTER_NAME: "spec-tests", GIT_COMMITTER_EMAIL: "spec-tests@example.com",
          },
        });
        const [out, error, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
        expect(error).toBe("");
        const result: Awaited<ReturnType<typeof runCoordinationRequest>> = JSON.parse(out);
        expect(code, out).toBe(result.ok ? 0 : 1);
        expect(result).not.toHaveProperty("value.receipt");
        expect(result).not.toHaveProperty("value.generation");
        return result;
      }

      async function question(args: string[], answer: string, actual = answer) {
        const before = remote("show-ref");
        const result = await invoke(...args);
        if (!result.ok) throw Error(result.reason);
        if (result.value.kind !== "question") throw Error("missing approval");
        const turn = turns.at(-1)!;
        const text = result.value.finalAnswer;
        expect(text).toContain(answer);
        expect(remote("show-ref")).toBe(before);
        turn.items.push({ type: "agentMessage", id: "question-" + turn.id, phase: "final_answer", text });
        message(actual);
        return text;
      }

      async function transition(action: "restart" | "rebind" | "rollback", answer: string) {
        const before = remote("show-ref");
        message(action + " writers", "spec");
        await question([action, "writers"], answer);
        const result = await invoke("reply", action, "writers");
        if (!result.ok) throw Error(result.reason);
        expect(result.value).toEqual({ kind: "writers", action, state: action === "rollback" ? "claude-only" : "paired" });
        expect(remote("show-ref")).toBe(before);
      }

      message("execute " + SPEC + " 2", "spec");
      expect((await invoke("restart", "writers")).ok).toBeFalse();
      message("restart writers", "spec-execute");
      expect((await invoke("restart", "writers")).ok).toBeFalse();
      expect(existsSync(floor)).toBeFalse();
      await transition("restart", "Yes, activate");
      if (mode === "tree") return treeChecks(repo, { question, invoke, message });
      if (mode === "tidy") {
        message("join " + SPEC, "spec");
        await publish("joined");
        return tidyChecks(repo, { question, invoke, message });
      }
      if (mode === "structure") return phaseStructureChecks(repo, runner, {
        request: () => message("update " + SPEC, "spec"), question, invoke, publish,
      });
      if (mode === "split") return phaseSplitChecks(repo, {
        request: () => message("update " + SPEC, "spec"), question, invoke, publish,
      });
      if (mode === "batch") return taskBatchChecks(repo, runner, {
        request: () => message("update " + SPEC, "spec"), question, invoke, publish,
      });
      if (mode === "selectors") {
        const phase = (id: string) => {
          const doc = readPhaseDoc(JSON.parse(remote("show", RECORD_REF + ":" + phaseDocPath(SPEC, id)))).doc;
          if (!doc) throw Error("missing phase");
          return doc;
        };
        const original = phase("1");
        const initial = phase("2");
        const main = remote("rev-parse", "main");
        const endpoint = ["update", SPEC];
        const edit = [...endpoint, "edit", "Alpha", "Revised task"];
        const scoped = [...edit, "--from", initial.title];
        const request = () => message("update " + SPEC, "spec");
        request();
        expect((await invoke(...edit)).ok).toBeFalse();
        const answer = "Yes, update this plan";
        expect(await question(scoped, answer)).toContain('Change task "2.1" "Alpha" in phase "2" "P2" to "Revised task".');
        const port = gitRecordPort(gitAt(repo.dir, runner));
        if (!port) throw Error("missing board");
        const replacement = { ...initial.tasks[0]!, id: "2.3" };
        const changed = await writeRecord(port, () => ({ ops: [
          { op: "update", path: phaseDocPath(SPEC, "2"), patch: { tasks: [replacement, initial.tasks[1]] } },
          { op: "update", path: specDocPath(SPEC), patch: { planVersion: 2 } },
        ] }), { validate: validateRecordDoc });
        if (changed.kind !== "landed") throw Error(changed.kind);
        expect((await invoke("reply", "board")).ok).toBeFalse();
        expect(remote("rev-parse", RECORD_REF)).toBe(changed.tip);
        expect(phase("2").tasks[0]).toEqual(replacement);
        request();
        expect(await question(scoped, answer)).toContain('Change task "2.3" "Alpha" in phase "2" "P2"');
        await publish("landed");
        const edited = { ...replacement, text: "Revised task" };
        expect(phase("2").tasks).toEqual([edited, initial.tasks[1]!]);
        expect(phase("1")).toEqual(original);
        request();
        expect(await question([...endpoint, "move", "2.3", original.title, "--from", "2"], answer))
          .toContain('Move task "2.3" "Revised task" in phase "2" "P2"');
        await publish("landed");
        expect(phase("1").tasks).toEqual([...original.tasks, edited]);
        expect(phase("2").tasks).toEqual([initial.tasks[1]!]);
        request();
        const stable = remote("show-ref");
        expect((await invoke(...endpoint, "drop", "2.3", "--from", "2")).ok).toBeFalse();
        expect(remote("show-ref")).toBe(stable);
        expect(await question([...endpoint, "drop", "2.3", "--from", "1"], answer))
          .toContain('Remove task "2.3" "Revised task" in phase "1" "P1".');
        await publish("landed");
        expect(phase("1")).toEqual(original);
        expect(phase("2").tasks).toEqual([initial.tasks[1]!]);
        expect(remote("rev-parse", "main")).toBe(main);
        expect(repo.git("status", "--porcelain")).toBe("");
        return;
      }
      const generation = () => readFileSync(floor, "utf8");
      const first = generation();
      expect((await invoke("reply", "restart", "writers")).ok).toBeFalse();
      expect(generation()).toBe(first);
      for (const pkg of ["codex-package", "claude-package"]) appendFileSync(join(home, pkg, "skills/spec/SKILL.md"), "\n");
      await transition("rebind", "Yes, rebind");
      expect(generation()).not.toBe(first);

      async function publish(change: "joined" | "landed") {
        const confirmed = change === "joined" ? await invoke("join", SPEC) : await invoke("reply", "board");
        if (!confirmed.ok) throw Error(confirmed.reason);
        const ended = remote("rev-parse", RECORD_REF);
        const board = remote("rev-parse", RECORD_REF + "^");
        expect(confirmed.value).toMatchObject({ kind: "board-ended", published: { change, board }, ended });
        expect(remote("ls-tree", "-r", "--name-only", RECORD_REF, "sessions/")).toBe("");
        expect(remote("diff", "--name-status", board, ended)).toMatch(/^D\s+sessions\/[^\n]+\.json$/);
      }

      message("join " + SPEC, "spec");
      await publish("joined");
      const joined = remote("show-ref");
      expect((await invoke("reply", "board")).ok).toBeFalse();
      expect(remote("show-ref")).toBe(joined);
      const localHead = repo.git("rev-parse", "HEAD");
      const banner = remote("rev-parse", "main");
      expect(remote("rev-parse", "main^")).toBe(localHead);
      const readEdit = await staleClaudeReader(repo, home, bin, sessionId);
      const text = "New milestone";
      const edit = ["update", SPEC, "edit", "Alpha", text];
      message("update " + SPEC, "spec-update");
      expect((await invoke(...edit)).ok).toBeFalse();
      const ended = remote("rev-parse", RECORD_REF);
      const proof = join(cwd, ".git/spec-driven-codex-join-" + ended + ".json");
      expect(existsSync(proof)).toBeTrue();
      message(SPEC, "spec-update");
      thread.id = "another-codex-session";
      replies["thread/loaded/list"] = { data: [thread.id], nextCursor: null };
      expect(await invoke(...edit)).toMatchObject({ ok: false, reason: expect.stringContaining("board or source changed") });
      thread.id = sessionId;
      replies["thread/loaded/list"] = { data: [sessionId], nextCursor: null };
      renameSync(proof, proof + ".missing");
      expect((await invoke(...edit)).ok).toBeFalse();
      renameSync(proof + ".missing", proof);
      const path = join(cwd, "docs/specs", SPEC, "progress.md");
      const original = readFileSync(path, "utf8");
      expect(original).not.toContain("On the board since");
      appendFileSync(path, "Local change\n");
      expect((await invoke(...edit)).ok).toBeFalse();
      expect(readFileSync(path, "utf8")).toBe(original + "Local change\n");
      writeFileSync(path, original);
      expect(remote("show-ref")).toBe(joined);
      message(SPEC, "spec-update");
      const proposal = await question(edit, "Yes, update this plan");
      const changed = remote("commit-tree", banner + "^{tree}", "-p", banner, "-m", "new main");
      remote("update-ref", "refs/heads/main", changed, banner);
      expect((await invoke("reply", "board")).ok).toBeFalse();
      expect(remote("rev-parse", RECORD_REF)).toBe(ended);
      remote("update-ref", "refs/heads/main", banner, changed);
      const moved = remote("commit-tree", ended + "^{tree}", "-p", ended, "-m", "new board");
      remote("update-ref", RECORD_REF, moved, ended);
      expect((await invoke("reply", "board")).ok).toBeFalse();
      expect(remote("rev-parse", RECORD_REF)).toBe(moved);
      remote("update-ref", RECORD_REF, ended, moved);
      await publish("landed");
      expect(proposal).toContain("Use the published banner");
      expect(proposal).toContain(banner);
      expect(repo.git("rev-parse", "HEAD")).toBe(localHead);
      expect(readFileSync(path, "utf8")).toBe(original);
      expect(repo.git("status", "--porcelain")).toBe("");
      expect(remote("show", RECORD_REF + ":" + phaseDocPath(SPEC, "2"))).toContain(text);
      await readEdit(text, "ended");
      repo.git("merge", "-q", "--ff-only", banner);

      const phase = (id: string) => {
        const doc = readPhaseDoc(JSON.parse(remote("show", RECORD_REF + ":" + phaseDocPath(SPEC, id)))).doc;
        if (!doc) throw Error("missing phase");
        return doc;
      };
      const prerequisite = phase("1").title;
      const target = phase("2").title;
      const add = ["update", SPEC, "add-dependency", target, prerequisite];
      const remove = ["update", SPEC, "remove-dependency", target, prerequisite];
      const untouched = remote("rev-parse", "main");
      expect(phase("2").needs).toEqual(["1"]);
      message(SPEC, "spec-update");
      expect(await question(remove, "Yes, update this plan")).toContain("Remove " + JSON.stringify(prerequisite));
      const port = gitRecordPort(gitAt(repo.dir, runner));
      if (!port) throw Error("missing disposable board");
      const concurrent = PLAN_INTENTS.set.plan({ spec: SPEC, phase: "2", fields: { needs: ["other#1", "1"], needsDeployed: ["1"] } });
      const advanced = await writeRecord(port, concurrent, { validate: validateRecordDoc });
      if (advanced.kind !== "landed") throw Error(advanced.kind);
      expect((await invoke("reply", "board")).ok).toBeFalse();
      expect(remote("rev-parse", RECORD_REF)).toBe(advanced.tip);
      const prior = phase("2");
      expect(prior.needs).toEqual(["other#1", "1"]);
      message("update " + SPEC, "spec");
      expect(await question(remove, "Yes, update this plan")).toContain(advanced.tip);
      await publish("landed");
      expect(phase("2")).toEqual({ ...prior, needs: ["other#1"] });
      message(SPEC, "spec-update");
      expect(await question(add, "Yes, update this plan")).toContain("Make " + JSON.stringify(target) + " depend on " + JSON.stringify(prerequisite));
      await publish("landed");
      expect(phase("2")).toEqual(prior);
      const added = remote("show-ref");
      message(SPEC, "spec-update");
      expect((await invoke(...add)).ok).toBeFalse();
      expect(await invoke("update", SPEC, "add-dependency", prerequisite, target))
        .toMatchObject({ ok: false, reason: expect.stringContaining("needs cycle") });
      expect(remote("show-ref")).toBe(added);
      expect(JSON.parse(remote("show", RECORD_REF + ":" + specDocPath(SPEC))).planVersion).toBe(5);
      expect(remote("rev-parse", "main")).toBe(untouched);
      expect((await invoke("reply", "board")).ok).toBeFalse();
      await transition("rollback", "Yes, roll back");
      expect(existsSync(floor)).toBeFalse();
      expect(repo.git("status", "--porcelain")).toBe("");
    });
  } finally { tree.cleanup(); }
}
