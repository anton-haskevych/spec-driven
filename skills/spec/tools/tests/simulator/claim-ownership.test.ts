import { afterEach, expect, setSystemTime, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { claimsOf, releasedBy } from "../../claims/claim-store";
import { listen } from "../../sessions/listen";
import { newsOf } from "../../sessions/news";
import { unsentChanges } from "../../record/unsent";
import { displacedChanges } from "../../record/displaced";
import { crewId } from "../../runtime/identity";
import { LOCAL_CODEX } from "../../runtime/sessions";
import { closingsOf } from "../../sessions/closings";
import { phaseFolders, settleFolder } from "../../sessions/phase-folders";
import { hubFolder, say, valueOf } from "../hub-fixture";
import { withSettings } from "../tree";
import { personsComputer } from "./persons-computer";
import { sharedOrigin } from "./shared-origin";
import { turns } from "./turns";

const at = { spec: "alpha", phase: "1" } as const, project = "shop", branch = "feat/alpha";
const ref = { source: LOCAL_CODEX, id: crypto.randomUUID() }, session = crewId(ref), sha = "d".repeat(40);
afterEach(() => setSystemTime());

async function started(home: ReturnType<typeof hubFolder>) {
  const clock = turns(), origin = sharedOrigin(clock.now), hub = home.open(), folder = home.root;
  mkdirSync(folder + "/docs/specs/_playbook", { recursive: true });
  withSettings({ write: (path, text) => writeFileSync(folder + "/" + path, text) });
  const mac = personsComputer({ origin, folder, project, ...clock }, "anton", hub, [session, "next"]);
  const refresh = async () => { clock.pass(61_000); await mac.look(); await clock.letRun(); };
  await refresh();
  await mac.take(session, at, false, () => {});
  await clock.letRun();
  const current = () => origin.holderOf(at)!;
  expect(current().claim.sessionId).toBe(session);
  function replace(sessionId: string, host: string, user: string) {
    const next = valueOf(origin.claims.prepare({ claim: { ...current().claim, sessionId }, holder: { user, host } }));
    expect(origin.claims.push(next, { kind: "at", sha: current().sha }).kind).toBe("pushed");
    return next.sha;
  }
  return { ...clock, origin, mac, hub, refresh, current, replace };
}

async function closeOffline({ mac, now, letRun, hub }: Awaited<ReturnType<typeof started>>) {
  mac.line.offline = true;
  const actor = { ref, host: mac.host };
  const args = { ...at, task: "1.1", evidence: `${sha} on origin/${branch}`, at: new Date(now()).toISOString(), session: ref.id, actor, tree: "tree", unpushed: true };
  expect(mac.save({ command: "tick", args, actor, facts: { ...actor, who: mac.person, tree: "tree" } }).kind).toBe("saved");
  await mac.close(session, at, undefined, () => {});
  await letRun();
  expect(valueOf(closingsOf(hub, project))).toHaveLength(1);
  expect(valueOf(unsentChanges(hub, project))).toHaveLength(1);
  mac.line.offline = false;
}

for (const token of [session, "other"]) for (const removed of [false, true]) {
  test(`offline close then takeover with ${token === session ? "same" : "distinct"} token, folder ${removed ? "gone" : "released"}`, async () => {
    using home = hubFolder();
    const world = await started(home), { mac, origin, hub } = world;
    mac.folders.edit(session);
    mac.endTurn(session);
    await world.letRun();
    const [copyRef, before] = [...origin.copies.entries()][0]!;
    expect(before.edits.a).toBeDefined();
    if (!removed) mac.folders.commit(session, false, "b");
    const commits = [...mac.folders.of(session).commits];
    await closeOffline(world);
    if (removed) {
      mac.folders.remove(session);
      const [row] = valueOf(phaseFolders(hub, project));
      valueOf(settleFolder(hub, row!, { copy: undefined, told: {} }));
      expect(valueOf(phaseFolders(hub, project))).toHaveLength(0);
    }
    const next = world.replace(token, "elsewhere", "anton");
    await world.refresh();
    expect([origin.commits.has(sha), origin.markers(), origin.branches.get(branch)]).toEqual([false, [], undefined]);
    expect([world.current()?.sha, valueOf(claimsOf(hub, project))[0]?.sha]).toEqual([next, next]);
    expect([valueOf(closingsOf(hub, project)), valueOf(unsentChanges(hub, project))]).toEqual([[], []]);
    expect(origin.copies.get(copyRef)).toMatchObject(removed ? before : { edits: before.edits, commits });
  });
}

test("offline close returns the claim after preserving a conflicting tick locally", async () => {
  using home = hubFolder();
  const world = await started(home);
  await closeOffline(world);
  const [original] = valueOf(unsentChanges(world.hub, project));
  home.raw((db) => db.run("UPDATE unsent SET actor = json_set(actor, '$.facts.host', 'another') WHERE project = ?", [project]));
  await world.refresh();
  expect([world.origin.commits.has(sha), world.origin.markers()]).toEqual([false, []]);
  expect(world.current()).toBeUndefined();
  expect(valueOf(closingsOf(world.hub, project))).toEqual([]);
  expect(valueOf(displacedChanges(world.hub, project))).toMatchObject([{ marker: original!.marker, reason: expect.stringContaining("stamp") }]);
});

test("a voluntary local successor can continue while the old tick lands once", async () => {
  using home = hubFolder();
  const world = await started(home);
  await closeOffline(world);
  await world.mac.take("next", at, false, () => {});
  await world.refresh();
  expect([world.current()?.claim.sessionId, world.origin.commits.has(sha), world.origin.markers().length]).toEqual(["next", true, 1]);
});

test("return uses the recorded owner when Git identity changed", async () => {
  using home = hubFolder();
  const world = await started(home);
  world.replace(session, world.mac.host, "former-name");
  await world.refresh();
  await world.mac.close(session, at, undefined, () => {});
  await world.letRun();
  expect(world.current()).toBeUndefined();
});

test("reopening the spec cannot swallow a takeover by the same token on another machine", async () => {
  using home = hubFolder();
  const { hub, mac, replace, refresh, now } = await started(home);
  const hears = async () => {
    const news = valueOf(await newsOf(hub, session, now(), mac.host))!;
    valueOf(news.heard());
    return news.text;
  };
  expect(await hears()).toBeUndefined();
  replace(session, "elsewhere", "anton");
  await refresh();
  valueOf(listen(hub, project, session, at, now(), mac.host));
  expect(await hears()).toContain("anton took phase 1 of alpha");
  expect(await hears()).toBeUndefined();
  replace(session, "ELSEWHERE", "anton");
  await refresh();
  expect(await hears()).toBeUndefined();
});

test("only a release known to be here belongs to the closing session", async () => {
  using home = hubFolder();
  const { hub, mac, origin, replace, refresh, letRun } = await started(home);
  say(hub, "old release", { kind: "claim-released", project, ...at, bySession: session });
  const released = () => valueOf(releasedBy(hub, project, session, mac.host));
  expect(released()).toEqual([]);
  const next = replace(session, "elsewhere", "anton");
  await refresh();
  origin.claims.remove(at.spec, at.phase, next);
  await refresh();
  expect(released()).toEqual([]);
  await mac.take(session, at, false, () => {});
  await letRun();
  await mac.release(session, at, () => {});
  await letRun();
  expect(released()).toEqual([at]);
});
