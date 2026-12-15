import { expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { gitAt } from "../core/git";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { pendingReceiver, witnessedRoot } from "../runtime/codex/launch-witness";
import { entryFile } from "../runtime/codex/managed-entry-intent";
import type { Runner } from "../core/run";
import type { TestRepo } from "./git-repo";
import { selectedFixture } from "./selected-launch-fixture";

type Selected = Parameters<Parameters<typeof selectedFixture>[2]>;

async function checkProgress(f: Selected[0], alpha: Selected[1][number], runner: Runner) {
  const id = "fresh-1";
  const thread = f.threads.get(id)!;
  const turn = thread.turns[0]!;
  const receipt = entryFile(gitAt(alpha.dir, runner), { source: LOCAL_CODEX, id }, { spec: "alpha", phase: "1" });
  if (!receipt.ok) throw Error(receipt.reason);
  const path = receipt.value + ".ticks";
  const read = (name: string) => readFileSync(join(alpha.dir, "docs/specs/alpha", name), "utf8");
  const claim = () => readFileSync(join(alpha.git("rev-parse", "--path-format=absolute", "--git-common-dir"),
    "spec-board/claims/alpha#1.json"), "utf8");
  const refs = () => alpha.git("ls-remote", "--refs", "origin");
  const saved = [claim(), refs()];
  const phase = read("phases/phase-1.md");
  const overview = read("progress.md");
  const evidence = "src/work.ts";
  const tick = () => f.progress(id, ["phase", "tick", "alpha", "1", "#1", "--evidence", evidence]);
  const first = turn.items[0];
  turn.items[0] = { type: "userMessage", id: "input", content: [{ type: "text", text: "execute alpha 1" }, f.sends[0]!.input[1]] };
  expect((await tick()).ok).toBeFalse();
  turn.items[0] = first;
  const originalTurn = turn.id;
  turn.id = "another-turn";
  expect((await tick()).ok).toBeFalse();
  turn.id = originalTurn;
  expect([read("phases/phase-1.md"), read("progress.md")]).toEqual([phase, overview]);
  expect(existsSync(path)).toBeFalse();
  expect([claim(), refs()]).toEqual(saved);
  alpha.write(evidence, "export const complete = true;\n");
  alpha.commitAll("implement the selected unit");
  expect(await tick()).toMatchObject({ ok: true, value: { kind: "updated", plan: "files", evidence } });
  const proof = readFileSync(path, "utf8");
  expect(JSON.parse(proof).ticks).toEqual([expect.objectContaining({ turn: turn.id, item: "work", evidence })]);
  expect((await tick()).ok).toBeFalse();
  expect(readFileSync(path, "utf8")).toBe(proof);
  expect(read("phases/phase-1.md")).toBe(phase.replace("[ ] work", "[x] work — " + evidence));
  expect(read("progress.md")).toBe(overview.replace("[ ] Phase 1", "[x] Phase 1"));
  expect([claim(), refs()]).toEqual(saved);
  expect(thread.turns).toEqual([expect.objectContaining({ id: "first-fresh-1", status: "inProgress" })]);
  expect(f.caller.turns).toHaveLength(1);
  expect(f.sends).toHaveLength(1);
}

export function selectedLaunchCases(create: (name: string) => TestRepo, runner: Runner) {
  test("CP1 launch executes one explicit request through the real receiver", () =>
    selectedFixture(create("selected-"), runner, async (f, [alpha]) => {
      const args = ["launch", "execute", "alpha", "1"];
      f.input(args.join(" "));
      const results = await Promise.all([f.launch(...args), f.launch(...args)]);
      const result = results.find(value => value.ok);
      expect(f.starts, JSON.stringify(results)).toEqual([alpha!.dir]);
      expect(result).toMatchObject({ ok: true, value: { kind: "observed" } });
      expect(f.sends).toHaveLength(1);
      expect(f.sends[0]?.input).toMatchObject([{ text: expect.stringContaining("execute alpha 1") }, { path: f.skill.path }]);
      expect(f.caller.turns).toHaveLength(1);
      expect(await Promise.all(f.receivers)).toMatchObject([{ ok: true, value: { kind: "working", spec: "alpha", phase: "1" } }]);
      expect(f.pending()).toMatchObject({ ok: true, value: [{ observed: { ref: { id: "fresh-1" }, firstTurn: "first-fresh-1" } }] });
      await f.launch(...args);
      expect(f.starts).toHaveLength(1);
      await checkProgress(f, alpha!, runner);
    }), 280_000);

  test("CP1 launch delivers both selected rows once and recovers a lost second reply", () =>
    selectedFixture(create("selected-"), runner, async (f, trees) => {
      f.input("next sessions");
      const menu = await f.launch("next", "sessions");
      expect(menu).toMatchObject({ ok: true, value: { kind: "menu" } });
      expect(menu.value.finalAnswer).toContain("2. beta");
      f.input("start 1 and 2", menu.value.finalAnswer);
      const receive = f.events.sent;
      f.events.sent = id => { if (id === "fresh-1") receive(id); };
      f.events.lose = 2;
      const args = ["next", "start", "1", "and", "2"];
      const partial = await f.launch(...args);
      expect(partial).toMatchObject({ ok: false, status: "pending", rows: [
        { number: 1, status: "observed" }, { number: 2, status: "pending" },
      ] });
      const held = pendingReceiver(trees[1]!.dir);
      if (!held) throw Error("Missing beta reservation after lost reply");
      expect(witnessedRoot(held)).toBeUndefined();
      const before = f.pending();
      expect(await f.launch("reconcile", ...args)).toMatchObject({ ok: false, status: "blocked" });
      expect(f.pending()).toEqual(before);
      receive("fresh-2");
      const deadline = AbortSignal.timeout(60_000);
      while (!witnessedRoot(held) && !deadline.aborted) await Bun.sleep(20);
      expect(witnessedRoot(held)?.root).toMatchObject({ ref: { id: "fresh-2" }, firstTurn: "first-fresh-2" });
      const result = await f.launch("reconcile", ...args);
      expect(f.starts, JSON.stringify(result)).toEqual(trees.map(t => t.dir));
      expect(f.sends.map(s => s.threadId)).toEqual(["fresh-1", "fresh-2"]);
      expect(f.caller.turns).toHaveLength(2);
      for (const [i, spec] of ["alpha", "beta"].entries()) {
        expect(f.sends[i]?.input).toMatchObject([{ text: expect.stringContaining("execute " + spec + " 1") }, { path: f.skill.path }]);
      }
      expect(await Promise.all(f.receivers)).toMatchObject(["alpha", "beta"].map(spec =>
        ({ ok: true, value: { kind: "working", spec, phase: "1" } })));
      expect(result).toMatchObject({ ok: true, value: { kind: "selected", rows: [
        { number: 1, status: "observed" }, { number: 2, status: "observed" },
      ] } });
      await f.launch(...args);
      expect(f.starts).toHaveLength(2);
      expect(f.sends).toHaveLength(2);
    }), 450_000);

  test("CP1 launch redisplays a missing menu then defers the shared tree", () =>
    selectedFixture(create("selected-"), runner, async (f, [tree]) => {
      f.input("1");
      const menu = await f.launch("next", "1");
      expect(menu).toMatchObject({ ok: true, value: { kind: "menu" } });
      expect(f.starts).toBeEmpty();
      expect(menu.value.finalAnswer).toContain("2. alpha");
      expect(menu.value.finalAnswer).not.toMatch(/[a-f0-9]{16}/);
      f.input("1 2", menu.value.finalAnswer);
      const result = await f.launch("next", "1", "2");
      expect(result).toMatchObject({ ok: true, value: { rows: [
        { number: 1, status: "observed" }, { number: 2, status: "deferred" },
      ] } });
      expect(f.starts).toEqual([tree!.dir]);
    }, true), 240_000);

  test("CP1 launch keeps a later PR choice distinct and refuses changed or occupied rows", () =>
    selectedFixture(create("selected-"), runner, async (f, [alpha, beta]) => {
      f.input("next sessions");
      const menu = await f.launch("next", "sessions");
      f.input("1", "PR decision\n1. Babysit\n2. Hold");
      expect((await f.launch("next", "1")).ok).toBeFalse();
      f.input("next sessions");
      const latest = await f.launch("next", "sessions");
      expect(latest.value.finalAnswer).toBe(menu.value.finalAnswer);
      f.input("start 1 and 2", latest.value.finalAnswer);
      f.threads.set("occupied", { ...f.caller, id: "occupied", cwd: alpha!.dir });
      expect((await f.launch("next", "start", "1", "and", "2")).ok).toBeFalse();
      expect(f.starts).toBeEmpty();
      f.threads.delete("occupied");
      alpha!.write("dirty", "occupied");
      const previous = beta!.git("rev-parse", "HEAD");
      beta!.commitAll("changed");
      const args = ["next", "start", "1", "and", "2"];
      expect(await f.launch(...args)).toMatchObject({ ok: false, rows: [
        { number: 1, status: "refused" }, { number: 2, status: "refused" },
      ] });
      beta!.git("reset", "--keep", previous);
      expect((await f.launch(...args)).ok).toBeFalse();
      expect(f.starts).toBeEmpty();
      expect(f.pending()).toEqual({ ok: true, value: [] });
    }), 240_000);

  test("CP1 launch binds the pasted row and terminal override without starting a real terminal", () =>
    selectedFixture(create("selected-"), runner, async (f, [, beta]) => {
      f.input("next sessions");
      const menu = await f.launch("next", "sessions");
      const row: string = menu.value.finalAnswer.split("\n")[2];
      f.input(row + " --host claude", menu.value.finalAnswer);
      expect((await f.launch("next", row, "--host", "codex")).ok).toBeFalse();
      expect((await f.launch("next", row + "x", "--host", "claude")).ok).toBeFalse();
      const result = await f.launch("next", row, "--host", "claude");
      expect(result).toMatchObject({ ok: false, status: "pending" });
      expect(f.terminal()).toContain(beta!.dir);
      expect(f.terminal()).toContain("execute beta 1");
      expect(f.starts).toBeEmpty();
      expect(f.pending()).toMatchObject({ ok: true, value: [{ target: { spec: "beta", installation: { source: { runtime: "claude" } } } }] });
    }), 240_000);

  test("CP1 launch defaults go to row one, with no implicit host switch", () =>
    selectedFixture(create("selected-"), runner, async (f, [alpha]) => {
      f.input("next sessions");
      const menu = await f.launch("next", "sessions");
      f.input("go", menu.value.finalAnswer);
      expect((await f.launch("next", "go", "--host", "claude")).ok).toBeFalse();
      const result = await f.launch("next", "go");
      expect(result).toMatchObject({ ok: true, value: { rows: [{ number: 1, status: "observed" }] } });
      expect(f.starts).toEqual([alpha!.dir]);
    }), 240_000);

  test("CP1 launch retains the first start and never retries a refused second row after restoration", () =>
    selectedFixture(create("selected-"), runner, async (f, [alpha, beta]) => {
      f.input("next sessions");
      const menu = await f.launch("next", "sessions");
      const args = ["next", "1", "2", "--host", "codex"];
      f.input(args.slice(1).join(" "), menu.value.finalAnswer);
      const receive = f.events.sent;
      const previous = beta!.git("rev-parse", "HEAD");
      f.events.sent = id => {
        if (id === "fresh-1") beta!.commitAll("changed after selection");
        receive(id);
      };
      const partial = { ok: false, rows: [{ number: 1, status: "observed" }, { number: 2, status: "refused" }] };
      expect(await f.launch(...args)).toMatchObject(partial);
      beta!.git("reset", "--keep", previous);
      expect(await f.launch(...args)).toMatchObject(partial);
      expect(f.starts).toEqual([alpha!.dir]);
    }), 280_000);
}
