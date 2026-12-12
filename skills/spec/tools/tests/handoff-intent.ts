import { expect, test } from "bun:test";
import { existsSync, readFileSync, readdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { claimRef } from "../claims/remote-payload";
import { inspectHandoffIntent } from "../commands/handoff-intent";
import type { Runner } from "../core/run";
import { RECORD_REF } from "../record/layout";
import { managedEnd } from "../runtime/codex/managed-end";
import { claimPath, observations, target } from "./claims-managed-fixture";
import { register, type Scenario } from "./handoff-recovery";
import { otherCodexSource } from "./runtime-claim-factories";

interface Repo {
  git(...args: string[]): string;
}

function reader({ dir, deps: { own, holder, runner } }: Scenario) {
  const local: Runner = { run(argv, options) {
    if (argv[0] !== "git" || !["rev-parse", "symbolic-ref", "remote", "config"].includes(argv[1] ?? ""))
      throw Error("unexpected operation " + argv.join(" "));
    return runner.run(argv, options);
  } };
  return { own, holder, runner: local, async refreshSessions() {
    return { ok: true, value: observations(dir, own).snapshot } as const;
  } };
}

export function handoffIntentChecks<T extends Repo>(repo: () => T, runner: Runner,
  setup: (repo: T, runner: Runner, docs: "main" | "branch", joined: boolean) => Promise<Scenario>) {
  test("handoff intent survives a lost release reply without retaining the request", async () => {
    const r = repo();
    const scenario = await setup(r, runner, "branch", false);
    const { dir, input, deps } = scenario;
    const generation = crypto.randomUUID();
    const ref = claimRef(target.spec, target.phase);
    const state = join(dir, ".git/spec-board");
    let before: string[] = [];
    const intercept: Runner = { run(argv, options) {
      const release = argv[1] === "push" && argv.includes(":" + ref);
      if (release) before = readdirSync(state);
      const result = runner.run(argv, options);
      return release ? { code: 1, stdout: "", stderr: "lost reply" } : result;
    } };
    expect((await managedEnd(dir, { action: "handoff", request: input, generation }, { ...deps, runner: intercept })).ok).toBeFalse();
    expect(r.git("ls-remote", "origin", ref)).toBe("");
    expect(before.some(name => name.startsWith("release-"))).toBeTrue();
    expect(before).toContain("handoff-intents");
    const local = join(dir, claimPath);
    const mirror = readFileSync(local, "utf8");
    const fresh = await inspectHandoffIntent(dir, { ...target, generation }, reader(scenario));
    if (!fresh.ok) throw Error(fresh.reason);
    expect(fresh.value).toEqual({ request: input, main: r.git("rev-parse", "main"), board: null });
    expect(readFileSync(local, "utf8")).toBe(mirror);
    const recovery = { generation, handoff: fresh.value };
    expect((await managedEnd(dir, { action: "finish-handoff", generation, recovery }, deps)).ok).toBeTrue();
    expect(existsSync(local)).toBeFalse();
  }, 60_000);

  test("handoff intent locates the original joined request after release and refuses other scopes or changed evidence", async () => {
    const r = repo();
    const scenario = await setup(r, runner, "main", true);
    const { dir, input, deps } = scenario;
    const board = register(scenario, "original");
    const generation = crypto.randomUUID();
    const lookup = { ...target, generation };
    const host = reader(scenario);
    const inspect = () => inspectHandoffIntent(dir, lookup, host);
    const state = join(dir, ".git/spec-board");
    const folder = join(state, "handoff-intents");
    expect((await inspect()).ok).toBeFalse();
    expect(existsSync(folder)).toBeFalse();
    const stopped: Runner = { run(argv, options) {
      return argv[1] === "push" && argv.includes("--force-with-lease=" + RECORD_REF + ":" + board)
        ? { code: 1, stdout: "", stderr: "interrupted" } : runner.run(argv, options);
    } };
    const attempt = await managedEnd(dir, { action: "handoff", request: input, generation }, { ...deps, runner: stopped });
    expect(attempt.ok).toBeFalse();
    expect(existsSync(join(dir, claimPath))).toBeFalse();
    expect(await inspect()).toEqual({ ok: true, value: { request: input, main: r.git("rev-parse", "origin/main"), board } });
    for (const changed of [{ generation: crypto.randomUUID() }, { spec: "beta" }, { phase: "2" }])
      expect((await inspectHandoffIntent(dir, { ...lookup, ...changed }, host)).ok).toBeFalse();
    for (const changed of [{ own: { ...host.own, source: otherCodexSource } }, { holder: { ...host.holder, host: "other" } }])
      expect((await inspectHandoffIntent(dir, lookup, { ...host, ...changed })).ok).toBeFalse();
    r.git("branch", "-m", "another");
    expect((await inspect()).ok).toBeFalse();
    r.git("branch", "-m", "feat/alpha");
    r.git("remote", "set-url", "--push", "origin", join(dir, "other.git"));
    expect((await inspect()).ok).toBeFalse();
    r.git("config", "--unset", "remote.origin.pushurl");
    const [name] = readdirSync(folder);
    if (!name) throw Error("missing intent");
    const file = join(folder, name);
    const bytes = readFileSync(file, "utf8");
    for (const text of ["{", bytes.replace("Pick up here.", "different"), bytes.replace(generation, crypto.randomUUID())]) {
      writeFileSync(file, text);
      expect((await inspect()).ok).toBeFalse();
      expect(readFileSync(file, "utf8")).toBe(text);
    }
    writeFileSync(file, bytes);
    renameSync(file, file + ".saved");
    symlinkSync(file + ".saved", file);
    expect((await inspect()).ok).toBeFalse();
    rmSync(file);
    renameSync(file + ".saved", file);
    expect((await inspect()).ok).toBeTrue();
    const release = readdirSync(state).find(name => name.startsWith("release-"));
    if (!release) throw Error("missing release receipt");
    rmSync(join(state, release));
    expect((await inspect()).ok).toBeFalse();
    expect(readFileSync(file, "utf8")).toBe(bytes);
  }, 60_000);

  test("a symlink in the handoff intent directory preserves both claims", async () => {
    const r = repo();
    const { dir, input, deps } = await setup(r, runner, "branch", false);
    const state = join(dir, ".git/spec-board");
    symlinkSync(join(state, "claims"), join(state, "handoff-intents"));
    const op = { action: "handoff", generation: crypto.randomUUID(), request: input } as const;
    expect((await managedEnd(dir, op, deps)).ok).toBeFalse();
    expect(readdirSync(join(state, "claims"))).toEqual(["alpha#1.json"]);
    expect(r.git("ls-remote", "origin", claimRef(input.spec, input.phase))).toContain(input.expected.remote?.sha ?? "missing");
  }, 60_000);
}
