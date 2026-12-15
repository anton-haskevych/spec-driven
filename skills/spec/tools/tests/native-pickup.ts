import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { claimOriginKey } from "../claims/managed-store";
import { claimRef } from "../claims/remote-payload";
import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { questionDocPath, validateRecordDoc } from "../plan/kinds";
import { PLAN_INTENTS } from "../plan/plan-intents";
import { RECORD_REF } from "../record/layout";
import { gitRecordPort } from "../record/ref";
import { writeRecord } from "../record/write";
import { inspectCandidate } from "../runtime/codex/candidate";
import { entryFile, successFile } from "../runtime/codex/managed-entry-intent";
import type { runManagedInvocation } from "../runtime/codex/managed-invocation";
import type { prepareNativePickup } from "../runtime/codex/native-pickup";
import { CLAUDE_CODE_SOURCE, sessionDocPath } from "../sessions/session-doc";
import { claimPath } from "./claims-managed-fixture";
import { nativeThread } from "./codex-fixture";
import type { TestRepo } from "./git-repo";
import { installedPath } from "./installed-commands";
import { checkInstalledRestart } from "./installed-restart-fixture";
import { fixture } from "./managed-entry";
import { managedFeedbackChecks, seedFeedback, silentOrientation } from "./managed-feedback";
import { managedRequestChecks } from "./managed-request-remote";
import { nativeExecuteChecks } from "./native-execute";
import { nativeHandoffChecks } from "./native-handoff";
import { nativeUpdateChecks } from "./native-update";
import { nativeJoinedChecks } from "./native-joined-handoff";
import { joinedFixture } from "./shared-handoff";
import { copyCandidateFiles } from "./packaged-entry-fixture";
import { questionDoc, task } from "./record-factories";
import { createTree, type Tree } from "./tree";

export function nativePickupChecks(create: (prefix: string) => TestRepo, runner: Runner) {
  const cases = ["resume", "sync", "handoff", "joined", "notice-joined", "progress-joined", "interrupted", "update-files", "update-joined",
    "execute-files", "execute-joined", "execute-fresh", "handoff-branch", "surface-resume", "surface-execute",
    "recover-joined", "reconcile-joined", "published-recover-joined"] as const;
  describe.each([...cases])("native pickup %s", action => {
    let tree: Tree;
    let repo: TestRepo;
    beforeAll(() => { tree = createTree("np-"); repo = create("native-pickup-"); });
    afterAll(() => { tree?.cleanup(); repo?.cleanup(); });

    const direct = action.startsWith("execute-");
    test(direct ? "only an exact active execute request starts work with the original receipt"
      : "only a clear immediate choice for the original selected phase can cross the process boundary", async () => {
      const joined = action === "joined" || action === "interrupted" || action.endsWith("-joined");
      const fresh = action === "execute-fresh" || action === "surface-execute";
      const updating = action.startsWith("update-") || (direct && !fresh);
      if (action === "resume" || action === "execute-files") seedFeedback(repo);
      const surface = action === "surface-resume" || action === "surface-execute";
      const phaseEntry = updating || fresh || surface ? "# Phase 1\n\n## Deliverables\n- [ ] Do the thing\n" : undefined;
      const docs = action === "handoff-branch" ? "branch" : "main";
      const recovery = action === "recover-joined" ? "offline" : action === "reconcile-joined" ? "lost"
        : action === "published-recover-joined" ? "published" : undefined;
      const progress = action === "progress-joined" || !!recovery;
      const tasks = progress ? [task(), task({ id: "1.2", text: "Check the result" })] : undefined;
      const { target, generation } = joined ? joinedFixture(repo, runner, updating || progress, tasks) : fixture(repo, docs, phaseEntry, fresh);
      if (action === "sync") {
        for (const branch of ["main", target.branch]) {
          repo.git("switch", "-q", branch);
          repo.write("docs/specs/alpha/in-flight/phase-1.md", "Same note on two different commits.\n");
          repo.commitAll("publish docs separately");
          repo.git("push", "-q", "origin", branch);
        }
      }
      const head = repo.git("rev-parse", "HEAD");
      const home = realpathSync(tree.root);
      const root = join(home, "codex-package");
      copyCandidateFiles(root);
      const assets = inspectCandidate(root);
      if (!assets.ok) throw Error(assets.reason);
      const { version, revision } = assets.value;
      const git = gitAt(repo.dir, runner);
      const origin = claimOriginKey(git);
      if (!origin.ok || !origin.value) throw Error("missing fixture origin");
      const installations = [
        { source: CLAUDE_CODE_SOURCE, candidate: { root: join(home, "claude-package"), version, revision } },
        { source: LOCAL_CODEX, candidate: { root, version, revision } },
      ];
      const floor = ".git/spec-board/writer-floor.json";
      const saved = { schemaVersion: 1, generation, installations, originKey: origin.value };
      repo.write(floor, JSON.stringify(saved));
      const refs = () => repo.git("ls-remote", "origin");
      const before = refs();
      await checkInstalledRestart(repo, home, assets.value, async host => {
        if (surface || progress) return managedRequestChecks(repo, host, action === "surface-execute", recovery ?? progress);
        const { cwd, sessionId, bin, replies } = host;
        const childPath = installedPath(bin);
        const mode = action === "interrupted" || action.endsWith("-joined") ? "isolated"
          : action.startsWith("handoff") || action === "update-files" || direct ? "configured" : undefined;
        if (mode === "isolated") {
          writeFileSync(join(home, "wrong-version"), "disabled fixture catalog");
          writeFileSync(join(bin, "claude"), "#!/bin/sh\nexit 99\n");
        }
        const own = { source: LOCAL_CODEX, id: sessionId };
        const entry = entryFile(git, own, target);
        if (!entry.ok) throw Error(entry.reason);
        const marker = entry.value + ".installed";
        const name = action === "sync" || fresh ? "spec" : direct ? "spec-execute" : "spec-resume";
        const skill = { type: "skill", name: "spec-driven:" + name, path: join(root, "skills", name, "SKILL.md") };
        const request = { type: "text", text: action === "sync" ? "resume alpha 1" : fresh ? "execute alpha 1" : "alpha 1" };
        const first = { type: "userMessage", id: "request", content: [skill, request] };
        const question = { type: "agentMessage", id: "question", phase: "final_answer", text: "" };
        const answer = { type: "text", text: "Yes, resume", textElements: [] };
        const message = { type: "userMessage", id: "answer", content: [answer] };
        const original = { id: "orientation", status: "completed", items: [first, question] };
        const current = { id: "confirmation", status: "inProgress", items: [message] };
        const thread = { ...nativeThread(sessionId, cwd).thread, status: { type: "active", activeFlags: [] },
          ...(mode && { threadSource: null, ephemeral: false }) };
        const lock = join(cwd, ".git/spec-board/workspace.lock");
        const mirror = join(cwd, claimPath);
        let changeUnderLease = false;
        const executing = { id: "direct", status: "inProgress", items: [first] };
        async function invoke(stage: "prepare" | "confirm" | "execute", phase = "1") {
          const turns = stage === "execute" ? [executing] : stage === "prepare" ? [{ ...original, status: "inProgress", items: [first] }] : [original, current];
          Object.defineProperty(replies, "thread/read", { configurable: true, get() {
            if (changeUnderLease && existsSync(lock)) (direct ? request : answer).text = "Wait";
            return { thread: { ...thread, turns } };
          } });
          replies["thread/turns/list"] = { data: turns.map(({ id, status }) => ({ id, status })).reverse(), nextCursor: null };
          const method = stage === "execute" ? "update({action:'execute',spec:'alpha',phase:process.argv[2]}, '" + mode + "')"
            : mode ? "pickup('" + stage + "', process.argv[2], '" + mode + "')" : stage + "NativePickup('alpha', process.argv[2])";
          const script = "const host = await import(process.argv[1]); console.log(JSON.stringify(await host." + method + "));";
          const module = mode ? "tests/managed-invocation-fixture.ts" : "runtime/codex/native-pickup.ts";
          const child = Bun.spawn([process.execPath, "-e", script, join(root, "skills/spec/tools", module), phase], {
            cwd, stdout: "pipe", stderr: "pipe", timeout: 90_000, env: {
              HOME: home, TMPDIR: home, PATH: childPath, CODEX_THREAD_ID: sessionId,
              GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_ALLOW_PROTOCOL: "file",
              GIT_AUTHOR_NAME: "spec-tests", GIT_AUTHOR_EMAIL: "spec-tests@example.com",
              GIT_COMMITTER_NAME: "spec-tests", GIT_COMMITTER_EMAIL: "spec-tests@example.com",
            },
          });
          const [out, errors, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
          expect(code, errors + out).toBe(0);
          expect(existsSync(lock)).toBeFalse();
          const result: Awaited<ReturnType<typeof prepareNativePickup | typeof runManagedInvocation>> = JSON.parse(out);
          return result;
        }
        if (direct) {
          const host = { root, bin, home, cwd, sessionId, replies, current: executing, mode } as const;
          return nativeExecuteChecks(repo, host, {
            joined, fresh, entry: entry.value, request, skill, invoke: phase => invoke("execute", phase),
            steer: enabled => { changeUnderLease = enabled; },
          });
        }
        if (action === "resume" || action === "sync" || action === "joined" || action === "handoff") {
          expect((await invoke("prepare", "2")).ok).toBeFalse();
          expect(existsSync(marker)).toBeFalse();
        }
        const start = await invoke("prepare");
        if (!start.ok) throw Error(start.reason);
        if (!("question" in start.value) || start.value.kind !== "orientation") throw Error("missing pickup question");
        expect(start.value.pack).toContain("Stage A");
        expect(start.value.question).toContain(action === "sync" ? "Yes, sync" : "start shared execution");
        expect(start.value.question).toContain(head);
        const receipt = readFileSync(marker, "utf8");
        const untouched = () => {
          expect(readFileSync(marker, "utf8")).toBe(receipt);
          expect(existsSync(mirror)).toBeFalse();
          expect(existsSync(successFile(entry.value))).toBeFalse();
          expect(refs()).toBe(before);
          expect(repo.git("status", "--porcelain")).toBe("");
        };
        untouched();
        question.text = start.value.question;
        if (action === "notice-joined") {
          expect(start.value.pack).not.toContain("Plan changed since");
          const port = gitRecordPort(git);
          if (!port) throw Error("no board");
          const edit = PLAN_INTENTS.task.plan({ action: "add", spec: "alpha", phase: "1", texts: ["New work"] });
          const sent = await writeRecord(port, edit, { validate: validateRecordDoc });
          if (sent.kind !== "landed") throw Error(sent.kind);
          const currentRefs = refs();
          expect((await invoke("confirm")).ok).toBeFalse();
          const orientation = async () => {
            original.id = crypto.randomUUID();
            const result = await invoke("prepare");
            if (!result.ok || result.value.kind !== "orientation") throw Error(JSON.stringify(result));
            expect(refs()).toBe(currentRefs);
            expect(existsSync(mirror)).toBeFalse();
            expect(existsSync(successFile(entry.value))).toBeFalse();
            return result.value.pack;
          };
          expect(await orientation()).toContain("Plan changed since this session loaded it (v1 → v2): 1.2 added to phase 1");
          expect(await orientation()).not.toContain("Plan changed since");
          return;
        }
        if (action === "resume") await silentOrientation({ root, home, bin, cwd, sessionId, replies, original, current });
        if (action.startsWith("handoff") || joined || updating) {
          const ready = await invoke("confirm");
          if (!ready.ok || ready.value.kind !== (mode ? "working" : "ready")) throw Error("missing successful native pickup");
          const host = { root, bin, home, cwd, sessionId, replies, original, current, mode } as const;
          if (updating) await nativeUpdateChecks(repo, host, joined, entry.value);
          else if (joined && action === "interrupted") {
            const path = questionDocPath("alpha", "q1");
            const doc = questionDoc({ about: "alpha#1", answer: { text: "Keep it.", at: "2026-12-12T09:00:00Z", by: "owner" } });
            const port = gitRecordPort(git);
            if (!port) throw Error("missing question fixture origin");
            const saved = await writeRecord(port, () => ({ ops: [{ op: "create", path, doc }] }), { validate: validateRecordDoc });
            if (saved.kind !== "landed") throw Error(saved.kind);
            const version = (tip: string) => repo.git("--git-dir", repo.origin, "rev-parse", tip + ":" + path);
            await nativeJoinedChecks(repo, host, true);
            expect(version(RECORD_REF)).toEqual(version(saved.tip));
          } else if (joined) await nativeJoinedChecks(repo, host, false);
          else await nativeHandoffChecks(repo, host, false, docs);
          return;
        }
        if (action === "sync") {
          expect((await invoke("confirm")).ok).toBeFalse();
          untouched();
          answer.text = "Yes, sync";
          const result = await invoke("confirm");
          if (!result.ok) throw Error(result.reason);
          if (result.value.kind !== "reorient" || !("target" in result.value)) throw Error("sync must stop for fresh orientation");
          const next = result.value.target.head;
          expect(next).not.toBe(head);
          expect(repo.git("rev-parse", "HEAD")).toBe(next);
          expect(refs()).toBe(before.replace(head, next));
          expect(existsSync(successFile(entry.value))).toBeFalse();
          expect(existsSync(mirror)).toBeFalse();
          expect((await invoke("confirm")).ok).toBeFalse();
          return;
        }
        answer.text = "Yes, resume later";
        expect((await invoke("confirm")).ok).toBeFalse();
        answer.text = "Phase 1";
        original.id = "different";
        expect((await invoke("confirm")).ok).toBeFalse();
        original.id = "orientation";
        question.text += " Changed";
        expect((await invoke("confirm")).ok).toBeFalse();
        question.text = start.value.question;
        request.text = "alpha 2";
        expect((await invoke("confirm")).ok).toBeFalse();
        request.text = "alpha 1";
        writeFileSync(marker, receipt.replace("orientation", "sync"));
        expect((await invoke("confirm")).ok).toBeFalse();
        writeFileSync(marker, receipt);
        repo.write(floor, JSON.stringify({ ...saved, generation: crypto.randomUUID() }));
        expect((await invoke("confirm")).ok).toBeFalse();
        repo.write(floor, JSON.stringify(saved));
        changeUnderLease = true;
        expect((await invoke("confirm")).ok).toBeFalse();
        expect(answer.text).toBe("Wait");
        changeUnderLease = false;
        answer.text = "Phase 1";
        untouched();
        const result = await invoke("confirm");
        if (!result.ok) throw Error(result.reason);
        if (result.value.kind !== "ready") throw Error("missing confirmed entry");
        expect(result.value.receipt.registration.kind).toBe("registered");
        expect(existsSync(mirror)).toBeTrue();
        const after = refs();
        expect(after).toContain(claimRef(target.spec, target.phase));
        await managedFeedbackChecks(repo, { root, home, bin, cwd, sessionId, replies, original, current }, entry.value);
        expect(repo.git("--git-dir", repo.origin, "show", RECORD_REF + ":" + sessionDocPath(own))).toContain(sessionId);
        expect((await invoke("confirm")).ok).toBeFalse();
        expect(refs()).toBe(after);
      });
    }, 300_000);
  });
}
