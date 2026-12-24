import { expect, test } from "bun:test";
import { change, bookkeeping } from "../hub/change";
import { eventsAfter } from "../hub/events";
import { phaseFolders, turnEnded, workHere } from "../sessions/phase-folders";
import type { Copy } from "../sessions/saved-copy";
import type { CopyOutcome, Pushed } from "../sync/saved-edits";
import { sendWork, type FolderPorts, type WorkPorts } from "../sync/send-work";
import { putClaim } from "./claims-in-hub";
import { claim } from "./factories";
import { hubFolder, valueOf } from "./hub-fixture";
import { STUB_ORIGIN } from "./stub-runner";

// What happens to a copy when origin answers in an unusual way. The usual ones are played in tests/simulator/.

const ON = { spec: "alpha", phase: "1" }, FOLDER = "/trees/a", SESSION = "a";
const copy = (sha: string): Copy => ({ ref: "refs/spec-saved/alpha/1/a", sha, made: "1", tree: sha, parents: "", leftOut: [] });

function folder({ lost = [], ahead = 0 }: { lost?: string[]; ahead?: number } = {}) {
  const home = hubFolder(), hub = home.open(), project = valueOf(bookkeeping.rememberClone(hub, { commonDir: "/crm/.git", mainDir: "/crm", origin: STUB_ORIGIN }));
  putClaim(hub, project, claim({ ...ON, sessionId: SESSION, workspace: FOLDER }), { host: "mac" });
  valueOf(workHere(hub, { project, ...ON, session: SESSION, folder: FOLDER, person: "anton", host: "mac" }));
  let now = 1_000;
  return {
    home,
    row: () => valueOf(phaseFolders(hub, project))[0]!,
    told: () => valueOf(eventsAfter(hub, { hub: hub.id, seq: 0 })).events.filter(({ kind }) => kind === "saved-edits").map(({ text }) => text),
    async turn(edited: string[], save: (last: Copy | undefined) => CopyOutcome, forget: (sha: string) => Pushed = () => ({ kind: "pushed" })) {
      valueOf(change(hub, (db) => ({ ok: true, events: "bookkeeping", value: turnEnded(db, SESSION, "mac", now += 1_000) })));
      const here: FolderPorts = { made: "1", look: () => ({ ok: true, value: { head: "h", branch: "feat/a", edited, ahead } }), whereabouts: () => ({ ok: true, value: { files: ["a.ts"], lost } }), push: () => ({ kind: "gone", reason: "the remote turned abcdef0 down (a rule)" }), save: ({ last }) => save(last) };
      return sendWork({ hub, project, now: () => now, folder: () => here, forget: ({ sha }) => forget(sha), refresh: async () => undefined } satisfies WorkPorts, () => true);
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
