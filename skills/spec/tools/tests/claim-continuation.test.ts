import { expect, test } from "bun:test";
import { claimsOf } from "../claims/claim-store";
import { contextPack } from "../commands/context";
import { takeCommand, type Taking } from "../commands/take-claim";
import { gitAt } from "../core/git";
import { phaseDocPath } from "../plan/kinds";
import { blobVersion, serializeDoc } from "../record/document";
import { legacyClaudeRef } from "../sessions/own";
import { savedMessage } from "../sessions/saved-copy";
import { sessionDocPath } from "../sessions/session-doc";
import { specFixture } from "./board-factories";
import { putClaim } from "./claims-in-hub";
import { joinedCheckout } from "./command-deps";
import { contextDeps } from "./context-fixture";
import { claim, phaseState } from "./factories";
import { seedRecord } from "./fake-record";
import { fakeRemote } from "./fake-remote";
import { hubFolder, valueOf } from "./hub-fixture";
import { phaseDoc, sessionDoc, task } from "./record-factories";
import { publishedBranch, stubRunner } from "./stub-runner";
import { createTree } from "./tree";

const now = new Date("2026-12-23T18:00:00Z");
const old = "2026-12-23T15:00:00Z", recent = "2026-12-23T17:00:01Z", boundary = "2026-12-23T17:00:00Z";
const spec = "alpha", phase = "1", branch = "feat/alpha", tip = "a".repeat(40), project = "repo";
const holder = { user: "Taras", host: "tmac" }, actor = { ref: legacyClaudeRef("worker"), host: holder.host };
const me = { user: "Anton", host: "amac" }, session = "other";

interface Signs {
  taken?: string; commit?: string; tick?: string; note?: string; copy?: string; stamp?: string;
  otherNote?: string; fileNote?: string; copySession?: string; history?: ReturnType<typeof delivery>;
}

function delivery(when: string, clear = false) {
  const doc = phaseDoc({ handoff: clear ? undefined : { actor, by: actor.ref.id, at: when, note: "before" } });
  const stamp = sessionDoc({ ...actor, spec, who: holder.user, lastWriteAt: when });
  const files = [[phaseDocPath(spec, phase), serializeDoc(doc)], [sessionDocPath(actor.ref), serializeDoc(stamp)]] as const;
  const raw = files.map(([path, text]) => ":100644 100644 " + "0".repeat(40) + " " + blobVersion(text) + " M\0" + path + "\0").join("");
  const blobs = files.map(([, text]) => blobVersion(text) + " blob " + Buffer.byteLength(text) + "\n" + text + "\n").join("");
  return { log: "\x1ePat\0" + recent + "\0record: note alpha 1\0\n" + raw, blobs };
}

function scenario(signs: Signs) {
  const tree = createTree(), home = hubFolder(), hub = home.open(), dir = tree.root;
  const held = { holder, claim: claim({ sessionId: actor.ref.id, claimedAt: signs.taken ?? old, branch }), sha: "b".repeat(40) };
  putClaim(hub, project, held.claim, { ...holder, sha: held.sha });
  const remote = fakeRemote([held], [branch]);
  const writer = signs.otherNote ? { ref: legacyClaudeRef(session), host: me.host } : actor;
  const note = signs.otherNote ?? signs.note;
  const tasks = [task(), task({ id: "1.2", done: true, doneAt: signs.tick ?? old, doneBy: actor.ref.id, doneBySession: actor })];
  const doc = phaseDoc({ tasks, handoff: note ? { actor: writer, by: writer.ref.id, at: note, note: "left" } : undefined });
  const checkout = joinedCheckout(tree, [doc]);
  if (signs.stamp) seedRecord(checkout.record, { [sessionDocPath(actor.ref)]: sessionDoc({ ...actor, spec, who: holder.user, lastWriteAt: signs.stamp }) });
  if (signs.fileNote) tree.spec(spec, { "progress.md": "- [ ] Phase 1 — Work → `phases/phase-1.md`\n", "phases/phase-1.md": "- [ ] work\n" });
  const seams = signs.fileNote ? { recordPorts: () => undefined } : checkout.seams;
  const copy = savedMessage({ spec, phase }, { person: holder.user, host: holder.host, session: signs.copySession ?? actor.ref.id, at: signs.copy ?? old, cwd: "/there", files: 2, commits: 0, leftOut: [] });
  const stub = stubRunner([...publishedBranch(branch, tip),
    [["git", "remote", "get-url"], { stdout: "/origin" }],
    [["git", "cat-file", "--batch"], { stdout: signs.history?.blobs ?? "" }],
    [["git", "fetch"], {}], [["git", "log", "-1", "--format=%B"], { stdout: copy }],
    [["git", "ls-remote", "origin"], { stdout: signs.copy ? "saved\trefs/spec-saved/alpha/1/key" : "" }],
  ]);
  const runner = { run(argv: readonly string[], options?: { cwd?: string }) {
    if (argv[1] !== "log" || argv.includes("--format=%B")) return stub.run(argv);
    const file = argv.at(-1) === "in-flight/phase-1.md" && options?.cwd === dir + "/docs/specs/alpha";
    const at = file ? signs.fileNote : signs.commit;
    const newer = signs.fileNote && !file ? "Pat\0" + recent + "\n" : "";
    const stdout = argv.includes(tip) ? newer + (at ? "Taras\0" + at : "") : signs.history?.log ?? "";
    return { code: 0, stdout, stderr: "" };
  } };
  const deps = { seams, runner, env: { CLAUDE_CODE_SESSION_ID: session }, now, claudeHome: dir, host: me.host, asyncRunner: { run: async (argv: readonly string[]) => runner.run(argv) } };
  const baseStates = new Map([[spec, specFixture(spec, { phases: [phaseState({ id: phase })] }).state]]);
  const claims = () => valueOf(claimsOf(hub, project));
  return {
    [Symbol.dispose]() { tree.cleanup(); home[Symbol.dispose](); },
    pack: () => contextPack(dir, { mode: "execute", name: spec, hint: phase }, contextDeps({ ...deps, now: () => now, origin: {
      claims: async () => ({ ok: true, value: [{ ...held, status: "remote" }] }),
      branch: async () => ({ ok: true, value: tip }),
      copies: async () => ({ ok: true, value: signs.copy ? [{ phase, sha: "saved" }] : [] }),
    } })),
    take: (word: Taking["word"]) => takeCommand(dir, {
      git: gitAt(dir, runner), hub, project, remote, claims: claims(), previous: [], activity: new Map(), currentPath: dir, holder: me, now,
      context: { baseStates, sessions: { ok: true, value: [] }, unlistedMayRun: false, worktrees: new Set() },
    }, { spec, phase, session, word }, deps),
    owners: () => [claims()[0]?.session, remote.refs.get("alpha/1")?.claim.sessionId],
  };
}

async function check(signs: Signs, active: boolean) {
  using scene = scenario(signs);
  expect(await scene.pack()).toContain(active ? "may still be working" : 'Say "continue"');
  const reply = await scene.take("continue");
  if (active) {
    expect(reply).toContain("showed life on phase 1");
    expect(scene.owners()).toEqual(["worker", "worker"]);
    expect(await scene.take("take it over")).toContain("claim: took over");
  } else expect(reply).toContain("claim: took over");
  expect(scene.owners()).toEqual([session, session]);
}

test.each(["taken", "commit", "tick", "note", "copy"])("%s alone prompts a question only inside the hour", async (key) => {
  await check({ [key]: recent }, true);
  await check({ [key]: boundary }, false);
});

test("a later writer cannot hide a holder tick or turn unrelated activity into phase work", async () => {
  await check({ tick: recent, otherNote: now.toISOString() }, true);
  await check({ tick: old, otherNote: recent, stamp: recent, copy: recent, copySession: "someone" }, false);
});

test("a later delivery preserves the original time of an overwritten note or clear", async () => {
  await check({ history: delivery(recent), otherNote: now.toISOString() }, true);
  await check({ history: delivery(recent, true) }, true);
  await check({ history: delivery(old) }, false);
});

test("a file handoff still counts behind another author's commit on the claimed branch", () => check({ fileNote: recent }, true));
