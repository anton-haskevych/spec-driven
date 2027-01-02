import { afterEach, expect, test } from "bun:test";
import { hostname } from "node:os";
import { claimOfRow } from "../claims/claim-row";
import { claimsOf } from "../claims/claim-store";
import { placesInHub } from "../commands/crew/phase-places";
import { releaseLeftClaims } from "../commands/crew/release-left";
import { selectionWorld } from "../commands/crew/tick-ports";
import { takeCommand } from "../commands/take-claim";
import { gitAt } from "../core/git";
import { change } from "../hub/change";
import { closingsOf } from "../sessions/closings";
import { legacyClaudeRef } from "../sessions/own";
import { sendClaims } from "../sync/send-claims";
import { putClaim } from "./claims-in-hub";
import { crewInHub, type CrewInHub } from "./crew-in-hub";
import { fakeRemote, pushTo } from "./fake-remote";
import { valueOf } from "./hub-fixture";

// The claim of a person's session that ended, with and without a crew beside it.

const TALK = "ab12cd34-0000-4000-8000-000000000000";
let crew: CrewInHub | undefined;
afterEach(() => { crew?.cleanup(); crew = undefined; });

async function withTalk() {
  const f = crew = await crewInHub();
  f.change({ state: "paused" });
  const talk = f.session(TALK);
  expect(await talk.enter("2")).toBe("in");
  talk.claimed("2");
  putClaim(f.crews.hub, f.crews.project, { spec: "alpha", phase: "2", sessionId: TALK, workspace: f.lane, claimedAt: "2026-10-12T20:00:00-07:00" });
  return { ...f, talk, claimed: () => f.crews.store.read().claims.map(({ phase }) => phase), open: () => releaseLeftClaims(f.root, { crews: f.crews, deps: f.deps }) };
}

test("a phase with edits left behind stays taken and is named, until they are gone", async () => {
  const f = await withTalk();
  f.git.status = " M src/a.ts\0 M src/b.ts\0";
  f.talk.close();
  expect(await f.tick()).toContain(`Stopped: alpha execute 2 · its session ended with 2 edited files in ${f.lane}. No crew starts on it.`);
  expect(f.claimed()).toEqual(["2"]);
  f.git.status = "";
  expect(await f.tick()).toContain("Settled: alpha execute 2 · its session ended. The phase is free again.");
  expect(f.claimed()).toEqual([]);
});

test("without a crew it is noted when somebody opens a spec here, and whoever sends gives it back", async () => {
  const f = await withTalk(), noted = () => valueOf(closingsOf(f.crews.hub, f.crews.project)).map(({ phase }) => phase?.phase), { run } = f.deps.runner, asked: string[] = [];
  f.deps.runner.run = (argv, options) => {
    if (argv.join(" ") === "git remote get-url origin") return { code: 0, stdout: "/origin", stderr: "" };
    if (argv[1] === "symbolic-ref" || argv[1] === "for-each-ref") return { code: argv[1] === "symbolic-ref" ? 1 : 0, stdout: "", stderr: "" };
    if (/^(?:push|ls-remote|fetch)$/.test(argv[1] ?? "")) asked.push(argv.join(" "));
    return run(argv, options);
  };
  await f.open();
  expect(noted(), "its session still runs").toEqual([]);
  f.talk.close();
  f.git.status = " M src/a.ts\0";
  await f.open();
  expect(noted()).toEqual([]);
  f.git.status = "";
  await f.open();
  await f.open();
  expect([noted(), f.workers().map(({ state }) => state), asked]).toEqual([["2"], ["ended"], []]);
});

test("it stays while a change of that session is not on the board, or the phase would look free and undone", async () => {
  const f = await withTalk();
  f.talk.close();
  const { hub, project, commonDir } = f.crews;
  const actor = JSON.stringify({ actor: { ref: legacyClaudeRef(TALK), host: "mac" } });
  valueOf(change(hub, () => ({ ok: true, value: undefined, events: "bookkeeping", unsent: [{ project, commonDir, kind: "tick", args: { spec: "alpha", phase: "2" }, actor, marker: "m" }] })));
  expect(await f.tick()).toContain("Waiting: alpha execute 2 · 1 of its changes is not on the board yet");
  expect(f.claimed()).toEqual(["2"]);
  valueOf(change(hub, (db) => { db.run("DELETE FROM unsent"); return { ok: true, value: undefined, events: "bookkeeping" }; }));
  await f.tick();
  expect(f.claimed()).toEqual([]);
});

test("a tick's delete gets no answer and the session is resumed: it keeps its phase, also when the delete arrives after that", async () => {
  const f = await withTalk(), { crews: { hub, project }, root, lane } = f, { run } = f.deps.runner, origin = fakeRemote(), host = hostname(), now = () => f.deps.now().getTime();
  const [row] = valueOf(claimsOf(hub, project)), pushed = pushTo(origin, { claim: claimOfRow(row!), holder: { user: "spec-tests", host } }, { kind: "absent" });
  if (pushed.kind !== "pushed") throw Error(pushed.kind);
  putClaim(hub, project, claimOfRow(row!), { sha: pushed.sha });
  const deletes: string[] = [];
  f.deps.runner.run = (argv, options) => {
    if (argv.join(" ") === "git remote get-url origin") return { code: 0, stdout: "git@example.org:alpha.git", stderr: "" };
    if (argv.includes("push")) deletes.push(...argv.filter((word) => word.startsWith("--force-with-lease=refs/spec-claims/alpha/2:")).map((word) => word.split(":").at(-1)!));
    if (argv.includes("push")) return { code: 128, stdout: "", stderr: "fatal: no answer" };
    return argv.some((word) => /^(?:refs\/spec-board-remote|branch\.)/.test(word)) ? { code: 1, stdout: "", stderr: "" } : run(argv, options);
  };
  f.git.offline = true;
  f.talk.close();
  expect(await f.tick()).toContain("origin didn't confirm that the claim is gone");
  expect([deletes, f.claimed()]).toEqual([[pushed.sha], ["2"]]);
  const { deps } = f.session(TALK), claims = valueOf(claimsOf(hub, project));
  const said = await takeCommand(root, { git: gitAt(root, deps.runner), hub, project, claims, previous: claims.map(claimOfRow), activity: new Map(), currentPath: lane, remote: origin, holder: { user: "spec-tests", host }, now: deps.now(),
    context: { sessions: { ok: true, value: [] }, unlistedMayRun: false, worktrees: new Set([lane]), baseStates: selectionWorld(f.board(), deps.now()).states } }, { spec: "alpha", phase: "2", session: TALK },
  { ...deps, now: deps.now(), host, places: placesInHub(f.crews, root, deps), seams: { ...deps.seams, startSender: () => {} } });
  expect(said).toContain("claim: alpha phase 2 is already yours");
  sendClaims({ hub, project, remote: origin, mayKeep: () => "yes", now }, () => true);
  origin.remove("alpha", "2", deletes[0]!);
  expect([origin.refs.get("alpha/2")?.claim.sessionId, f.claimed()]).toEqual([TALK, ["2"]]);
});
