import { expect } from "bun:test";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { SETTINGS_FILE } from "../playbook/settings";
import { RECORD_REF } from "../record/layout";
import type { TestRepo, WorkingCopy } from "./git-repo";
import { completePlan } from "./planning-complete";
import { dir, own, research, slug, stub } from "./planning-fixture";
import { planningSession } from "./planning-live-cases";

type Session = ReturnType<typeof planningSession>;
const publish = (stage: string) => ({ action: "publish-plan", stage });

async function approveDraft(f: Session) {
  f.next("prep " + slug);
  f.answer(await f.pending({ action: "prep" }), "research");
  await f.pending({ action: "research" });
  const plan = completePlan("propose");
  f.answer(await f.pending(plan), "create");
  await f.pending({ ...plan, action: "create" });
  const ready = await f.invoke(publish("question"));
  expect(ready.code, ready.error).toBe(0);
  expect(ready.out).toContain("publication only");
  expect(ready.out).not.toMatch(/Approve|reply exactly/);
  const receipts = join(f.pkg.cwd, ".git");
  const records = readdirSync(receipts).filter(name => name.startsWith("spec-driven-proposal-"))
    .map(name => JSON.parse(readFileSync(join(receipts, name), "utf8")));
  const offer = records.find(record => record.step === "invite-review");
  expect(offer.question).toBe(ready.out);
  expect((await f.invoke(publish("question"))).out).toBe(ready.out);
  const reply = "Publish only.";
  const message = f.next(reply, ready.out);
  return { message, reply, child: offer.publish };
}

async function refusals(f: Session, repo: TestRepo) {
  const send = publish("deliver");
  const before = f.refs();
  expect((await f.invoke({ ...send, approved: true })).code).toBe(1);
  expect((await f.invoke(send, { env: { GIT_AUTHOR_EMAIL: "other@example.com" } })).code).toBe(1);
  f.setActor("different");
  expect((await f.invoke(send)).code).toBe(1);
  f.setActor(own);
  const selected = f.turns[0]!.items[0]!;
  const content = selected.content;
  selected.content = [{ type: "text", text: "prep " + slug }];
  expect((await f.invoke(send)).code).toBe(1);
  selected.content = content;
  const prompt = f.turns.at(-2)!.items.at(-1)!;
  const original = prompt.text;
  prompt.text = "Send a different plan";
  expect((await f.invoke(send)).code).toBe(1);
  prompt.text = original;
  repo.git("--git-dir", repo.origin, "update-ref", RECORD_REF, "main");
  expect((await f.invoke(send)).code).toBe(1);
  repo.git("--git-dir", repo.origin, "update-ref", "-d", RECORD_REF);
  expect(f.refs()).toBe(before);
}

function tracePush(home: string, lost: boolean) {
  const bin = Bun.which("git");
  if (!bin) throw Error("missing fixture Git");
  const log = join(home, "sends");
  writeFileSync(join(home, "git"), `#!/bin/sh
if [ "$1" = push ]; then
  printf 'send\\n' >> ${Bun.$.escape(log)}
  ${Bun.$.escape(bin)} "$@" || exit 98
  exit ${lost ? 1 : 0}
fi
exec ${Bun.$.escape(bin)} "$@"
`, { mode: 0o755 });
  return () => readFileSync(log, "utf8");
}

async function publication(repo: TestRepo, pilot: WorkingCopy, lost: boolean) {
  repo.write(SETTINGS_FILE, "---\ndocs: main\n---\n");
  stub(repo);
  research(repo);
  repo.commitAll("Approved prep");
  repo.git("push", "-q", "origin", "main");
  pilot.git("pull", "--ff-only", "origin", "main");
  const base = repo.git("rev-parse", "HEAD");
  const remote = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
  const f = planningSession(repo, pilot);
  try {
    const sends = tracePush(f.pkg.home, lost);
    const { message, reply, child } = await approveDraft(f);
    const head = f.head();
    if (lost) await refusals(f, repo);
    const result = await f.invoke(publish("deliver"));
    expect(result.code, result.error).toBe(lost ? 1 : 0);
    const sha = remote("rev-parse", "main");
    expect(sha).not.toBe(base);
    expect(sha).toBe(child);
    expect(f.turns).toHaveLength(4);
    expect((await f.invoke({ action: "review", stage: "handoff" })).code).toBe(1);
    expect(remote("rev-parse", "main:" + dir)).toBe(pilot.git("rev-parse", head + ":" + dir));
    expect(remote("rev-parse", "main^", "main^2^")).toBe(base + "\n" + base);
    expect(remote("log", "-2", "--format=%an <%ae>", sha, "^" + base).split("\n")).toEqual(Array(2).fill("fixture <fixture@example.com>"));
    expect(remote("for-each-ref", "--format=%(refname)")).toBe("refs/heads/main");
    const receipt = join(f.pkg.cwd, ".git/spec-board/planning-publication-" + slug + ".json");
    const status = () => JSON.parse(readFileSync(receipt, "utf8")).state;
    expect(status()).toBe(lost ? "pending" : "published");
    f.next("Check whether my plan arrived");
    const response = message.content[0]!;
    if (!("text" in response)) throw Error("missing reply");
    response.text = "No";
    expect((await f.invoke(publish("reconcile"))).code).toBe(1);
    response.text = reply;
    const checked = await f.invoke(publish("reconcile"));
    expect(checked.code, checked.error).toBe(0);
    expect(checked.out).toContain(sha);
    expect(status()).toBe("published");
    expect((await f.invoke(publish("question"))).code).toBe(1);
    expect(sends()).toBe("send\n");
    expect(f.head()).toBe(head);
    expect(repo.git("rev-parse", "HEAD")).toBe(base);
    expect([...f.sessions.methods].some(method => method.endsWith("/start"))).toBeFalse();
  } finally { f.sessions.stop(); f.pkg.catalog.stop(); }
}

export const filePublicationCases = [false, true].map(lost => [
  "private author publishes once with " + (lost ? "lost" : "confirmed") + " reply",
  (repo: TestRepo, pilot: WorkingCopy) => publication(repo, pilot, lost), 240000,
] as const);
