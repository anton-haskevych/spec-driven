import { expect } from "bun:test";
import { appendFileSync, mkdirSync, readFileSync, realpathSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isRecord } from "../core/frontmatter";
import { gitAt } from "../core/git";
import { parseJson } from "../core/json";
import type { Runner } from "../core/run";
import { phaseDocPath, specDocPath, validateRecordDoc } from "../plan/kinds";
import { RECORD_REF } from "../record/layout";
import { outboxDir } from "../record/outbox";
import { gitRecordPort } from "../record/ref";
import { writeRecord } from "../record/write";
import type { EndRequest } from "../runtime/claude/active-board-end";
import { readPickupTurns } from "../runtime/claude/pickup-authority-transcript";
import type { BoardRequest } from "../runtime/codex/board-invocation-target";
import type { FieldRequest } from "../runtime/codex/field-request-target";
import { legacyClaudeRef } from "../sessions/own";
import { readSessionDoc, sessionDocPath } from "../sessions/session-doc";
import { observe, sessionNotice, staleCodexReader } from "./codex-board-read";
import { nativeThread } from "./codex-fixture";
import { liveSession } from "./factories";
import type { TestRepo } from "./git-repo";
import { installedCodexBoard } from "./installed-codex-board-cases";
import { SPEC } from "./join-fixtures";
import { withBoardPilot } from "./installed-board-pilot";
import { messages } from "./claude-sdk-fixture";

export async function installedClaudeBoard(repo: TestRepo, runner: Runner, mode?: "interrupted") {
  await withBoardPilot(repo, runner, async setup => {
    const peer = repo.clone("reader");
    const { pilot, bin, cwd, root, home, sessionPath, session, sessionId, replies, claude, codex, version, args } = setup;
    const [installerHome, socket, claudeHome, revision] = args;
    const head = pilot.git("rev-parse", "HEAD");
    const remote = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
    const refs = () => remote("show-ref");
    replies["thread/loaded/list"] = { data: [], nextCursor: null };
    const id = crypto.randomUUID();
    const own = legacyClaudeRef(id);
    writeFileSync(sessionPath, JSON.stringify({ ...session, sessionId: id, status: "busy" }));
    const folder = join(home, ".claude/projects/-pilot");
    mkdirSync(folder, { recursive: true });
    const transcript = messages(join(folder, id + ".jsonl"), cwd, id);
    const init = { type: "system", subtype: "init", cwd, session_id: id,
      plugins: [{ name: "spec-driven", source: "spec-driven@inline", path: claude, version }] };
    writeFileSync(join(root, "claude-init.json"), JSON.stringify(init));
    const tools = join(claude, "skills/spec/tools");
    const argv = ["--preload", join(tools, "tests/installed-claude-board.ts"), join(tools, "spec.ts"), "context", "-"];
    const env = {
      ...setup.env,
      PROOF_SOURCE: "sdk", PROOF_CLAUDE_HOME: claudeHome, PROOF_CODEX_HOME: installerHome,
      PROOF_SOCKET: socket, PROOF_REVISION: revision, PROOF_ROOT: root,
    };
    async function addPeer(recent: boolean) {
      const port = gitRecordPort(gitAt(repo.dir, runner));
      const ownDoc = readSessionDoc(parseJson(remote("show", RECORD_REF + ":" + sessionDocPath(own)))).doc;
      if (!port || !ownDoc) throw Error("missing local registration");
      const ref = legacyClaudeRef(crypto.randomUUID());
      const doc = { ...ownDoc, ref, lastWriteAt: recent ? ownDoc.lastWriteAt : "2020-01-01T00:00:00Z" };
      const arrived = await writeRecord(port, () => ({ ops: [{ op: "replace", path: sessionDocPath(ref), doc }] }),
        { validate: validateRecordDoc });
      if (arrived.kind !== "landed") throw Error(arrived.kind);
      return { doc, tip: arrived.tip };
    }
    async function withCodexChange<T>(confirm: () => Promise<T>, local: boolean) {
      const { thread } = nativeThread("transient", local ? cwd : realpathSync(peer.dir));
      let scans = 0;
      replies["thread/loaded/list"] = () => {
        scans++;
        return { data: (local ? scans === 3 : scans <= 3) ? [thread.id] : [], nextCursor: null };
      };
      replies["thread/read"] = { thread: { ...thread, status: { type: "active", activeFlags: [] } } };
      try {
        const result = await confirm();
        expect(scans).toBeGreaterThanOrEqual(4);
        return result;
      } finally {
        replies["thread/loaded/list"] = { data: [], nextCursor: null };
      }
    }
    async function withActivity<T>(confirm: () => Promise<T>, mode: "status" | "churn" | "entrant" | "catalog") {
      const { thread } = nativeThread("other", realpathSync(peer.dir));
      const other = liveSession({ pid: 2147483647, cwd: thread.cwd, sessionId: crypto.randomUUID(), procStart: session.procStart });
      const path = join(home, ".claude/sessions", other.pid + ".json");
      const ps = join(bin, "ps");
      const original = readFileSync(ps, "utf8");
      const cli = join(bin, "claude");
      const listing = readFileSync(cli, "utf8");
      let reads = 0;
      writeFileSync(path, JSON.stringify(other));
      appendFileSync(ps, `echo "${other.pid} ${other.procStart}"\n`);
      replies["thread/loaded/list"] = { data: [thread.id], nextCursor: null };
      replies["thread/read"] = () => {
        const updatedAt = thread.updatedAt + ++reads;
        other.status = reads % 2 ? "busy" : "idle";
        other.updatedAt = new Date(updatedAt * 1000);
        if (mode === "catalog" && reads === 3) writeFileSync(cli, "#!/bin/sh\nexit 75\n");
        if (mode === "entrant") other.cwd = reads === 4 ? cwd : thread.cwd;
        if (mode === "churn" && reads === 4) {
          unlinkSync(path);
          writeFileSync(ps, original);
        } else {
          if (mode === "churn" && (reads === 2 || reads === 5)) {
            other.procStart = "Thu Oct  1 22:53:3" + reads + " 2026";
            writeFileSync(ps, original + `echo "${other.pid} ${other.procStart}"\n`);
          }
          writeFileSync(path, JSON.stringify(other));
        }
        const status = reads % 2 ? thread.status : { type: "active", activeFlags: ["waitingOnApproval"] };
        return { thread: { ...thread, updatedAt, status } };
      };
      try {
        const result = await confirm();
        expect(reads).toBeGreaterThan(mode === "churn" || mode === "entrant" ? 5 : 2);
        return result;
      } finally {
        replies["thread/loaded/list"] = { data: [], nextCursor: null };
        writeFileSync(ps, original);
        writeFileSync(cli, listing);
        if (mode !== "churn" || reads !== 4) unlinkSync(path);
      }
    }
    async function step(target: BoardRequest | FieldRequest | EndRequest, text: string, answer: string, entrant = false) {
      const { action } = target;
      const request = transcript.user(text);
      const preview = transcript.bash(argv.join(" "));
      const before = refs();
      async function invoke(step: string, denied = false) {
        const proc = Bun.spawn([process.execPath, ...argv], {
          cwd, stdin: Buffer.from(text), stdout: "pipe", stderr: "pipe", timeout: 90_000,
          env: { ...env, PROOF_ACTION: action, PROOF_STEP: step, PROOF_BOARD_REQUEST: JSON.stringify(target) },
        });
        const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
        expect(code, action + " " + step + err + out).toBe(denied ? 1 : 0);
        const result = parseJson(out);
        if (!isRecord(result) || result.ok !== !denied || result.proof !== "controlled-sdk") throw Error(out);
        if (denied && action === "end") expect(Object.keys(result).sort()).toEqual(["ok", "proof", "reason", "stage"]);
        else expect(result).not.toHaveProperty("stage");
        if (denied) return result;
        expect(result).not.toHaveProperty("writer");
        expect(result).not.toHaveProperty("listing");
        if (!isRecord(result.value)) throw Error(out);
        return result.value;
      }
      if (action === "end") {
        const tip = remote("rev-parse", RECORD_REF);
        const competing = await addPeer(true);
        expect((await invoke("preview", true)).stage).toBe("writer");
        expect(remote("rev-parse", RECORD_REF)).toBe(competing.tip);
        remote("update-ref", RECORD_REF, tip, competing.tip);
      }
      const proposed = await invoke("preview");
      if (typeof proposed.question !== "string") throw Error("expected controlled question");
      expect(proposed.question).toContain(answer);
      expect(refs()).toBe(before);
      preview.finish(JSON.stringify(proposed));
      const assistant = transcript.final(proposed.question);
      const result = { type: "result", session_id: id, result: proposed.question, is_error: false };
      const reply = transcript.user(answer);
      const confirm = transcript.bash(argv.join(" "));
      expect(await readPickupTurns(join(home, ".claude"), cwd, id, AbortSignal.timeout(5_000))).toBeUndefined();
      const approval = { action, approved: true, head, request, tool: preview.call, assistant, result, reply };
      const file = join(root, "claude-" + action + ".json");
      if (action === "join") await invoke("confirm", true);
      const invalid = action === "join" ? { ...approval, tool: confirm.call }
        : action === "edit" ? { ...approval, result: { ...result, result: "different" } } : { ...approval, approved: false };
      writeFileSync(file, JSON.stringify(invalid));
      const rejected = await invoke("confirm", true);
      if (action === "end") expect(rejected.stage).toBe("approval");
      expect(refs()).toBe(before);
      writeFileSync(file, JSON.stringify(approval));
      if (action === "end") {
        const tip = remote("rev-parse", RECORD_REF);
        expect(proposed.question).toContain(tip);
        const moved = remote("commit-tree", tip + "^{tree}", "-p", tip, "-m", "new board tip");
        remote("update-ref", RECORD_REF, moved, tip);
        expect((await invoke("confirm", true)).stage).toBe("question");
        expect(remote("rev-parse", RECORD_REF)).toBe(moved);
        remote("update-ref", RECORD_REF, tip, moved);
        const port = gitRecordPort(gitAt(repo.dir, runner));
        if (!port) throw Error("missing record port");
        const path = sessionDocPath(own);
        const newer = await writeRecord(port, () => ({ ops: [{ op: "update", path, patch: { title: "Replacement" } }] }),
          { validate: validateRecordDoc });
        if (newer.kind !== "landed") throw Error(newer.kind);
        expect((await invoke("confirm", true)).stage).toBe("stamp");
        expect(remote("show", RECORD_REF + ":" + path)).toContain("Replacement");
        remote("update-ref", RECORD_REF, tip, newer.tip);
        const local = join(cwd, "unfinished-work");
        writeFileSync(local, "still editing");
        expect((await invoke("confirm", true)).stage).toBe("checkout");
        unlinkSync(local);
        const outbox = outboxDir(join(cwd, ".git"));
        mkdirSync(outbox, { recursive: true });
        const pending = join(outbox, "pending.json");
        writeFileSync(pending, "{}");
        await invoke("confirm", true);
        unlinkSync(pending);
        const proof = join(cwd, ".git/spec-driven-claude-registration-" + remote("rev-parse", tip + "^") + ".json");
        renameSync(proof, proof + ".absent");
        expect((await invoke("confirm", true)).stage).toBe("stamp");
        renameSync(proof + ".absent", proof);
        let scans = 0;
        replies["thread/loaded/list"] = () => ({ data: ++scans < 3 ? [] : ["entrant"], nextCursor: null });
        replies["thread/read"] = nativeThread("entrant", cwd);
        const refused = await invoke("confirm", true);
        expect(scans).toBeGreaterThanOrEqual(3);
        expect(refs()).toBe(before);
        expect(refused.stage).toBe("writer-refresh");
      }
      if (entrant) {
        const refused = await withActivity(() => invoke("confirm", true), "entrant");
        expect(refused.reason).toBe("Claude plan writer changed. Refresh the preview.");
        expect(refused.writer).toEqual({ check: "refresh-sessions", stage: "participation" });
        expect(refused.listing).toMatchObject({ code: 0, pending: false, stderr: false, timedOut: false });
        expect(refs()).toBe(before);
        await invoke("confirm", true);
        expect(refs()).toBe(before);
        confirm.finish(JSON.stringify(refused));
        transcript.final("Edit refused. Request a fresh preview.");
        return refused;
      }
      if (action === "edit") {
        const refused = await withActivity(() => invoke("confirm", true), "catalog");
        expect(refused.writer).toEqual({ check: "current", stage: "capture" });
        expect(refused.listing).toMatchObject({ code: 75, pending: false, stderr: false, timedOut: false });
        expect(refs()).toBe(before);
      }
      if (action === "join") {
        const refused = await withCodexChange(() => invoke("confirm", true), true);
        expect(refused.writer).toEqual({ check: "current", stage: "participation" });
        expect(refs()).toBe(before);
      }
      const complete = () => invoke("confirm");
      const completed = await (action === "end" ? withActivity(complete, "status")
        : action === "edit" ? withActivity(complete, "churn")
          : action === "join" ? withCodexChange(complete, false) : complete());
      const after = refs();
      await invoke("confirm", true);
      expect(refs()).toBe(after);
      confirm.finish(JSON.stringify(completed));
      transcript.final(String(completed.kind));
      return completed;
    }
    const spec = SPEC;
    const tip = () => remote("rev-parse", RECORD_REF);
    const doc = (path: string) => JSON.parse(remote("show", RECORD_REF + ":" + path));
    const joined = await step({ action: "join", spec }, "join " + spec, "Yes, join this spec");
    const banner = remote("rev-parse", "main");
    expect(joined).toMatchObject({ kind: "joined", sha: tip(), main: banner });
    expect(remote("rev-parse", banner + "^")).toBe(head);
    const checkAfterEnd = await staleCodexReader(repo, peer, { bin, home, root: codex, revision, replies }, id);
    const reader = { bin, home, root: codex, revision, replies };
    expect(await observe(repo, reader, ["context", spec, "2"])).toContain("Board: live · plan v1");
    const initial = await sessionNotice(repo, reader);
    expect(initial).toMatchObject({ version: 1, tip: joined.sha });
    expect(initial).not.toHaveProperty("notice");
    const update = { action: "edit", spec, task: "Alpha", text: "Approved wording" } as const;
    await step(update, "update " + spec, "Yes, update this plan", true);
    const edit = await step(update, "update " + spec, "Yes, update this plan");
    expect(edit).toMatchObject({ kind: "landed", sha: tip() });
    expect(joined.sha).toBe(remote("rev-parse", RECORD_REF + "^"));
    expect(doc(phaseDocPath(spec, "2")).tasks).toMatchObject([{ text: "Approved wording" }, { text: "Beta" }]);
    const field = await step({ action: "field", intent: { spec, key: "focus", focus: "add", value: "must" } },
      "focus add " + spec + " must", "Yes, change this field");
    expect(field).toMatchObject({ kind: "landed", sha: tip() });
    expect(edit.sha).toBe(remote("rev-parse", RECORD_REF + "^"));
    expect(doc(specDocPath(spec))).toMatchObject({ planVersion: 2, focus: "must" });
    expect(doc(sessionDocPath(own))).toMatchObject({ ref: own, spec, planVersion: 2 });
    await sessionNotice(repo, reader, true);
    const independent = await observe(repo, reader, ["context", spec, "2"]);
    expect(independent).toContain("Board: live · plan v2");
    expect(independent).toContain("Approved wording");
    expect(await sessionNotice(repo, reader)).toMatchObject({ version: 2, tip: field.sha,
      notice: "Plan changed since this session loaded it (v1 → v2): plan edited" });
    expect(await sessionNotice(repo, reader)).not.toHaveProperty("notice");
    expect(await sessionNotice(peer, reader, true)).toBeUndefined();
    const arrived = await addPeer(false);
    const ended = await step({ action: "end", spec }, "end " + spec, "Yes, end this registration");
    expect(ended).toMatchObject({ kind: "ended", sha: tip() });
    expect(remote("rev-parse", RECORD_REF + "^")).toBe(arrived.tip);
    expect(remote("diff", "--name-only", arrived.tip, tip())).toBe(sessionDocPath(own));
    expect(remote("ls-tree", tip(), "--", sessionDocPath(own))).toBe("");
    expect(doc(sessionDocPath(arrived.doc.ref))).toEqual(arrived.doc);
    await checkAfterEnd();
    expect(await sessionNotice(peer, reader)).not.toHaveProperty("notice");
    expect(remote("rev-parse", "main")).toBe(banner);
    expect(pilot.git("rev-parse", "HEAD")).toBe(head);
    expect(pilot.git("status", "--porcelain")).toBe("");
    unlinkSync(sessionPath);
    await installedCodexBoard(repo, { pilot, codex, claude, sessionId, replies, env: setup.env, args, mode });
  });
}
