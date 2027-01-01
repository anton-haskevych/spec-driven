import { expect, test } from "bun:test";
import { gitAt } from "../core/git";
import { savedMessage, savedRef } from "../sessions/saved-copy";
import { readCopies } from "../sync/read-copies";
import { change, bookkeeping } from "../hub/change";
import { eventsAfter } from "../hub/events";
import { phaseFolders, turnEnded, workHere } from "../sessions/phase-folders";
import type { Copy } from "../sessions/saved-copy";
import type { CopyOutcome, Pushed } from "../sync/saved-edits";
import { sendWork, type FolderPorts, type WorkPorts } from "../sync/send-work";
import { putClaim } from "./claims-in-hub";
import { claim } from "./factories";
import { hubFolder, valueOf } from "./hub-fixture";
import type { AfterMerge } from "../pr/after-merge";
import { storeMergedPull } from "./merged-pull";
import { STUB_ORIGIN, stubRunner } from "./stub-runner";

// What happens to a copy when origin answers in an unusual way. The usual ones are played in tests/simulator/.

const ON = { spec: "alpha", phase: "1" }, FOLDER = "/trees/a", SESSION = "a";
const copy = (sha: string): Copy => ({ ref: "refs/spec-saved/alpha/1/a", sha, made: "1", tree: sha, parents: "", leftOut: [] });

function folder({ lost = [], ahead = 0, after = { kind: "starts again" } }: { lost?: string[]; ahead?: number; after?: AfterMerge } = {}) {
  const home = hubFolder(), hub = home.open(), project = valueOf(bookkeeping.rememberClone(hub, { commonDir: "/crm/.git", mainDir: "/crm", origin: STUB_ORIGIN }));
  putClaim(hub, project, claim({ ...ON, sessionId: SESSION, workspace: FOLDER }), { host: "mac", user: "anton" });
  valueOf(workHere(hub, { project, ...ON, session: SESSION, folder: FOLDER, person: "anton", host: "mac" }));
  let now = 1_000;
  return {
    home,
    hub, project,
    row: () => valueOf(phaseFolders(hub, project))[0]!,
    told: () => valueOf(eventsAfter(hub, { hub: hub.id, seq: 0 })).events.filter(({ kind }) => kind === "saved-edits").map(({ text }) => text),
    async turn(edited: string[], save: (last: Copy | undefined) => CopyOutcome, forget: (sha: string) => Pushed = () => ({ kind: "pushed" })) {
      valueOf(change(hub, (db) => ({ ok: true, events: "bookkeeping", value: turnEnded(db, SESSION, "mac", now += 1_000) })));
      const here: FolderPorts = { made: "1", look: () => ({ ok: true, value: { head: "h", branch: "feat/a", edited, ahead } }), whereabouts: () => ({ ok: true, value: { files: ["a.ts"], lost } }), contains: (tip, commit) => tip === "h" && commit === "merge", push: () => ({ kind: "gone", reason: "the remote turned abcdef0 down (a rule)" }), save: ({ last }) => save(last) };
      return sendWork({ hub, project, now: () => now, folder: () => here, forget: ({ sha }) => forget(sha), refresh: async () => undefined, afterMerge: () => after } satisfies WorkPorts, () => true);
    },
  };
}

test("a copy that origin doesn't delete is still known here, and is asked for again", async () => {
  const work = folder();
  using _ = work.home;
  await work.turn(["a.ts"], () => ({ kind: "saved", copy: copy("one") }));
  await work.turn([], () => ({ kind: "nothing" }), () => ({ kind: "declined", reason: "protected" }));
  expect(work.row().copy?.sha).toBe("one");
  await work.turn([], () => ({ kind: "nothing" }));
  expect(work.row().copy).toBeUndefined();
});

test("whatever is at the ref instead of the last copy is judged before it is replaced or deleted", async () => {
  const work = folder({ lost: ["a.ts"] });
  using _ = work.home;
  // The hub forgot what it sent.
  await work.turn(["b.ts"], (last) => last ? { kind: "saved", copy: copy("wrong") } : work.row().aside.length ? { kind: "saved", copy: copy("next") } : { kind: "elsewhere", ref: copy("").ref, sha: "found" });
  expect([work.row().copy?.sha, work.row().aside.map(({ sha }) => sha)]).toEqual(["next", ["found"]]);
  expect(work.told()).toContainEqual(expect.stringContaining("neither in this folder nor in a commit of it: a.ts."));
});

test("commits that origin turns down are called safe only when the copy arrived", async () => {
  const work = folder({ ahead: 1 });
  using _ = work.home;
  await work.turn(["a.ts"], () => ({ kind: "declined", reason: "a rule" }));
  expect(work.told()).toEqual([expect.stringContaining("only on this computer: a rule"), expect.stringMatching(/don't go to feat\/a now.* only on this computer/)]);
  await work.turn(["a.ts"], () => ({ kind: "saved", copy: copy("one") }));
  expect(work.told().slice(2), "the reason is known by now").toEqual([expect.stringContaining("are copied to origin")]);
  const other = folder({ ahead: 1 });
  using _other = other.home;
  await other.turn(["a.ts"], () => ({ kind: "saved", copy: copy("one") }));
  expect(other.told()).toContainEqual(expect.stringMatching(/don't go to feat\/a now.* safe on origin/));
});

test("the commit that was looked at goes to a merged branch once it has the merge", async () => {
  for (const [merge, says] of [["another", /PR #7 of feat\/a is merged, .*Run `spec\.ts trees place alpha 1` here\. Your commits come along/], ["merge", /turned abcdef0 down/]] as const) {
    const work = folder({ ahead: 1 });
    using _ = work.home;
    storeMergedPull(work.hub, work.project, "feat/a", merge);
    await work.turn([], () => ({ kind: "nothing" }));
    expect(work.told()).toEqual([expect.stringMatching(says)]);
  }
});

test("nobody is told to place a phase again where that changes nothing", async () => {
  for (const [after, says] of [[{ kind: "next crew branch" }, "until the crew goes on"], [{ kind: "elsewhere", branch: "feat/b" }, "goes on at feat/b"], [{ kind: "over" }, "is merged"]] satisfies [AfterMerge, string][]) {
    const work = folder({ ahead: 1, after });
    using _ = work.home;
    storeMergedPull(work.hub, work.project, "feat/a", "another");
    await work.turn([], () => ({ kind: "nothing" }));
    expect(work.told()).toEqual([expect.stringContaining(says)]);
    expect(work.told().join()).not.toContain("trees place");
  }
});

test("a retake during refresh leaves the previous copy and the new person's pending work intact", async () => {
  const work = folder(), { hub, project } = work;
  using _ = work.home;
  const messages = new Map<string, string>(), refs = new Map<string, string>();
  const ports: WorkPorts = {
    hub, project, now: () => 1000, forget: () => { throw Error("deleted a copy"); }, refresh: async () => undefined, afterMerge: () => ({ kind: "over" }),
    folder: () => ({
      made: "1", look: () => ({ ok: true, value: { head: "h", branch: "feat/a", edited: ["a.ts"], ahead: 1 } }),
      whereabouts: () => ({ ok: true, value: { files: ["a.ts"], lost: [] } }),
      contains: () => false, push: () => ({ kind: "pushed" }),
      save({ by, last, after }) {
        const sha = String(messages.size + 1), ref = last?.ref ?? savedRef(ON, by, after);
        messages.set(sha, savedMessage(ON, { ...by, files: 1, commits: 0, leftOut: [] }));
        refs.set(ref, sha);
        return { kind: "saved", copy: { ...copy(sha), ref } };
      },
    }),
  };
  const ask = () => valueOf(change(hub, (db) => ({ ok: true, events: "bookkeeping", value: turnEnded(db, SESSION, "mac", 1000) })));
  ask();
  await sendWork(ports, () => true);
  ask();
  await sendWork({ ...ports, async refresh() {
    putClaim(hub, project, claim({ ...ON, sessionId: "next", workspace: FOLDER }), { user: "taras", host: "next-mac" });
    valueOf(workHere(hub, { project, ...ON, session: "next", folder: FOLDER, person: "taras", host: "next-mac" }));
    return undefined;
  } }, () => true);
  expect([...refs.values()]).toEqual(["1"]);
  await sendWork(ports, () => true);
  const runner = stubRunner([[["git", "fetch"], {}], ...[...messages].map(([sha, stdout]) => [["git", "log", "-1", "--format=%B", sha], { stdout }] as const)]);
  const copies = valueOf(readCopies(gitAt(FOLDER, runner), [...refs.values()].map((sha) => ({ phase: ON.phase, sha }))));
  expect(copies.map(({ person, host, session, sha }) => [person, host, session, sha])).toEqual([["taras", "next-mac", "next", "2"], ["anton", "mac", SESSION, "1"]]);
});
