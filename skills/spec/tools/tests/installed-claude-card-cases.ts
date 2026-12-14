import { expect } from "bun:test";
import { mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { basename, join } from "node:path";
import { cardDocPath, sourceDocPath } from "../cards/paths";
import { isRecord } from "../core/frontmatter";
import { gitAt } from "../core/git";
import { parseJson } from "../core/json";
import type { Runner } from "../core/run";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { validateRecordDoc } from "../plan/kinds";
import { RECORD_REF, RECORD_TRACKING_REF } from "../record/layout";
import { gitRecordPort } from "../record/ref";
import { writeRecord } from "../record/write";
import { readPickupTurns } from "../runtime/claude/pickup-authority-transcript";
import { legacyClaudeRef } from "../sessions/own";
import { sessionDocPath } from "../sessions/session-doc";
import { nativeThread } from "./codex-fixture";
import type { TestRepo } from "./git-repo";
import { withBoardPilot } from "./installed-board-pilot";
import { messages } from "./claude-sdk-fixture";
import { cardDoc, sessionDoc, sourceDoc } from "./record-factories";

export async function installedClaudeCard(repo: TestRepo, runner: Runner, mode: "create" | "prep") {
  const observer = repo.clone("independent-codex");
  const port = gitRecordPort(gitAt(repo.dir, runner));
  if (!port) throw Error("missing local board");
  const remote = (...argv: string[]) => repo.git("--git-dir", repo.origin, ...argv);
  const tip = () => remote("rev-parse", RECORD_REF);
  const raw = (path: string) => remote("show", RECORD_REF + ":" + path);
  const main = remote("rev-parse", "main");
  const spec = "alpha";
  const card = "c1";
  const path = cardDocPath(card);
  const origin = sourceDocPath(card, "a");
  await withBoardPilot(repo, runner, async host => {
    const { root, home, cwd, codex, claude, replies, version, sessionPath, session } = host;
    const [installer, socket, claudeHome, revision] = host.args;
    const id = crypto.randomUUID();
    const actor = { ref: legacyClaudeRef(id), host: hostname() };
    const old = { ref: { source: LOCAL_CODEX, id }, host: hostname() };
    const stamp = sessionDocPath(actor.ref);
    const registration = { ...sessionDoc({ ...actor, tree: basename(cwd), who: "spec-tests", spec, branch: "main",
      mode: "prep", title: "prep alpha", edited: 0, ahead: 0 }), extension: { keep: true } };
    const source = sourceDoc({ card, quote: "Original request." });
    const before = await writeRecord(port, () => ({ ops: [
      { op: "create", path: stamp, doc: registration },
      { op: "create", path, doc: cardDoc({ id: card, assignee: "spec-tests", coveredBy: [spec] }) },
      { op: "create", path: origin, doc: { ...source, actor: old } },
    ] }), { validate: validateRecordDoc });
    if (before.kind !== "landed") throw Error(before.kind);
    const prior = raw(origin);
    const reader = join(codex, "skills/spec/tools/runtime/codex/card-source-read.ts");
    const readerDir = realpathSync(observer.dir);
    const read = async (expected: string = revision, denied = false) => {
      const original = remote("show-ref");
      replies["thread/loaded/list"] = { data: [id], nextCursor: null };
      replies["thread/read"] = nativeThread(id, readerDir);
      const proc = Bun.spawn([process.execPath, reader, "--revision", expected, "card", "sources", card], {
        cwd: readerDir, stdout: "pipe", stderr: "pipe", timeout: 30_000, env: { ...host.env, CODEX_THREAD_ID: id },
      });
      const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
      replies["thread/loaded/list"] = { data: [], nextCursor: null };
      expect(code, err + out).toBe(denied ? 1 : 0);
      expect(remote("show-ref")).toBe(original);
      const result = parseJson(out);
      if (!isRecord(result) || result.ok !== !denied) throw Error(out);
      if (denied) return {};
      if (!isRecord(result.value)) throw Error(out);
      return result.value;
    };
    await read("wrong revision", true);
    const initial = { letter: "a", source, recordedBy: old };
    expect(await read()).toMatchObject({ live: true, sha: before.tip, sources: [initial] });
    const live = { ...session, sessionId: id, status: "busy" };
    writeFileSync(sessionPath, JSON.stringify(live));
    const project = join(home, ".claude/projects/-pilot");
    mkdirSync(project, { recursive: true });
    const turns = messages(join(project, id + ".jsonl"), cwd, id);
    const init = { type: "system", subtype: "init", cwd, session_id: id,
      plugins: [{ name: "spec-driven", source: "spec-driven@inline", path: claude, version }] };
    writeFileSync(join(root, "claude-init.json"), JSON.stringify(init));
    const tools = join(claude, "skills/spec/tools");
    const argv = ["--preload", join(tools, "tests/installed-claude-board.ts"), join(tools, "spec.ts"), "context", "-"];
    const quote = 'Keep  "both" events.';
    const url = "https://example.invalid/%41?x=1#original";
    const text = "card source c1 " + quote;
    const action = "card-source";
    const args = ["card", "source", card, "--quote", quote, "--app", "mail", "--at", "2026-12-01",
      "--ref", "request 7", "--person", "Alex", "--ref-url", url];
    const grant = join(root, "claude-card-source.json");
    async function invoke(step: string, denied = false, proposal = args) {
      const child = Bun.spawn([process.execPath, ...argv], {
        cwd, stdin: Buffer.from(text), stdout: "pipe", stderr: "pipe", timeout: 90_000,
        env: { ...host.env, PROOF_SOURCE: "sdk", PROOF_ACTION: action, PROOF_STEP: step,
          PROOF_CODEX_HOME: installer, PROOF_CLAUDE_HOME: claudeHome, PROOF_SOCKET: socket,
          PROOF_REVISION: revision, PROOF_ROOT: root, PROOF_BOARD_REQUEST: JSON.stringify({ action, args: proposal }) },
      });
      const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
      expect(code, step + err + out).toBe(denied ? 1 : 0);
      const result = parseJson(out);
      if (!isRecord(result) || result.ok !== !denied || result.proof !== "controlled-sdk") throw Error(out);
      if (denied) return {};
      if (!isRecord(result.value)) throw Error(out);
      return result.value;
    }
    async function preview(mode: "prep" | "create") {
      const current = tip();
      const request = turns.user(text);
      const call = turns.bash(argv.join(" "));
      const draft = await invoke("preview");
      if (typeof draft.question !== "string") throw Error("missing source question");
      expect(draft.question).toContain(JSON.stringify(quote));
      expect(draft.question).toContain(url);
      expect(draft.question).toContain("Keep the " + mode + " registration");
      expect(tip()).toBe(current);
      call.finish(JSON.stringify(draft));
      const assistant = turns.final(draft.question);
      const reply = turns.user("Yes, add this source");
      const confirmation = turns.bash(argv.join(" "));
      expect(await readPickupTurns(join(home, ".claude"), cwd, id, AbortSignal.timeout(5000))).toBeUndefined();
      const approval = { action, approved: true, head: main, request, tool: call.call, assistant,
        result: { type: "result", session_id: id, result: draft.question, is_error: false }, reply };
      return { approval, finish() { confirmation.finish("done"); turns.final("Done."); } };
    }
    const first = await preview("prep");
    await invoke("confirm", true);
    writeFileSync(grant, JSON.stringify({ ...first.approval, approved: false }));
    await invoke("confirm", true);
    writeFileSync(grant, JSON.stringify(first.approval));
    await invoke("confirm", true, args.with(4, "Other quote"));
    await invoke("confirm", true, args.with(10, "Changed reference"));
    writeFileSync(sessionPath, JSON.stringify({ ...live, sessionId: crypto.randomUUID() }));
    await invoke("confirm", true);
    writeFileSync(sessionPath, JSON.stringify(live));
    expect(tip()).toBe(before.tip);
    const title = mode === "create" ? "create alpha" : "prep alpha with input";
    const changed = await writeRecord(port, () => ({ ops: [
      { op: "update", path: stamp, patch: { mode, title } },
    ] }), { validate: validateRecordDoc });
    if (changed.kind !== "landed") throw Error(changed.kind);
    await invoke("confirm", true);
    expect(tip()).toBe(changed.tip);
    first.finish();
    const current = await preview(mode);
    expect(current.approval.result.result).toContain(JSON.stringify(title));
    await invoke("confirm", true);
    writeFileSync(grant, JSON.stringify(current.approval));
    const cardBefore = raw(path);
    expect(await invoke("confirm")).toMatchObject({ kind: "landed", sha: tip() });
    const published = tip();
    const added = sourceDocPath(card, "b");
    expect(remote("diff", "--name-only", changed.tip, published).split("\n").sort()).toEqual([added, stamp].sort());
    expect(raw(origin)).toBe(prior);
    expect(raw(path)).toBe(cardBefore);
    const after = parseJson(raw(stamp));
    if (!isRecord(after)) throw Error("missing registration");
    expect(after).toEqual({ ...registration, mode, title, lastWriteAt: after.lastWriteAt });
    expect(after.lastWriteAt).not.toBe(registration.lastWriteAt);
    await invoke("confirm", true);
    expect(tip()).toBe(published);
    current.finish();
    expect(observer.git("rev-parse", RECORD_TRACKING_REF)).toBe(before.tip);
    const recorded = { card, quote, role: "mention", app: "mail", occurredAt: "2026-12-01", person: "Alex", ref: "request 7", refUrl: url };
    const sources = [initial, { letter: "b", source: recorded, recordedBy: actor }];
    expect(await read()).toEqual({ card, live: true, line: "Published board sources at " + published,
      ageMs: 0, pending: false, sha: published, sources });
    observer.git("remote", "set-url", "origin", join(root, "missing.git"));
    expect(await read()).toMatchObject({ live: false, sha: published, line: expect.stringContaining("Cached"), sources });
    expect(remote("rev-parse", "main")).toBe(main);
    expect(observer.git("status", "--porcelain")).toBe("");
    expect(host.pilot.git("status", "--porcelain")).toBe("");
  });
}
