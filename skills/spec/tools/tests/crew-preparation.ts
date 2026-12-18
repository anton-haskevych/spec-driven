import { expect } from "bun:test";
import { mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { crewTick } from "../commands/crew/tick";
import { admitBackground } from "../crew/background-admission";
import { runFileStore } from "../crew/deps";
import { readReservations } from "../crew/machine-participants";
import { newRunFile } from "../crew/run-state";
import { dispatchLegacy } from "../runtime/legacy-writer";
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
  const reserve = () => admitBackground(store, deps, store.read()!, { kind: "execute", spec: "alpha", id: "1" });
  const command = (act: () => Promise<string>) => dispatchLegacy(cwd, ["crew", "tick"], deps.runner, act);
  return { cwd, common, deps, store, reserve, command, sample };
}

export async function interruptPreparation(root: string) {
  const replaced = fixture(join(root, "replaced"));
  const f = fixture(root);
  replaced.store.write(newRunFile({ runner: "anton", started: "then", overseer: OWN, caps: { workers: 1, babysitters: 1 } }));
  f.store.write(newRunFile({ runner: "anton", started: "then", overseer: OWN, caps: { workers: 1, babysitters: 1 } }));
  await replaced.command(async () => {
    unwrap(await replaced.reserve());
    return f.command(async () => {
      unwrap(await f.reserve());
      writeFileSync(join(f.cwd, "new-owner"), "keep");
      process.exit(0);
    });
  });
}

export async function verifyReadmission(root: string) {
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
  expect(prior).toMatchObject([{ state: "starting" }]);
  const markers = () => readdirSync(join(f.common, "spec-board")).filter(name => name.startsWith("workspace.legacy-"));
  expect(markers()).toHaveLength(1);
  const { fake } = tickPorts({ ready: [readyRow()] }, []);
  const tick = () => f.command(() => crewTick(f.cwd, [], f.deps, { ...fake, launch: async () => {
    const saved = unwrap(await f.reserve());
    expect(await saved.bind(join(f.cwd, "new"))).toBeTrue();
    return { text: "lost response" };
  } }));
  f.sample.child = true;
  await tick();
  expect(markers()).toHaveLength(1);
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
