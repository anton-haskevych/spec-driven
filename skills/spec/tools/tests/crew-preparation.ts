import { interruptMessage, verifyInterruptedMessage } from "./crew-message-fixture";
import { preparationScope } from "../crew/pickup-scope";
import { expect } from "bun:test";
import { mkdirSync, readFileSync, readdirSync, realpathSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { crewTick } from "../commands/crew/tick";
import { admitBackground } from "../crew/background-admission";
import { runFileStore } from "../crew/deps";
import { readReservations } from "../crew/machine-participants";
import { newRunFile } from "../crew/run-state";
import { dispatchLegacy, legacyEffect } from "../runtime/legacy-writer";
import { heldClaim } from "./factories";
import { readyRow } from "./board-factories";
import { fastCrewDeps } from "./crew-fake-deps";
import { env, OWN, tickPorts } from "./crew-tick-fast";
import { unwrap } from "./crew-tick-fixture";

function fixture(root: string) {
  mkdirSync(root, { recursive: true });
  const cwd = join(realpathSync(root), "ordinary");
  const common = join(cwd, ".git");
  mkdirSync(common, { recursive: true });
  const deps = fastCrewDeps(cwd, { env, machine: { automatic: true, host: "mac", directory: () => join(cwd, "machine") } });
  const run = deps.runner.run;
  const sample = { child: false };
  const stamp = "Fri Dec 18 20:30:01 2026";
  deps.runner.run = (argv, options) => argv[0] === "ps" ? { code: 0, stderr: "",
    stdout: process.pid + " 100 1 " + stamp + (sample.child ? "\n123 100 1 " + stamp : "") } : run(argv, options);
  const store = unwrap(runFileStore(cwd, deps.runner));
  const reserve = (spec = "alpha") => admitBackground(store, deps, store.read()!, { kind: "execute", spec, id: "1" });
  const preparing = (spec: string, act: () => Promise<never>) => legacyEffect(cwd, deps.runner, act, { scope: () => preparationScope(common, { kind: "execute", spec, id: "1" }) });
  const command = (act: () => Promise<string>) => dispatchLegacy(cwd, ["crew", "tick"], deps.runner, act, { refusal: "none" });
  return { cwd, common, deps, store, reserve, preparing, command, sample };
}

export async function interruptPreparation(root: string) {
  const stranded = fixture(join(root, "exited"));
  stranded.store.write(newRunFile({ runner: "anton", started: "then", overseer: OWN, caps: { workers: 1, babysitters: 1 } }));
  await stranded.command(async () => {
    unwrap(await stranded.reserve());
    unwrap(await admitBackground(stranded.store, stranded.deps, stranded.store.read()!,
      { kind: "babysit", spec: "alpha", id: "default" }));
    return "placement ended before bind";
  });
  const replaced = fixture(join(root, "replaced"));
  const f = fixture(root);
  replaced.store.write(newRunFile({ runner: "anton", started: "then", overseer: OWN, caps: { workers: 1, babysitters: 1 } }));
  f.store.write(newRunFile({ runner: "anton", started: "then", overseer: OWN, caps: { workers: 2, babysitters: 1 } }));
  await replaced.command(async () => {
    unwrap(await replaced.reserve());
    await Promise.all(["alpha", "beta"].map(spec => f.preparing(spec, async () => {
      unwrap(await f.reserve(spec));
      if (readReservations(f.common)?.length === 2) {
        writeFileSync(join(f.cwd, "new-owner"), "keep");
        await interruptMessage(root);
      }
      return new Promise<never>(() => {});
    })));
    throw Error("missing sibling preparations");
  });
}

export async function verifyReadmission(root: string) {
  await verifyInterruptedMessage(root);
  const stranded = fixture(join(root, "exited"));
  const unused = readReservations(stranded.common);
  expect(unused).toMatchObject([{ state: "starting" }, { state: "starting" }]);
  expect(readdirSync(join(stranded.common, "spec-board")).filter(name => name.startsWith("workspace.legacy-"))).toEqual([]);
  const remote: ReturnType<typeof heldClaim>[] = [];
  const paused = tickPorts({ claims: remote }, []);
  const reconcile = () => stranded.command(() => crewTick(stranded.cwd, ["--no-launch"], stranded.deps, paused.fake));
  stranded.sample.child = true;
  expect(await reconcile()).toContain("Dispatch unconfirmed");
  expect(readReservations(stranded.common)).toEqual(unused);
  stranded.sample.child = false;
  const claims = join(stranded.common, "spec-board/claims");
  mkdirSync(claims, { recursive: true });
  const claim = join(claims, "alpha#pr-default.json");
  writeFileSync(claim, JSON.stringify({ spec: "alpha", phase: "pr-default", sessionId: "other",
    workspace: stranded.cwd, claimedAt: "now" }));
  expect(await reconcile()).toContain("Released interrupted preparation: alpha execute 1");
  expect(readReservations(stranded.common)).toEqual(unused?.slice(1));
  unlinkSync(claim);
  remote.push(heldClaim("remote", { spec: "alpha", phase: "pr-default" }));
  expect(await reconcile()).toContain("Dispatch unconfirmed");
  expect(readReservations(stranded.common)).toEqual(unused?.slice(1));
  remote.pop();
  expect(await reconcile()).toContain("Released interrupted preparation: alpha babysit default");
  expect(readReservations(stranded.common)).toEqual([]);
  expect(paused.calls).toEqual({ stopped: [], launched: [] });
  expect(await reconcile()).not.toContain("Released interrupted preparation");
  const other = fixture(join(root, "replaced"));
  const folder = join(other.common, "spec-board");
  const marker = join(folder, readdirSync(folder).find(name => name.startsWith("workspace.legacy-"))!);
  const before = readReservations(other.common);
  writeFileSync(marker, "replacement");
  await other.command(() => crewTick(other.cwd, [], other.deps, tickPorts({}, []).fake));
  expect(readFileSync(marker, "utf8")).toBe("replacement");
  expect(readReservations(other.common)).toEqual(before);
  const f = fixture(root);
  const prior = readReservations(f.common);
  expect(prior).toMatchObject([{ state: "starting" }, { state: "starting" }]);
  const markers = () => readdirSync(join(f.common, "spec-board")).filter(name => name.startsWith("workspace.legacy-"));
  expect(markers()).toHaveLength(2);
  const { fake } = tickPorts({ ready: [readyRow()] }, []);
  const tick = () => f.command(() => crewTick(f.cwd, [], f.deps, { ...fake, launch: async () => {
    const saved = unwrap(await f.reserve());
    expect(await saved.bind(join(f.cwd, "new"))).toMatchObject({ ok: true });
    return { text: "lost response" };
  } }));
  f.sample.child = true;
  await tick();
  expect(markers()).toHaveLength(2);
  expect(readReservations(f.common)).toEqual(prior);
  f.sample.child = false;
  await tick();
  expect(markers()).toEqual([]);
  const replacement = readReservations(f.common);
  expect(replacement).toMatchObject([{ state: "outcome-unknown" }]);
  expect(replacement).not.toEqual(prior);
  await tick();
  expect(readReservations(f.common)).toEqual(replacement);
  expect(readFileSync(join(f.cwd, "new-owner"), "utf8")).toBe("keep");
}
