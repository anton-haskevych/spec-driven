import { expect, spyOn, test } from "bun:test";
import * as fs from "node:fs";
import { join } from "node:path";
import { claimsOf } from "../../claims/claim-store";
import { crewStore } from "../../crew/crew-store";
import type { CrewRun, Worker } from "../../crew/rules/crews";
import { bookkeeping } from "../../hub/change";
import { leftInFiles } from "../../old-files/claims-and-changes";
import { putClaim } from "../claims-in-hub";
import { legacyClaudeRef } from "../../sessions/own";
import { LOCAL_CODEX } from "../../runtime/sessions";
import { valueOf } from "../hub-fixture";
import { addTask, MOVED, oldClaim, SESSION, world } from "./legacy-world";

const { renameSync, rmSync } = fs;

test("the remote decides who has a phase. A claim it doesn't know is named and not taken for anybody", async () => {
  using at = world();
  for (const phase of ["1", "2"]) at.write(`claims/tags#${phase}.json`, oldClaim("tags", phase));
  at.write("claims/odd.json", "{");
  putClaim(at.hub, at.project, { ...oldClaim("tags", "1"), sessionId: "somebody" }, { user: "taras", sha: "c1" });
  expect(await at.move()).toEqual([]);
  expect(valueOf(claimsOf(at.hub, at.project)).map(({ phase, person }) => [phase, person])).toEqual([["1", "taras"]]);
  expect(at.news()).toEqual([MOVED, `Phase 2 of tags is free for everybody else, but session ${SESSION} had it here. If it still works on it: claim take tags 2.`]);
});

test("without an origin a claim file is the claim", async () => {
  using at = world();
  const alone = at.remember("alone");
  at.tree.write("alone/.git/spec-board/claims/tags#1.json", JSON.stringify(oldClaim("tags", "1")));
  at.setAway("nobody may ask");
  expect(await at.move({ name: "alone" })).toEqual([]);
  expect(valueOf(claimsOf(at.hub, alone))).toMatchObject([{ spec: "tags", phase: "1", session: SESSION, person: "anton", cwd: "/trees/tags" }]);
  expect(at.news("alone")).toEqual([MOVED]);
});

test("only a publication that was not finished is named", async () => {
  using at = world();
  const publication = (name: string, progress?: object) => at.write(`publication-${name}.json`, { entry: { key: "k", generation: "g", progress }, digest: "d" });
  publication("aa");
  publication("bb", { source: "b".repeat(40), warnings: [] });
  await at.move();
  expect(at.news()).toEqual([MOVED, "Publishing the documents of commit bbbbbbb was not finished. Run publish-docs again in its folder."]);
  expect(at.files()).toEqual(["moved-to-hub/publication-aa.json", "moved-to-hub/publication-bb.json"]);
});

test("the workers that can't save any more are named once, except the one that asks, also when the first command died right after it stopped them", async () => {
  for (const isKilled of [false, true]) {
    using at = world();
    const run: CrewRun = { id: "r", project: at.project, commonDir: at.clone("app"), spec: "tags", overseer: "o", runner: "anton", state: "running", workers: 3, babysitters: 1, startedAt: 1 };
    const worker = (target: string, session: string, madeAt = 1): Worker => ({ id: "w" + target, project: at.project, run: "r", host: "claude", kind: "execute", spec: "tags", target, title: "tags execute " + target, madeAt, state: "started", slot: Number(target), session });
    valueOf(crewStore(at.hub).change((all) => ({ ok: true, value: { ...all, runs: [run], workers: [worker("1", SESSION), worker("2", "bbbbbbbb-1234-4567-8912-123456789abc")] } })));
    if (isKilled) {
      valueOf(bookkeeping.stopOlderPlugins(at.hub, 5));
      valueOf(crewStore(at.hub).change((all) => ({ ok: true, value: { ...all, workers: [...all.workers, worker("3", "cccccccc-1234-4567-8912-123456789abc", 6)] } })));
    }
    const id = "bbbbbbbb-1234-4567-8912-123456789abc";
    const codex: Worker = { ...worker("5", "codex-" + id), host: "codex" };
    valueOf(crewStore(at.hub).change((all) => ({ ok: true, value: { ...all, workers: [...all.workers, worker("4", "dddddddd-1234-4567-8912-123456789abc"), codex] } })));
    at.save("task", addTask("Codex"), { actor: { ref: { source: LOCAL_CODEX, id }, host: "mac" } });
    at.save("task", addTask("New"), { actor: { ref: legacyClaudeRef("dddddddd-1234-4567-8912-123456789abc"), host: "mac" } });
    await at.move({ self: SESSION });
    expect(at.news()).toEqual([MOVED, "These workers run the older version and can't save anything any more: tags execute 2 (bbbbbbbb). Ask the user to close them. Their crew starts the phases again."]);
  }
});

test("a clone waits while an older version writes there or its crews still wait, and nobody else's files are touched", async () => {
  using at = world();
  const writer = at.write(`workspace.legacy-${process.pid}-${crypto.randomUUID()}`, "");
  at.queue(1, "task", addTask("Written offline"));
  valueOf(bookkeeping.rememberClone(at.hub, { commonDir: at.clone("waits"), mainDir: join(at.root, "waits") }));
  const waits = at.tree.write("waits/.git/spec-board/claims/tags#1.json", JSON.stringify(oldClaim("tags", "1")));
  expect(await at.move()).toEqual([expect.stringMatching(/^Claims and unsent changes of the older version can't be moved to the hub yet: a command of an older version is still writing here .* The next command tries again\.$/)]);
  expect(await at.move({ name: "waits" })).toEqual([]);
  expect([at.waiting(), at.asked]).toEqual([[], []]);
  fs.rmSync(writer);
  expect(await at.move()).toEqual([]);
  expect(at.waiting()).toHaveLength(1);
  expect(leftInFiles(() => ({ ok: true, value: at.home.open() }), at.clone("app"))).toBeUndefined();
  expect(fs.existsSync(waits)).toBeTrue();
  expect(leftInFiles(() => ({ ok: true, value: { ...at.home.open(), close() {} } }), at.clone("waits"))).toContain("left claims or unsent board changes in files here");
});

test("a move that dies at any step goes on with the next command and brings everything in once", async () => {
  let deaths = 0;
  for (let step = 1; ; step++) {
    using at = world();
    at.queue(1, "task", addTask("One"));
    at.queue(2, "task", addTask("Two"));
    at.write("claims/tags#1.json", oldClaim("tags", "1"));
    let writes = 0;
    const died = () => { if (++writes >= step) throw Error("the process died"); };
    const active = [
      spyOn(fs, "renameSync").mockImplementation((from, to) => { died(); renameSync(from, to); }),
      spyOn(fs, "rmSync").mockImplementation((path, options) => { died(); rmSync(path, options); }),
    ];
    await at.move().catch(() => {});
    const dead = writes >= step;
    for (const spy of active) spy.mockRestore();
    if (dead) deaths++;
    // A lock its dead process left is cleared with it. Here the process lives on.
    fs.rmSync(join(at.clone("app"), "spec-board/workspace.lock"), { force: true });
    expect(await at.move(), `after dying at step ${step}`).toEqual([]);
    expect(at.waiting().map(({ args }) => args), `after dying at step ${step}`).toEqual([addTask("One"), addTask("Two")]);
    expect(at.files().filter((name) => !name.startsWith("moved-to-hub") && !name.startsWith("lock-owner"))).toEqual([]);
    if (!dead) break;
  }
  expect(deaths).toBeGreaterThan(3);
});
