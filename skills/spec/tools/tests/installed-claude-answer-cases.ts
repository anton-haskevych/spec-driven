import { expect } from "bun:test";
import { mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { basename, join } from "node:path";
import { isRecord } from "../core/frontmatter";
import { parseJson } from "../core/json";
import { questionDocPath, validateRecordDoc } from "../plan/kinds";
import { RECORD_REF } from "../record/layout";
import { outboxDir } from "../record/outbox";
import type { RecordPort } from "../record/ref";
import { writeRecord } from "../record/write";
import { readPickupTurns } from "../runtime/claude/pickup-authority-transcript";
import { legacyClaudeRef } from "../sessions/own";
import { sessionDocPath } from "../sessions/session-doc";
import { observe } from "./codex-board-read";
import type { TestRepo } from "./git-repo";
import type { withBoardPilot } from "./installed-board-pilot";
import { messages } from "./claude-sdk-fixture";
import { sessionDoc } from "./record-factories";

type Pilot = Parameters<Parameters<typeof withBoardPilot>[2]>[0];

export async function installedClaudeAnswers(repo: TestRepo, host: Pilot, port: RecordPort) {
  const { root, home, bin, cwd, codex, claude, sessionPath, session, replies, version, args } = host;
  const [installer, socket, claudeHome, revision] = args;
  const id = crypto.randomUUID();
  const spec = "alpha";
  const actor = { ref: legacyClaudeRef(id), host: hostname() };
  const path = sessionDocPath(actor.ref);
  const doc = sessionDoc({ ...actor, branch: "main", tree: basename(cwd), who: "spec-tests", spec, planVersion: 1 });
  const registration = await writeRecord(port, () => ({ ops: [{ op: "create", path, doc }] }), { validate: validateRecordDoc });
  if (registration.kind !== "landed") throw Error(registration.kind);
  const remote = (...argv: string[]) => repo.git("--git-dir", repo.origin, ...argv);
  const tip = () => remote("rev-parse", RECORD_REF);
  const refs = () => remote("show-ref");
  const q1 = questionDocPath(spec, "q1");
  const live = { ...session, sessionId: id, status: "busy" };
  writeFileSync(sessionPath, JSON.stringify(live));
  const project = join(home, ".claude/projects/-pilot");
  mkdirSync(project, { recursive: true });
  const turns = messages(join(project, id + ".jsonl"), cwd, id);
  const init = { type: "system", subtype: "init", cwd, session_id: id,
    plugins: [{ name: "spec-driven", source: "spec-driven@inline", path: claude, version }] };
  const initPath = join(root, "claude-init.json");
  writeFileSync(initPath, JSON.stringify(init));
  const tools = join(claude, "skills/spec/tools");
  const argv = ["--preload", join(tools, "tests/installed-claude-board.ts"), join(tools, "spec.ts"), "context", "-"];
  const grant = join(root, "claude-answer.json");
  const call = async (phase: string, step: "preview" | "confirm", denied = false) => {
    const request = { action: "answer", spec, phase };
    const proc = Bun.spawn([process.execPath, ...argv], {
      cwd, stdin: Buffer.from("answer " + spec + " " + phase), stdout: "pipe", stderr: "pipe", timeout: 90_000,
      env: { ...host.env, PROOF_SOURCE: "sdk", PROOF_ACTION: "answer", PROOF_STEP: step, PROOF_ROOT: root,
        PROOF_CLAUDE_HOME: claudeHome, PROOF_CODEX_HOME: installer, PROOF_SOCKET: socket, PROOF_REVISION: revision,
        PROOF_BOARD_REQUEST: JSON.stringify(request) },
    });
    const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
    expect(code, step + err + out).toBe(denied ? 1 : 0);
    const result = parseJson(out);
    if (!isRecord(result) || result.proof !== "controlled-sdk" || result.ok !== !denied) throw Error(out);
    if (denied) return {};
    if (!isRecord(result.value)) throw Error(out);
    return result.value;
  };
  const reader = repo.clone("answer-reader");
  const read = async () => {
    const before = refs();
    const text = await observe(reader, { bin, home, root: codex, revision, replies }, ["context", spec, "2"]);
    expect(refs()).toBe(before);
    return text;
  };
  async function propose() {
    const before = refs();
    const request = turns.user("answer alpha 2");
    const preview = turns.bash(argv.join(" "));
    const result = await call("2", "preview");
    expect(refs()).toBe(before);
    const question = result.question;
    if (typeof question !== "string") throw Error("missing answer preview");
    expect(question).not.toMatch(/[a-f0-9]{16}/);
    preview.finish(JSON.stringify(result));
    const assistant = turns.final(question);
    const reply = turns.user("Blue");
    const confirm = turns.bash(argv.join(" "));
    const approval = { approved: true, head: host.pilot.git("rev-parse", "HEAD"), request, reply, action: "answer", tool: preview.call,
      assistant, result: { type: "result", is_error: false, session_id: id, result: question } };
    expect(await readPickupTurns(join(home, ".claude"), cwd, id, AbortSignal.timeout(5000))).toBeUndefined();
    return { approval, question, finish() { confirm.finish("done"); turns.final("Done."); } };
  }
  expect(await read()).toContain("Which color?");
  const original = refs();
  turns.user("answer alpha 1");
  await call("1", "preview", true);
  turns.final("Gate requires separate approval.");
  const first = await propose();
  expect(first.question).toContain("Which color?");
  expect(first.question).toContain("Green");
  await call("2", "confirm", true);
  writeFileSync(grant, JSON.stringify({ ...first.approval, reply: { type: "user", message: { role: "user", content: "Blue" } } }));
  await call("2", "confirm", true);
  writeFileSync(grant, JSON.stringify(first.approval));
  writeFileSync(sessionPath, JSON.stringify({ ...live, sessionId: crypto.randomUUID() }));
  await call("2", "confirm", true);
  writeFileSync(sessionPath, JSON.stringify(live));
  writeFileSync(initPath, JSON.stringify({ ...init, session_id: crypto.randomUUID() }));
  await call("2", "confirm", true);
  writeFileSync(initPath, JSON.stringify(init));
  expect(refs()).toBe(original);
  const newer = await writeRecord(port, () => ({ ops: [{ op: "update", path: q1, patch: { question: "Which accent?" } }] }),
    { validate: validateRecordDoc });
  if (newer.kind !== "landed") throw Error(newer.kind);
  await call("2", "confirm", true);
  expect(tip()).toBe(newer.tip);
  first.finish();
  const fresh = await propose();
  expect(fresh.question).toContain("Which accent?");
  const approvals = () => readdirSync(join(cwd, ".git")).filter(name => name.startsWith("spec-driven-claude-answer-")).sort()
    .map(name => readFileSync(join(cwd, ".git", name), "utf8"));
  const before = approvals();
  expect(before).toHaveLength(2);
  await call("2", "confirm", true);
  writeFileSync(grant, JSON.stringify(fresh.approval));
  const outbox = outboxDir(join(cwd, ".git"));
  mkdirSync(outbox, { recursive: true });
  const pending = join(outbox, "pending");
  writeFileSync(pending, "unfinished");
  await call("2", "confirm", true);
  expect(readFileSync(pending, "utf8")).toBe("unfinished");
  unlinkSync(pending);
  expect(tip()).toBe(newer.tip);
  expect(approvals()).toEqual(before);
  expect(await call("2", "confirm")).toMatchObject({ kind: "landed", sha: tip() });
  const consumed = approvals();
  expect(consumed.filter((digest, index) => digest !== before[index])).toHaveLength(1);
  expect(consumed.every(digest => /^[0-9a-f]{64}$/.test(digest))).toBeTrue();
  expect(remote("rev-parse", RECORD_REF + "^")).toBe(newer.tip);
  expect(parseJson(remote("show", RECORD_REF + ":" + q1))).toMatchObject({ answer: { text: "Blue", actor, by: "spec-tests" } });
  const complete = refs();
  await call("2", "confirm", true);
  expect(approvals()).toEqual(consumed);
  expect(refs()).toBe(complete);
  fresh.finish();
  const answered = await read();
  expect(answered).toContain("Blue");
  expect(answered).toContain("Which accent?");
  expect(answered).not.toContain("Which color?");
}
