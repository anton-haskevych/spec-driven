import { expect } from "bun:test";
import { readFileSync, readdirSync, realpathSync, unlinkSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { basename, join } from "node:path";
import { manageClaim } from "../claims/managed";
import { managedBoard, type ManagedBoardDeps } from "../commands/managed-board";
import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import { readPhaseDoc } from "../plan/docs/phase-doc";
import { phaseDocPath, questionDocPath, validateRecordDoc } from "../plan/kinds";
import { readPlans } from "../plan/read-plans";
import { parseDoc } from "../record/document";
import { RECORD_LAYOUT, RECORD_REF } from "../record/layout";
import { listOutbox, outboxDir } from "../record/outbox";
import { gitRecordPort } from "../record/ref";
import { writeRecord } from "../record/write";
import { originalProof } from "../runtime/codex/entry-recovery";
import { successEvidence } from "../runtime/codex/entry-success";
import { entryFile } from "../runtime/codex/managed-entry-intent";
import { runPhaseNote, type PhaseNoteWriter } from "../runtime/codex/phase-note";
import { sessionDocPath } from "../sessions/session-doc";
import { claimDeps, claimPath, preview, take, target } from "./claims-managed-fixture";
import type { TestRepo } from "./git-repo";
import { joinedDocs, phaseDoc, questionDoc, sessionDoc, task } from "./record-factories";
import { claimant as own, claudeSource } from "./runtime-claim-factories";
import { withSettings } from "./tree";

const { spec, phase } = target;
const holder = { host: hostname(), user: "spec-tests" };
const actor = { ref: own, host: holder.host };
const at = "2026-12-11T12:00:00Z";
const note = "Continue after approval.\n";
const previous = { at, by: "prior", note: "Check the decision.\n" };
const approved = task({ done: true, doneAt: at, doneBy: "prior", evidence: "docs/approval.md" });
const row = phaseDoc({ code: false, handoff: previous, tasks: [approved, task({ id: "1.2" })] });
const path = phaseDocPath(spec, phase);
const question = questionDocPath(spec, "q1");
const answer = questionDoc({ about: spec + "#" + phase, answer: { by: "owner", at, text: "Proceed." } });

function receipts(common: string) {
  return readdirSync(common).filter(name => name.startsWith("spec-driven-phase-note-"))
    .map(name => ({ name, text: readFileSync(join(common, name), "utf8") }));
}

function recorder(common: string, isolated: Runner) {
  const unexpected: string[] = [];
  const sends: { refspec: string; queue: ReturnType<typeof listOutbox>; proofs: ReturnType<typeof receipts> }[] = [];
  const runner: Runner = { run(argv, options) {
    if (argv[0] !== "git") {
      unexpected.push(argv.join(" "));
      throw Error("Expected Git only");
    }
    if (argv.includes("push")) sends.push({ refspec: argv.at(-1)!, queue: listOutbox(outboxDir(common), [own.source]),
      proofs: receipts(common) });
    return isolated.run(argv, { ...options, env: { ...options?.env, GIT_ALLOW_PROTOCOL: "file" } });
  } };
  return { runner, unexpected, sends };
}

async function prepare(repo: TestRepo, runner: Runner) {
  withSettings(repo);
  repo.git("add", "--", "docs/specs/_playbook/settings.md");
  repo.git("commit", "-qm", "fixture settings");
  repo.git("push", "-q", "origin", "main");
  const cwd = realpathSync(repo.dir);
  const head = repo.git("rev-parse", "HEAD");
  const git = gitAt(cwd, runner);
  const port = gitRecordPort(git);
  if (!port) throw Error("Missing fixture origin");
  const docs = { ...joinedDocs(spec, [row], { layout: RECORD_LAYOUT }), [question]: answer,
    [sessionDocPath(own)]: sessionDoc({ ...actor, spec, branch: "main", tree: basename(cwd), who: holder.user, planVersion: 1 }) };
  const seed = await writeRecord(port, () => ({ ops: Object.entries(docs).map(([path, doc]) => ({ op: "create", path, doc })) }),
    { validate: validateRecordDoc });
  if (seed.kind !== "landed") throw Error(JSON.stringify(seed));
  const base = claimDeps(cwd, runner);
  const sources = [claudeSource, own.source];
  const claims = { ...base, holder, async read() {
    const result = await base.read();
    if (result.ok) {
      result.value.snapshot.coverage = sources.map(source => ({ source, state: "complete" }));
      result.value.base = { ...result.value.base, sha: head };
      result.value.plans = readPlans(git, { fetch: true, now: new Date(at) });
    }
    return result;
  } };
  expect(await manageClaim(cwd, take, claims)).toEqual({ ok: true, value: "taken" });
  const expected = await preview(cwd, claims);
  const generation = crypto.randomUUID();
  const root = realpathSync(join(import.meta.dir, "../../../.."));
  const revision = "sha256:" + "a".repeat(64);
  const candidate = { version: "test", revision };
  const installations = sources.map(source => ({ source, candidate: { root: source === claudeSource ? "/fixture" : root, ...candidate } }));
  repo.write(".git/spec-board/writer-floor.json", JSON.stringify({ schemaVersion: 1, generation, installations, originKey: expected.originKey }));
  return { cwd, git, head, generation, expected, installations, candidate, claims, board: seed.tip };
}

function writerFixture(setup: Awaited<ReturnType<typeof prepare>>, runner: Runner) {
  const { cwd, git, expected, head, board, generation, claims, candidate, installations } = setup;
  const pickup = { ...target, head, branch: "main", defaultBranch: "main", docs: "main" } as const;
  const op = { shared: true, action: "execute", generation, target: pickup } as const;
  const location = entryFile(git, own, pickup);
  if (!location.ok) throw Error(location.reason);
  const intent = { file: location.value, text: JSON.stringify(op) };
  const { local } = successEvidence(cwd, op, {
    expected, intent, registration: { kind: "registered", sha: board }, pointer: spec, entry: phase, note: previous.note,
  }, { own, holder, runner });
  for (const file of [intent, local]) writeFileSync(file.file, file.text);
  const deps = {
    own, holder, runner, installations, env: { CODEX_THREAD_ID: own.id }, read: claims.read,
    now: () => new Date("2026-12-12T12:00:00Z"),
    inspectCandidate: root => ({ ok: true, value: { root, ...candidate } }),
    async refreshSessions() {
      const result = await claims.read();
      return result.ok ? { ok: true, value: result.value.snapshot } : result;
    },
  } satisfies ManagedBoardDeps;
  return (approved?: string): PhaseNoteWriter => {
    const entry = originalProof(cwd, op, { own, holder, runner });
    if (!entry) throw Error("Missing original entry");
    return {
      cwd, generation, head, entry, deps, target: pickup, recordHead: board, binding: ["fixture turn"],
      current: async () => entry.current(), unchanged: entry.current,
      matchesQuestion: text => text === approved, matchesAnswer: text => text === "Yes, save the phase note",
    };
  };
}

export async function checkPrivateSave(repo: TestRepo, isolated: Runner) {
  const common = join(realpathSync(repo.dir), ".git");
  const capture = recorder(common, isolated);
  const { runner, unexpected, sends } = capture;
  const setup = await prepare(repo, runner);
  const writer = writerFixture(setup, runner);
  const { head, board, generation, cwd, expected } = setup;
  const origin = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
  const claim = readFileSync(join(cwd, claimPath), "utf8");
  const refs = origin("show-ref").split("\n").filter(line => !line.endsWith(" " + RECORD_REF));
  sends.length = 0;
  const draft = await runPhaseNote(writer(), note, "question");
  if (!draft.ok || draft.value.kind !== "question") throw Error(JSON.stringify(draft));
  const reply = writer(draft.value.question);
  const wrongSession = { ...reply.deps, env: { CODEX_THREAD_ID: "unrelated" } };
  expect(await runPhaseNote({ ...reply, deps: wrongSession }, note, "reply")).toMatchObject({ status: "blocked" });
  const incompatible = { ...reply.deps, inspectCandidate: (root: string) =>
    ({ ok: true, value: { root, ...setup.candidate, version: "older" } } as const) };
  expect(await runPhaseNote({ ...reply, deps: incompatible }, note, "reply")).toMatchObject({ status: "blocked" });
  expect(await runPhaseNote({ ...reply, matchesAnswer: () => false }, note, "reply")).toMatchObject({ status: "blocked" });
  expect(await runPhaseNote(writer("different"), note, "reply")).toMatchObject({ status: "blocked" });
  expect(sends).toEqual([]);
  const interrupted = { ...reply, current: async () => sends.length === 0 };
  expect(await runPhaseNote(interrupted, note, "reply")).toMatchObject({ status: "reconcile" });
  expect(unexpected).toEqual([]);
  expect(sends).toHaveLength(1);
  const saved = origin("rev-parse", RECORD_REF);
  expect(origin("rev-parse", saved + "^")).toBe(board);
  expect(sends[0]?.refspec).toBe(saved + ":" + RECORD_REF);
  expect(sends[0]?.queue).toHaveLength(1);
  expect(sends[0]?.queue[0]?.attempt?.commit).toBe(saved);
  expect(listOutbox(outboxDir(common))).toEqual([]);
  expect(receipts(common)).toHaveLength(1);
  const [proof] = receipts(common);
  if (!proof) throw Error("Missing retained attempt");
  expect(sends[0]?.proofs).toEqual([proof]);
  expect(proof.text).toBe(JSON.stringify({ head, attempt: sends[0]?.queue[0]?.attempt }));
  expect(parseDoc(origin("show", saved + ":" + question))).toEqual(answer);
  expect(readPhaseDoc(parseDoc(origin("show", saved + ":" + path))).doc?.tasks).toEqual(row.tasks);
  const tick = { ...target, generation, expected, action: "tick", task: "1.2", evidence: "docs/follow-up.md",
    phaseVersion: origin("rev-parse", saved + ":" + path) } as const;
  expect(await managedBoard(cwd, tick, writer().deps)).toMatchObject({ ok: true, value: { kind: "landed" } });
  expect(receipts(common)).toEqual([proof]);
  await verifyRetries(repo, writer, capture, saved);
  expect(readFileSync(join(cwd, claimPath), "utf8")).toBe(claim);
  expect(origin("show-ref").split("\n").filter(line => !line.endsWith(" " + RECORD_REF))).toEqual(refs);
}

type Fixture = ReturnType<typeof writerFixture>;

async function verifyRetries(repo: TestRepo, writer: Fixture, capture: ReturnType<typeof recorder>, saved: string) {
  const origin = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
  const common = join(realpathSync(repo.dir), ".git");
  const [proof] = receipts(common);
  if (!proof) throw Error("Missing retained proof");
  const refs = origin("show-ref");
  const tip = origin("rev-parse", RECORD_REF);
  const stored = readPhaseDoc(parseDoc(origin("show", tip + ":" + path))).doc;
  if (!stored?.handoff) throw Error("Missing saved handoff");
  expect(origin("rev-parse", tip + "^")).toBe(saved);
  expect(stored.handoff).toMatchObject({ note, actor, by: own.id });
  expect(stored.tasks[0]).toEqual(approved);
  expect(stored.tasks[1]).toMatchObject({ done: true, doneBySession: actor, evidence: "docs/follow-up.md" });
  expect(parseDoc(origin("show", tip + ":" + question))).toEqual(answer);
  const recovered = { ok: true, value: { kind: "recovered", savedCommit: saved, boardTip: tip, handoff: stored.handoff } } as const;
  expect(await runPhaseNote(writer(), note, "question")).toEqual(recovered);
  expect(await runPhaseNote(writer(), note, "reply")).toEqual(recovered);
  expect(await runPhaseNote(writer(), null, "reply")).toMatchObject({ status: "blocked" });
  expect(receipts(common)).toEqual([proof]);
  unlinkSync(join(common, proof.name));
  expect(await runPhaseNote(writer(), note, "reply")).toMatchObject({ status: "blocked" });
  expect(origin("show-ref")).toBe(refs);
  expect(listOutbox(outboxDir(common))).toEqual([]);
  expect(capture.sends).toHaveLength(2);
  expect(capture.unexpected).toEqual([]);
}
