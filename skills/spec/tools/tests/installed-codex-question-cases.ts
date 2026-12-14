import { expect } from "bun:test";
import { mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { basename, join } from "node:path";
import { questionCommand } from "../commands/question";
import { isRecord } from "../core/frontmatter";
import { gitAt } from "../core/git";
import { parseJson } from "../core/json";
import type { Runner } from "../core/run";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { phaseDocPath, questionDocPath, specDocPath, validateRecordDoc } from "../plan/kinds";
import { RECORD_LAYOUT, RECORD_REF } from "../record/layout";
import { listOutbox, outboxDir } from "../record/outbox";
import { gitRecordPort } from "../record/ref";
import { writeRecord } from "../record/write";
import { readActor, sessionDocPath } from "../sessions/session-doc";
import { questionTurns } from "./installed-question-turns";
import { installedClaudeAnswers } from "./installed-claude-answer-cases";
import type { TestRepo } from "./git-repo";
import { withBoardPilot } from "./installed-board-pilot";
import { receiverTurns } from "./installed-claude-file-receiver";
import { sessionDoc } from "./record-factories";

export async function installedCodexQuestions(repo: TestRepo, runner: Runner, receiver?: "claude") {
  const port = gitRecordPort(gitAt(repo.dir, runner));
  if (!port) throw Error("missing board");
  const spec = "alpha";
  const remote = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
  const tip = () => remote("rev-parse", RECORD_REF);
  const version = (path: string) => remote("rev-parse", RECORD_REF + ":" + path);
  const doc = (path: string) => parseJson(remote("show", RECORD_REF + ":" + path));
  const main = remote("rev-parse", "main");
  const peer = repo.clone("question-reader");
  const list = (...args: string[]) => questionCommand(peer.dir, ["list", ...args], undefined,
    { runner, env: { CLAUDE_CODE_SESSION_ID: "reader" }, now: () => new Date() });
  const resumePhase = receiver === "claude" ? "2" : "1";
  const note = "Continue after the decision.\n";
  await withBoardPilot(repo, runner, async host => {
    const { cwd, bin, sessionId, replies, codex, pilot } = host;
    const actor = { ref: { source: LOCAL_CODEX, id: sessionId }, host: hostname() };
    const path = sessionDocPath(actor.ref);
    const session = sessionDoc({ ...actor, branch: "main", who: "spec-tests", tree: basename(cwd), spec, planVersion: 1 });
    const setup = await writeRecord(port, () => ({ ops: [
      { op: "update", path: specDocPath(spec), patch: { layout: RECORD_LAYOUT } },
      { op: "update", path: phaseDocPath(spec, resumePhase), patch: { handoff: { note, by: "peer", at: "2026-12-11T10:00:00Z" } } },
      { op: "create", path, doc: session },
    ] }), { validate: validateRecordDoc });
    if (setup.kind !== "landed") throw Error(setup.kind);
    const initial = [specDocPath(spec), phaseDocPath(spec, "1"), phaseDocPath(spec, "2")].map(version);
    const { history, turns, message, invoke, preview } = questionTurns(host, remote);
    const reply = ["reply", "question"];
    const branch = "feat/alpha";
    const worker = "returning-worker";
    const run = (args: string[], denied = false) => invoke(["--joined", ...args], denied, worker);
    const endFixtureSession = async (registration: string) => {
      const ifVersion = version(registration);
      const ended = await writeRecord(port, () => ({ ops: [{ op: "delete", path: registration, ifVersion }] }),
        { validate: validateRecordDoc });
      if (ended.kind !== "landed") throw Error(ended.kind);
      return ended.tip;
    };
    const resume = ["resume", spec, resumePhase];
    function prepareWorker() {
      pilot.git("switch", "-q", "-c", branch);
      pilot.git("push", "-q", "origin", branch);
    }
    async function blockedResume() {
      const before = remote("show-ref");
      turns.length = 0;
      message(resume.join(" "));
      await run(resume, true);
      expect(remote("show-ref")).toBe(before);
    }
    async function resumeAnswered(expected: string) {
      turns.length = 0;
      message(resume.join(" "));
      const receiverHost = receiverTurns({ root: codex, turns, note }, resumePhase);
      const before = remote("show-ref");
      const orientation = await run(resume);
      expect(orientation.commentary).toContain(expected);
      expect(remote("show-ref")).toBe(before);
      receiverHost.reply(orientation, "Yes, resume");
      expect(await run(["reply", ...resume])).toMatchObject({ kind: "working", plan: "joined" });
      return receiverHost;
    }
    const park = [receiver === "claude" ? "ask" : "park", spec, "2", "Which color?", "Green"];
    const answer = ["answer", spec, "2"];
    const q1 = questionDocPath(spec, "q1");
    const q2 = questionDocPath(spec, "q2");
    const unpark = ["unpark", spec, "1"];
    async function approveGate() {
      const gate = await preview(unpark);
      expect(gate.text).not.toMatch(/[a-f0-9]{16}/);
      const explicit = "I approve this gate.";
      message(explicit, false);
      expect(await invoke(reply)).toMatchObject({ kind: "landed", sha: tip(),
        question: { id: "q2", about: "alpha#1:1.1", state: "answered" } });
      expect(await list()).toBe("question: none open on the board");
      expect(await list("--all")).toContain(explicit);
      expect(doc(q2)).toMatchObject({ answer: { actor, text: explicit } });
      return explicit;
    }
    const outbox = outboxDir(join(cwd, ".git"));
    const pending = join(outbox, "pending");
    message(park.slice(0, 3).join(" "));
    await invoke(park, true);
    message(park.slice(0, 4).join(" ") + " --recommend Green");
    mkdirSync(outbox, { recursive: true });
    writeFileSync(pending, "unresolved");
    await invoke(park, true);
    expect(readFileSync(pending, "utf8")).toBe("unresolved");
    unlinkSync(pending);
    expect(tip()).toBe(setup.tip);
    expect(await invoke(park)).toMatchObject({ kind: "landed", sha: tip(),
      question: { id: "q1", about: "alpha#2", state: "parked" } });
    expect(await list()).toContain('q1 · alpha · phase 2 — "Which color?"');
    expect(doc(q1)).toMatchObject({ askedBySession: actor, question: park[3], recommend: park[4] });
    if (receiver === "claude") {
      message("park alpha 1 Approve the gate?");
      await invoke(["park", spec, "1", "Approve the gate?"]);
      expect(doc(q2)).toMatchObject({ kind: "gate", askedBySession: actor });
      await endFixtureSession(path);
      replies["thread/loaded/list"] = { data: [], nextCursor: null };
      await installedClaudeAnswers(repo, host, port);
      expect(await list()).not.toContain("q1");
      expect(await list("--all")).toContain('by spec-tests: "Blue"');
      const answered = doc(q1);
      const author = isRecord(answered) && isRecord(answered.answer) && readActor(answered.answer.actor);
      if (!author || author.ref.source.runtime !== "claude") throw Error("missing Claude answer author");
      const registration = sessionDocPath(author.ref);
      expect(doc(registration)).toMatchObject(author);
      unlinkSync(host.sessionPath);
      prepareWorker();
      await blockedResume();
      await endFixtureSession(registration);
      await blockedResume();
      expect(doc(q2)).not.toHaveProperty("answer");
      const returning = await writeRecord(port, () => ({ ops: [{ op: "create", path, doc: { ...session, branch } }] }),
        { validate: validateRecordDoc });
      if (returning.kind !== "landed") throw Error(returning.kind);
      turns.length = 0;
      await approveGate();
      await endFixtureSession(path);
      await resumeAnswered("Blue");
      expect(doc(q1)).toEqual(answered);
      expect(doc(q1)).toMatchObject({ askedBySession: actor });
      expect([specDocPath(spec), phaseDocPath(spec, "1"), phaseDocPath(spec, "2")].map(version)).toEqual(initial);
      expect(remote("rev-parse", "main")).toBe(main);
      expect(pilot.git("status", "--porcelain")).toBe("");
      return;
    }
    const open = tip();
    await invoke(reply, true);
    message(answer.join(" "));
    await invoke(answer, true, "wrong-actor");
    const ask = async () => {
      const prompt = await preview(answer);
      expect(prompt.text).not.toMatch(/[a-f0-9]{16}/);
      const text = message("Red", false);
      return { prompt, text };
    };
    const lost = await ask();
    const original = lost.prompt.text;
    lost.prompt.text += " changed";
    await invoke(reply, true);
    lost.prompt.text = original;
    history.mismatch = true;
    await invoke(reply, true);
    expect(history.checks).toBeGreaterThan(0);
    history.mismatch = false;
    expect(tip()).toBe(open);
    await ask();
    const changed = await writeRecord(port, () => ({ ops: [{ op: "update", path: q1, patch: { question: "Which accent?" } }] }),
      { validate: validateRecordDoc });
    if (changed.kind !== "landed") throw Error(changed.kind);
    await invoke(reply, true);
    expect(tip()).toBe(changed.tip);
    expect(doc(q1)).not.toHaveProperty("answer");
    await ask();
    const git = join(bin, "git");
    const executable = Bun.which("git");
    if (!executable) throw Error("missing git");
    writeFileSync(git, '#!/bin/sh\nif [ "$1" = push ]; then exit 1; fi\nexec "' + executable + '" "$@"\n', { mode: 0o755 });
    try { await invoke(reply, true); } finally { unlinkSync(git); }
    expect(tip()).toBe(changed.tip);
    expect(listOutbox(outbox)).toBeEmpty();
    await invoke(reply, true);
    const fresh = await ask();
    expect(fresh.prompt.text).toContain("Which accent?");
    expect(await invoke(reply)).toMatchObject({ kind: "landed", sha: tip(),
      question: { id: "q1", about: "alpha#2", state: "answered" } });
    expect(doc(q1)).toMatchObject({ answer: { text: "Red", actor, by: "spec-tests" } });
    const firstDone = version(q1);
    message("park alpha 1 Approve the gate?");
    writeFileSync(git, `#!/bin/sh
if [ "$1" = fetch ] && [ -f "$TMPDIR/pushed" ]; then exit 1; fi
if [ "$1" = push ]; then touch "$TMPDIR/pushed"; fi
exec "${executable}" "$@"
`, { mode: 0o755 });
    try {
      expect(await invoke(["park", spec, "1", "Approve the gate?"], true)).toMatchObject({ reason: expect.stringContaining("Check the shared board") });
    } finally { unlinkSync(git); }
    expect(doc(q2)).toMatchObject({ kind: "gate", askedBySession: actor });
    const pendingGate = tip();
    await invoke(reply, true);
    expect(tip()).toBe(pendingGate);
    expect(await list()).toContain("q2 · alpha · phase 1 · task 1.1 (approval)");
    await preview(unpark);
    message("Yes, approve", false);
    await invoke(reply, true);
    expect(tip()).toBe(pendingGate);
    expect(doc(q2)).not.toHaveProperty("answer");
    const explicit = await approveGate();
    expect(doc(path)).toMatchObject({ ...actor, spec, mode: "execute", planVersion: 1 });
    expect(version(q1)).toBe(firstDone);
    expect([specDocPath(spec), phaseDocPath(spec, "1"), phaseDocPath(spec, "2")].map(version)).toEqual(initial);
    const ended = await endFixtureSession(path);
    message("park alpha 2");
    await invoke(park, true);
    expect(tip()).toBe(ended);

    prepareWorker();
    const receiverHost = await resumeAnswered(explicit);
    receiverHost.select("update");
    const update = ["update", spec, "1", "--task", "1.1"];
    const claimed = remote("show-ref");
    await run([...update, "--evidence", "supplied approval"], true);
    expect(remote("show-ref")).toBe(claimed);
    expect(await run(update)).toMatchObject({ kind: "updated", task: "1.1", evidence: expect.stringContaining(explicit) });
    expect(doc(phaseDocPath(spec, "1"))).toMatchObject({ handoff: { note }, tasks: [
      { done: true, evidence: expect.stringContaining(explicit), doneBySession: { ref: { source: LOCAL_CODEX, id: worker } } },
    ] });
    expect(doc(q2)).toMatchObject({ answer: { actor, text: explicit } });
    expect(remote("rev-parse", branch)).toBe(main);
    expect(remote("rev-parse", "main")).toBe(main);
    expect(pilot.git("status", "--porcelain")).toBe("");
  });
}
