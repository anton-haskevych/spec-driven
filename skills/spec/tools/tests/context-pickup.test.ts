import { expect, test } from "bun:test";
import { hostname } from "node:os";
import { contextPack } from "../commands/context";
import type { RemotePayload } from "../claims/remote-payload";
import { LOCAL_CODEX } from "../runtime/sessions";
import { legacyClaudeRef } from "../sessions/own";
import { savedMessage, type SavedCopy } from "../sessions/saved-copy";
import { sessionDocPath, type SessionActor, type SessionDoc } from "../sessions/session-doc";
import { joinedCheckout } from "./command-deps";
import { contextDeps } from "./context-fixture";
import { claim } from "./factories";
import { seedRecord } from "./fake-record";
import { phaseDoc, sessionDoc } from "./record-factories";
import { stubRunner } from "./stub-runner";
import { createTree } from "./tree";

const id = "dead0001-1234-4567-8912-123456789abc";
const ref = legacyClaudeRef(id), codex = { source: LOCAL_CODEX, id };
const host = "tmac", who = "Taras", spec = "alpha", phase = "1";
const at = "2026-12-23T12:00:00Z", now = () => new Date("2026-12-23T14:00:00Z");
const held = (sessionId = id): RemotePayload => ({ claim: claim({ sessionId, claimedAt: at }), holder: { user: who, host } });
const registered = sessionDoc({ ref, host, who, spec, edited: 3, lastWriteAt: "2026-12-23T13:59:00Z" });
const copy: SavedCopy = { session: "codex-" + id, host, person: who, cwd: "/other", at, files: 3, commits: 0, leftOut: [] };

async function pickup({ remote, session = registered, saved, actor }: {
  remote?: RemotePayload; session?: SessionDoc; saved?: SavedCopy; actor?: SessionActor;
}) {
  const tree = createTree();
  try {
    const handoff = actor && { actor, by: actor.ref.id, at, note: "Start here." };
    const { seams, record } = joinedCheckout(tree, [phaseDoc({ handoff })]);
    seedRecord(record, { [sessionDocPath(session.ref)]: session });
    const runner = stubRunner([
      [["git", "fetch"], {}],
      // A project has its plans on the board only with an origin.
      [["git", "remote", "get-url", "origin"], { stdout: "/origin" }],
      [["git", "log", "-1", "--format=%B"], { stdout: saved && savedMessage({ spec, phase }, saved) }],
    ]);
    return await contextPack(tree.root, { mode: "execute", name: spec, hint: phase }, contextDeps({
      runner, seams, env: { CLAUDE_CODE_SESSION_ID: id }, now,
      origin: {
        claims: async () => ({ ok: true, value: remote ? [{ ...remote, status: "remote" }] : [] }),
        copies: async () => ({ ok: true, value: saved ? [{ phase, sha: "a".repeat(40) }] : [] }),
        branch: async () => ({ ok: false, absent: true, reason: "no branch" }),
      },
    }));
  } finally { tree.cleanup(); }
}

test("a holder on another machine with the same native ID still shows their edits", async () => {
  const pack = await pickup({ remote: held() });
  expect(pack).toMatch(/### Picked up from[\s\S]*Taras .*holds phase 1 on tmac.*Not pushed from tmac: 3 edited files/);
  for (const other of [{ who: "Pat" }, { host: "different" }, { spec: "other" }, { ref: codex }]) {
    expect(await pickup({ remote: held(), session: { ...registered, ...other } })).not.toContain("Not pushed from");
  }
});

test("only the same writer on this machine hides the summary, never the saved copy", async () => {
  const here = hostname();
  for (const other of [codex, { source: { ...ref.source, key: "other" }, id }]) {
    const session = { ...registered, ref: other, host: here };
    expect(await pickup({ actor: { ref: other, host: here }, session })).toContain("Taras stopped here");
  }
  const self = { ref, host: here.toUpperCase() };
  const pack = await pickup({ actor: self, session: { ...registered, ...self }, saved: copy });
  expect(pack).not.toContain("stopped here");
  expect(pack.match(/Ask once whether to restore/g)).toHaveLength(1);
});

test("only the registered holder's own copy replaces their summary of unpushed work", async () => {
  const worker = { remote: held(copy.session), session: { ...registered, ref: codex } };
  expect(await pickup(worker)).toContain("Not pushed from tmac: 3 edited files");
  const pack = await pickup({ ...worker, saved: copy });
  expect(pack).not.toContain("Not pushed from");
  expect(pack).toContain("Taras's unsaved work");
  for (const other of [{ session: id }, { host: "elsewhere" }, { person: "Pat" }]) {
    expect(await pickup({ ...worker, saved: { ...copy, ...other } })).toContain("Not pushed from tmac");
  }
});
