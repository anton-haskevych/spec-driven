import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
import { hostname } from "node:os";
import { basename, join } from "node:path";
import { cardDocPath, sourceDocPath } from "../../cards/paths";
import { writeManagedCards } from "../../commands/managed-cards";
import { writeManagedQuestion, type ConfirmedAnswer, type QuestionDeps } from "../../commands/managed-questions";
import { gitAt } from "../../core/git";
import { systemGitSeams } from "../../core/git-seams";
import { parkEntries } from "../../core/park";
import type { Runner } from "../../core/run";
import { questionDocPath, validateRecordDoc } from "../../plan/kinds";
import { planChangePlan } from "../../plan/ops/change";
import { taskEdit } from "../../plan/ops/task";
import { readWritablePlan } from "../../plan/state-source";
import { withRecordQuestions } from "../../plan/phase-notes";
import { RECORD_LAYOUT, RECORD_REF } from "../../record/layout";
import { readRecordSnapshot } from "../../record/view";
import { writeRecord } from "../../record/write";
import { listedQuestions } from "../../runtime/codex/question-list";
import { parseQuestionRequest } from "../../runtime/codex/question-request";
import { registeredQuestion } from "../../runtime/codex/registered-question";
import { sessionDocPath } from "../../sessions/session-doc";
import { isolatedRunner } from "../git-repo";
import { cardDoc, joinedDocs, phaseDoc, sessionDoc, sourceDoc } from "../record-factories";
import { codexSource } from "../runtime-claim-factories";
import { createTree, joinedFiles, withSettings, type Tree } from "../tree";

const owner = { source: codexSource, id: "owner" };
const peer = { ...owner, id: "peer" };
const holder = { user: "spec-tests", host: hostname() };
const generation = crypto.randomUUID();
const card = cardDoc();
const cardPath = cardDocPath(card.id);
const origin = sourceDocPath(card.id, "a");
const mention = sourceDocPath(card.id, "b");
const question = "Which copy?";
const spec = "alpha";

export function questionFixture(tree: Tree) {
  const cwd = realpathSync(tree.root);
  const unexpected: string[][] = [];
  const runner: Runner = { run(argv, options) {
    if (argv[0] !== "git" || argv.includes("push") || options?.cwd !== cwd) {
      unexpected.push([...argv]);
      throw Error("Expected only local Git in the question fixture");
    }
    return isolatedRunner.run(argv, { ...options, env: { ...options.env, GIT_ALLOW_PROTOCOL: "file" } });
  } };
  const git = gitAt(cwd, runner);
  const run = (...args: string[]) => {
    const result = git.out(args);
    assert(result.ok, JSON.stringify(result));
    return result.value;
  };
  withSettings(tree);
  joinedFiles(tree, [phaseDoc()]);
  run("init", "-q", "-b", "main");
  run("add", "--", "docs/specs/alpha", "docs/specs/_playbook/settings.md");
  run("commit", "-q", "-m", "Fixture plan");
  const main = run("rev-parse", "HEAD");
  run("remote", "add", "origin", cwd);
  run("update-ref", "refs/remotes/origin/main", main);
  run("symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/main");
  const ports = systemGitSeams.recordPorts(git);
  assert(ports);
  ports.port.push = (commit, lease) => {
    const old = lease.kind === "at" ? lease.sha : "";
    return git.run(["update-ref", RECORD_REF, commit, old]).code === 0 ? { kind: "pushed" } : { kind: "refused" };
  };
  const tip = () => run("rev-parse", RECORD_REF);
  const view = () => {
    const snapshot = readRecordSnapshot(ports.port, tip());
    assert(snapshot.ok);
    return snapshot.value;
  };
  return { runner, cwd, git, main, ports, run, tip, view, unexpected };
}

type Local = ReturnType<typeof questionFixture>;

function caller(local: Local, own: typeof owner) {
  const { git, cwd, runner, ports } = local;
  const deps: QuestionDeps = {
    runner, env: { CODEX_THREAD_ID: own.id }, now: () => new Date("2026-12-12T12:00:00Z"),
    boardSession: { own, sources: [codexSource], verifyLease: () => ({ ok: true, value: true }) },
    seams: { recordPorts: () => ports },
  };
  const writer = { git, cwd, holder, common: join(cwd, ".git"), generation, own, branch: "refs/heads/main" };
  function select(...args: string[]) {
    const input = parseQuestionRequest(args);
    assert(input);
    return registeredQuestion(writer, input);
  }
  async function park() {
    const context = select("park", spec, "1", question);
    assert(context && !context.open.length);
    const result = await writeManagedQuestion(cwd, { ...context.target, action: "park", question }, deps);
    assert(result.ok && result.value.kind === "landed", JSON.stringify(result));
  }
  const confirmations: ConfirmedAnswer[] = [];
  async function resolve(target: ConfirmedAnswer["target"], actor = own) {
    return writeManagedQuestion(cwd, target, { ...deps, async readConfirmedAnswer() {
      const value: ConfirmedAnswer = {
        target, actor: { ref: actor, host: holder.host }, by: holder.user, kind: "reply", text: "Use the short one",
      };
      confirmations.push(value);
      return { ok: true, value };
    } });
  }
  return { select, park, resolve, confirmations, deps };
}

async function seed(local: Local) {
  const sessions = [owner, peer].map(ref => [sessionDocPath(ref), sessionDoc({
    ref, host: holder.host, who: holder.user, tree: basename(local.cwd), branch: "main", spec, planVersion: 1,
  })]);
  const docs = {
    ...joinedDocs(spec, [phaseDoc()], { layout: RECORD_LAYOUT, joinedFrom: local.main }),
    ...Object.fromEntries(sessions), [cardPath]: card, [origin]: sourceDoc(),
  };
  const result = await writeRecord(local.ports.port, () => ({
    ops: Object.entries(docs).map(([path, doc]) => ({ op: "create", path, doc })),
  }), { validate: validateRecordDoc });
  assert.equal(result.kind, "landed", JSON.stringify(result));
}

async function cardChanges(local: Local) {
  const { deps } = caller(local, owner);
  const cardVersion = local.view().version(cardPath)!;
  const edit = {
    action: "card-update", generation, expectedTip: local.tip(), id: card.id, cardVersion, fields: { status: "doing" },
  } as const;
  const changed = await writeManagedCards(local.cwd, edit, deps);
  assert(changed.ok && changed.value.kind === "landed", JSON.stringify(changed));
  const source = sourceDoc({ role: "mention", quote: question, ref: "thread 7" });
  const add = { action: "card-source", generation, source, cardVersion, expectedTip: local.tip() } as const;
  assert(!(await writeManagedCards(local.cwd, edit, deps)).ok);
  assert(!(await writeManagedCards(local.cwd, add, deps)).ok);
  assert.equal(local.tip(), add.expectedTip);
  const fresh = { ...add, cardVersion: local.view().version(cardPath)! };
  const saved = await writeManagedCards(local.cwd, fresh, deps);
  assert(saved.ok && saved.value.kind === "landed", JSON.stringify(saved));
  assert.deepEqual(local.view().doc(origin), sourceDoc());
  assert.deepEqual(local.view().doc(mention), { ...source, actor: { ref: owner, host: holder.host } });
}

function listed(local: Local, id: string) {
  const rows = listedQuestions(local.view(), { spec, all: false, json: true });
  assert.deepEqual(rows?.questions.map(row => row.id), [id]);
  return rows!.questions[0]!.version;
}

async function lifecycle(local: Local) {
  const asker = caller(local, owner);
  const responder = caller(local, peer);
  await asker.park();
  const answer = responder.select("answer", spec, "q1", "--if-version", listed(local, "q1"))?.answer;
  assert(answer);
  const first = { ...answer, action: "answer" } as const;
  assert((await responder.resolve(first)).ok);
  const history = local.view().doc(questionDocPath(spec, "q1"));
  assert.partialDeepStrictEqual(history, { askedBySession: { ref: owner }, answer: { actor: { ref: peer } } });
  await asker.park();
  const version = listed(local, "q2");
  const before = local.tip();
  assert.equal(responder.select("unpark", spec, "q1"), undefined);
  assert.equal(responder.select("unpark", spec, "q2", "--if-version", first.questionVersion), undefined);
  assert(!(await responder.resolve(first)).ok);
  const pending = responder.select("unpark", spec, "q2", "--if-version", version);
  assert(pending?.answer);
  const second = { ...pending.answer, action: "unpark" } as const;
  assert(!(await responder.resolve(second, owner)).ok);
  assert.equal(local.tip(), before);
  const file = questionDocPath(spec, "q2");
  const change = await writeRecord(local.ports.port, () => ({
    ops: [{ op: "update", path: file, patch: { recommend: "Wait", extension: 7 } }],
  }), { validate: validateRecordDoc });
  assert(change.kind === "landed");
  assert.equal(responder.select("unpark", spec, "q2", "--if-version", version), undefined);
  assert(!(await responder.resolve(second)).ok);
  assert.equal(local.tip(), change.tip);
  const current = responder.select("unpark", spec, "q2", "--if-version", listed(local, "q2"));
  assert(current?.answer);
  assert.equal(current.answer.phaseVersion, first.phaseVersion);
  assert.equal(current.answer.specVersion, first.specVersion);
  const prior = local.view().doc(file);
  const result = await responder.resolve({ ...current.answer, action: "unpark" });
  assert(result.ok && result.value.kind === "landed", JSON.stringify(result));
  const { answer: saved, ...unchanged } = JSON.parse(local.run("show", RECORD_REF + ":" + file));
  assert.deepEqual(unchanged, prior);
  assert.deepEqual(saved.actor, { ref: peer, host: holder.host });
  assert.deepEqual(local.view().doc(questionDocPath(spec, "q1")), history);
  assert.equal(responder.confirmations.length, 5);
}

async function revisePlan(local: Local) {
  const prior = local.view();
  const edit = taskEdit({ spec, phase: "1", task: "1.1", action: "edit", text: "Review the copy" });
  const change = await writeRecord(local.ports.port, planChangePlan(spec, "task", edit), { validate: validateRecordDoc });
  assert(change.kind === "landed", JSON.stringify(change));
  const view = local.view();
  const plan = readWritablePlan(view, spec);
  assert(plan && plan.spec.planVersion === 2);
  assert.equal(plan.phases[0]?.tasks[0]?.text, "Review the copy");
  for (const id of ["q1", "q2"]) {
    const path = questionDocPath(spec, id);
    assert.equal(view.version(path), prior.version(path));
  }
  assert.equal(caller(local, peer).select("park", spec, "1", question), undefined);
  return plan;
}

export async function verifyQuestionLifecycle(local: Local) {
  await seed(local);
  await cardChanges(local);
  const start = local.view();
  await lifecycle(local);
  const final = caller(local, peer).select("unpark", spec, "1");
  assert(final && !final.open.length);
  const plan = await revisePlan(local);
  const entries = parkEntries(withRecordQuestions([], plan)[0]!.text);
  assert.deepEqual(entries.map(entry => entry.answer?.text), ["Use the short one", "Use the short one"]);
  const end = local.view();
  for (const path of [origin, mention, cardPath]) assert.equal(end.version(path), start.version(path));
  assert.deepEqual(local.unexpected, []);
  assert.equal(local.run("rev-parse", "HEAD"), local.main);
  assert.equal(local.run("status", "--porcelain"), "");
  return { main: local.main, tip: local.tip(), answered: entries.length, unexpected: local.unexpected };
}

if (import.meta.main) {
  assert(process.env.GIT_ALLOW_PROTOCOL === "file" && process.env.GIT_CONFIG_GLOBAL === "/dev/null" && process.env.GIT_CONFIG_NOSYSTEM === "1");
  const tree = createTree("question-lifecycle-");
  try { console.log(JSON.stringify(await verifyQuestionLifecycle(questionFixture(tree)))); }
  finally { tree.cleanup(); }
}
