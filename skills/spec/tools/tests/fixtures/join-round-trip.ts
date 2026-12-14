import assert from "node:assert/strict";
import { renameSync } from "node:fs";
import { join } from "node:path";
import { conversation } from "./join-conversation";
import { folder, progress, publishSnapshot, spec, type Project } from "./join-project";
import { validateRecordDoc } from "../../plan/kinds";
import { writeRecord } from "../../record/write";
import { cardDocPath, sourceDocPath } from "../../cards/paths";
import { systemGitSeams } from "../../core/git-seams";
import { pointer } from "../join-fixtures";
import { planWriteProblem } from "../../plan/read-plans";
import { RECORD_REF } from "../../record/layout";
import { sessionDocPath } from "../../sessions/session-doc";

async function proofRequired(p: Project, removed: string, request: string[]) {
  const file = ".git/spec-driven-unjoin-" + removed + ".json";
  const text = p.read(file);
  const tip = p.tip();
  const before = p.read(progress);
  const reject = async () => assert.equal((await conversation(p, request).preview()).ok, false);
  const renamed = file + ".held";
  renameSync(join(p.cwd, file), join(p.cwd, renamed));
  try { await reject(); }
  finally { renameSync(join(p.cwd, renamed), join(p.cwd, file)); }
  p.repo.write(file, text + " ");
  try { await reject(); }
  finally { p.repo.write(file, text); }
  const other = { ...p.deps.own, id: crypto.randomUUID() };
  const foreign = { ...p, deps: { ...p.deps, own: other, env: { CODEX_THREAD_ID: other.id } } };
  assert.equal((await conversation(foreign, request).preview()).ok, false);
  assert.equal(p.tip(), tip);
  assert.equal(p.read(progress), before);
}

function intercept(p: Project, lose: number) {
  const { port } = p;
  const pushes: string[] = [];
  let afterPush = () => {};
  const intercepted = { ...port, push(...args: Parameters<typeof port.push>) {
    const result = port.push(...args);
    assert.equal(result.kind, "pushed");
    pushes.push(args[0]);
    afterPush();
    return pushes.length === lose ? { kind: "failed" as const, reason: "lost reply" } : result;
  } };
  const ports = systemGitSeams.recordPorts(p.git);
  assert(ports);
  const seams = { recordPorts: () => ({ ...ports, port: intercepted }) };
  const onPush = (effect: () => void) => { afterPush = effect; };
  return { pushes, seams, onPush };
}

async function lostReply(p: Project, lose: number) {
  const { cwd, deps, read, remote, plans, tip } = p;
  const { scope, initial } = await publishSnapshot(p);
  p.repo.write("other.txt", "staged work");
  p.repo.git("add", "--", "other.txt");
  p.repo.write("other.txt", "more local work");
  const { pushes, seams, onPush } = intercept(p, lose);
  const request = ["record", "export", spec, "--unjoin"];
  const writer = { ...deps, seams };
  const entry = conversation(p, request, writer);
  assert.match(await entry.ask(), /Remove these records/);
  const answer = "Yes, unjoin " + spec;
  const result = await entry.reply(answer);
  if (lose === 1) assert(!result.ok && result.reason.includes("not confirmed"), JSON.stringify(result));
  else assert(result.ok && result.value.kind === "unjoined" && result.value.cleanup === "pending", JSON.stringify(result));
  assert.equal(pushes.length, lose, JSON.stringify(result));
  assert.equal(tip(), pushes.at(-1));
  assert.equal(remote("ls-tree", RECORD_REF, "--", "specs/" + spec), "");
  const stamp = sessionDocPath(deps.own);
  assert.equal(!!remote("ls-tree", RECORD_REF, "--", stamp), lose === 1);
  assert.match(read(progress), /On the board/);
  assert.match(planWriteProblem(cwd, plans(), spec) ?? "", /unavailable/);
  assert.equal((await entry.reply(answer)).ok, false);
  assert.equal(tip(), pushes.at(-1));
  const rejected = conversation(p, request, writer);
  await rejected.ask();
  assert.equal((await rejected.reply(answer)).ok, false);
  const fresh = conversation(p, request, writer);
  const question = await fresh.ask();
  assert.match(question, /Finish the interrupted unjoin/);
  assert(!question.includes("Remove these records"));
  assert(question.includes(tip()) && question.includes(scope.tip));
  assert(question.includes(lose === 1 ? "End only the temporary session" : "No board write is needed"));
  assert.equal(pushes.length, lose);
  const recover = () => fresh.reply("Yes, finish unjoin " + spec);
  const renew = async () => {
    const next = conversation(p, request, writer);
    await next.ask();
    return () => next.reply("Yes, finish unjoin " + spec);
  };
  return { pushes, scope, recover, renew, initial, stamp, onPush };
}

export async function roundTrip(p: Project, lose: number) {
  const { read, remote, repo, tip } = p;
  const { pushes, scope, recover, renew, initial, stamp } = await lostReply(p, lose);
  await proofRequired(p, pushes[0]!, ["record", "export", spec, "--unjoin"]);
  const phase = folder + pointer("2");
  const original = read(phase);
  const banner = read(progress);
  repo.write(phase, original + "my local edits");
  assert.equal((await recover()).ok, false);
  assert.equal(read(phase), original + "my local edits");
  repo.git("add", "--", phase);
  repo.write(phase, original);
  assert.equal((await recover()).ok, false);
  assert.match(repo.git("show", ":" + phase), /my local edits/);
  repo.git("add", "--", phase);
  assert.equal(read(progress), banner);
  assert.equal(pushes.length, lose);
  const finish = await renew();
  const result = await finish();
  assert(result.ok && result.value.kind === "unjoined" && result.value.cleanup === "complete", JSON.stringify(result));
  assert.equal(tip(), result.value.sha);
  assert.equal(pushes.length, 2);
  const [removed, ended] = pushes;
  assert.equal(remote("show", "-s", "--format=%P", tip()), removed);
  assert.equal(remote("diff", "--name-only", removed!, ended!), stamp);
  assert.equal(remote("show", "-s", "--format=%P", removed!), scope.tip);
  for (const path of [cardDocPath("c96"), sourceDocPath("c96", "a")]) {
    const blob = (sha: string) => remote("rev-parse", sha + ":" + path);
    assert.equal(blob(ended!), blob(initial));
  }
  assert.equal(remote("diff", "--name-only", scope.tip, ended!), scope.remove.join("\n"));
  assert.equal(remote("ls-tree", ended!, "--", "sessions", "specs/alpha"), "");
  assert.equal(repo.git("status", "--porcelain"), "M " + progress + "\nAM other.txt");
  assert.equal(read("other.txt"), "more local work");
  assert.equal(repo.git("show", ":other.txt"), "staged work");
  assert.equal(planWriteProblem(p.cwd, p.plans(), spec), undefined, "recovery should return authority to the files");
  assert.match(read(progress), /\[x\] Phase 1/);
  assert.match(read(folder + pointer("1")), /\[x\] Prove it — `abcdef1`/);
  assert.match(read(phase), /\[ \] Review the proof/);
  assert.equal((await finish()).ok, false);
  assert.equal(pushes.length, 2);
  assert.deepEqual(p.unexpected, []);
  return { lose, initial, removed, ended, pushesDuringRecovery: 2 - lose };
}

export async function lateEdit(p: Project) {
  const { pushes, recover, onPush } = await lostReply(p, 1);
  const file = folder + pointer("1");
  const original = p.read(file);
  const banner = p.read(progress);
  onPush(() => p.repo.write(file, original + "late change"));
  assert.equal((await recover()).ok, false);
  assert.equal(pushes.length, 2);
  assert.equal(p.read(file), original + "late change");
  assert.equal(p.read(progress), banner);
  assert.equal((await recover()).ok, false);
  assert.equal(pushes.length, 2);
  assert.deepEqual(p.unexpected, []);
}

export async function newerBoard(p: Project) {
  const { pushes, recover } = await lostReply(p, 1);
  const banner = p.read(progress);
  const path = cardDocPath("c96");
  const change = await writeRecord(p.port, view => ({ ops: [
    { op: "update", path, ifVersion: view.version(path), patch: { title: "Another writer changed the card" } },
  ] }), { validate: validateRecordDoc });
  assert(change.kind === "landed");
  assert.equal((await recover()).ok, false);
  assert.equal((await conversation(p, ["record", "export", spec, "--unjoin"]).preview()).ok, false);
  assert.equal(p.tip(), change.tip);
  assert.equal(p.read(progress), banner);
  assert.equal(pushes.length, 1);
  assert.deepEqual(p.unexpected, []);
}

export async function uninterrupted(p: Project) {
  const { scope } = await publishSnapshot(p);
  const entry = conversation(p, ["record", "export", spec, "--unjoin"]);
  assert.match(await entry.ask(), /Remove these records/);
  const result = await entry.reply("Yes, unjoin " + spec);
  assert(result.ok && result.value.kind === "unjoined" && result.value.cleanup === "complete", JSON.stringify(result));
  assert.equal(p.tip(), result.value.sha);
  assert.equal(p.remote("diff", "--name-only", scope.tip, p.tip()), scope.remove.join("\n"));
  assert.equal(planWriteProblem(p.cwd, p.plans(), spec), undefined);
  assert.deepEqual(p.unexpected, []);
}
