import { afterEach, expect, test } from "bun:test";
import { workerHosts } from "../commands/crew/worker-hosts";
import { inCloud } from "./cloud-in-hub";
import { ask } from "../crew/run-notes";
import { valueOf } from "./hub-fixture";
import { admit } from "../crew/rules/slots";
import { changeWorker } from "../crew/rules/worker-life";
import { workerRow } from "../crew/actions/worker-row";
import { showCrew } from "../commands/crew/show-crew";
import { startOrTakeOver } from "../commands/crew/start-crew";
import { SETTINGS_FILE } from "../playbook/settings";
import { crewInHub, type CrewInHub } from "./crew-in-hub";

let fixture: CrewInHub | undefined;
afterEach(() => { fixture?.cleanup(); fixture = undefined; });

async function directedByCodex() {
  const f = fixture = await crewInHub();
  f.change({ overseer: "codex-director" });
  f.deps.env = { CODEX_THREAD_ID: "director", CODEX_HOME: f.root };
  return f;
}

test("without a cloud request a Codex session starts its local adapter", async () => {
  const f = await directedByCodex();
  expect(await f.launch("execute", "alpha", "1")).toContain("no Codex in this test");
  expect(f.workers()).toMatchObject([{ host: "codex", slot: 1 }]);
});

test("a new refill binds once, a local change preserves it and zero turns it off", async () => {
  const f = await directedByCodex();
  f.tree.write(SETTINGS_FILE, "---\ncloud:\n  ready: setup.sh\n---\n");
  f.tree.write("setup.sh", "bun install\n");
  const request = (...args: string[]) => startOrTakeOver(f.root, ["--spec", "alpha", ...args], f.crews, f.deps);
  f.change({ cloudWorkers: 3 });
  expect(await request("--cloud", "--workers", "0")).toContain("uncapped");
  const saved = { host: "codex", home: f.root, limit: "uncapped" } as const;
  expect(f.runs()[0]?.cloudRefill).toEqual(saved);
  expect(f.runs()[0]?.cloudWorkers).toBeUndefined();
  f.deps.env = { ...f.deps.env, CODEX_HOME: f.lane };
  await request("--workers", "2");
  expect(f.runs()[0]?.cloudRefill).toEqual(saved);
  await request("--cloud-workers", "2", "--cloud-provider", "claude");
  expect(f.runs()[0]?.cloudRefill).toEqual({ host: "claude", home: f.deps.claudeHome, limit: 2 });
  await request("--cloud-workers", "2");
  expect(f.runs()[0]?.cloudRefill).toEqual({ host: "codex", home: f.lane, limit: 2 });
  expect(await request("--cloud-workers", "0")).toContain("off");
  expect(f.runs()[0]?.cloudRefill).toBeUndefined();
});

test("invalid or ambiguous requests leave the crew local", async () => {
  const f = fixture = await crewInHub();
  const before = f.crews.store.read();
  const start = (...args: string[]) => startOrTakeOver(f.root, ["--spec", "alpha", ...args], f.crews, f.deps);
  for (const args of [["--cloud-provider", "codex"], ["--cloud", "--cloud-workers", "0"], ["--cloud-workers", "1", "--cloud-workers", "2"], ["--cloud-workers", "9007199254740992"]])
    expect(await start(...args)).toContain("usage:");
  for (const args of [["--cloud-provider", "claude"], ["--cloud", "--cloud-provider", "other"],
    ["--cloud", "--cloud-provider", "claude", "--cloud-provider=codex"]]) {
    expect(await f.launch("execute", "alpha", "1", ...args)).toContain("usage:");
    expect(await start("--cloud-workers", args.length === 2 ? "0" : "1", ...args.filter(a => a !== "--cloud"))).toContain("usage:");
  }
  expect(await f.launch("babysit", "alpha", "A", "--cloud", "--cloud-provider", "codex")).toContain("babysitter");
  expect(f.crews.store.read()).toEqual(before);
  expect(await f.launch("execute", "alpha", "1")).toContain("Launched:");
  expect(f.workers()).toMatchObject([{ host: "claude", slot: 1 }]);
});

test("a former overseer cannot change a pending move even with an unchanged worker snapshot", async () => {
  const f = fixture = await crewInHub();
  await f.tick();
  const source = f.workers()[0]!, by = f.runs()[0]!.overseer!;
  const row = workerRow(f.crews.store, by, source.id);
  const pending = { ...source, moveToCloud: { notes: ["legacy"] } };
  expect(row.save(source, pending)).toBeUndefined();
  f.change({ overseer: "new" });
  expect(row.save(pending, source)).toContain("took this crew over");
  expect(row.read()).toEqual(pending);
});

test("a missing setup holds only the requested phase across foreground and coordinator passes", async () => {
  const f = fixture = await crewInHub();
  const launch = () => f.launch("execute", "alpha", "1", "--cloud", "--cloud-provider", "codex");
  expect(await launch()).toContain("no cloud setup");
  expect(f.workers()).toMatchObject([{ target: "1", host: "codex", state: "ended", closing: { stoodDown: true } }]);
  expect(f.workers()[0]?.session).toBeUndefined();
  expect(f.crews.store.read().claims).toEqual([]);
  await f.tick();
  await f.pass();
  expect(f.workers().filter(w => w.state === "started").map(w => w.target)).toEqual(["2"]);
  expect(await launch()).toContain("lane is taken");
  expect(f.workers().filter(w => w.target === "1")).toHaveLength(1);
  f.change({ workers: 2 });
  f.die();
  expect(await f.launch("execute", "alpha", "1")).toContain("Launched:");
});

test("a named request reaches the project setup check with the registered Codex host", async () => {
  const f = await directedByCodex();
  f.deps.hosts["codex-cloud"] = { ...f.deps.hosts["codex-cloud"], unavailable: workerHosts["codex-cloud"].unavailable };
  const said = await f.launch("execute", "alpha", "1", "--cloud");
  expect(said).toContain("no cloud setup");
  expect(f.workers()).toMatchObject([{ target: "1", closing: { stoodDown: true } }]);
  expect(f.crews.store.read().claims).toEqual([]);
});

test("a competing cloud request leaves the occupied worker and its claim alone", async () => {
  const f = fixture = await inCloud({ session: "session_existing" });
  const original = f.crews.store.read();
  expect(await f.launch("execute", "alpha", "1", "--cloud", "--cloud-provider", "codex")).toContain("Bring its work back");
  expect(f.crews.store.read()).toEqual(original);
  expect(f.told).toEqual([]);
});

test("cancellation invalidates a stale move both at admission and after placement", async () => {
  const f = fixture = await crewInHub();
  const run = f.runs()[0]!, by = run.overseer!;
  const work = { project: run.project, run: run.id, kind: "execute", spec: "alpha", target: "1", title: "alpha execute 1" } as const;
  const destination = { host: "codex", home: f.root } as const;
  const start = { ...work, host: destination.host, cloud: true, profile: { home: f.root, source: "here" }, id: "12345678-start", previous: "here" } as const;
  const source = { ...work, id: "here", host: "claude", state: "ended", madeAt: 1 } as const;
  const rows = { ...f.crews.store.read(), workers: [source] };
  expect(admit(rows, by, start, 2).kind).toBe("refused");
  const result = admit({ ...rows, workers: [{ ...source, moveToCloud: { destination, notes: [] } }] }, by, start, 2);
  if (result.kind !== "admitted") throw Error(result.reason);
  const worker = result.worker;
  expect(changeWorker({ ...rows, workers: [source, worker] }, by, worker, { ...worker, state: "uncertain" }).ok).toBeFalse();
});

test("a retry from another app keeps the held provider until explicitly changed", async () => {
  const f = fixture = await crewInHub();
  f.deps.hosts["codex-cloud"] = { ...f.deps.hosts["codex-cloud"], unavailable: "Codex Cloud offline" };
  const launch = (...extra: string[]) => f.launch("execute", "alpha", "1", "--cloud", ...extra);
  expect(await launch("--cloud-provider", "codex")).toContain("Codex Cloud offline");
  expect(await launch()).toContain("Codex Cloud offline");
  expect(await launch("--cloud-provider", "claude")).toContain("no cloud setup");
  expect(f.workers()).toMatchObject([{ host: "codex", closing: { stoodDown: true } }]);
});

test("a failed board assignment holds through a new spec crew, independent of its questions", async () => {
  const f = fixture = await crewInHub({ workers: 1 });
  const run = f.runs()[0]!;
  valueOf(ask(f.crews.hub, run.overseer!, run.id, { text: "Unrelated", spec: "other", phase: "3" }, f.now()));
  expect(await f.launch("execute", "alpha", "1", "--cloud")).toContain("no cloud setup");
  f.change({ state: "finished", overseer: undefined });
  f.add({ runs: [{ ...run, spec: "alpha", id: "new", startedAt: f.now() + 1 }] });
  const { project, host, kind, spec, target, title, id } = f.workers()[0]!;
  const start = { project, host, kind, spec, target, title, id: "fresh", run: "new", previous: id };
  expect(admit(f.crews.store.read(), run.overseer!, start, f.now())).toMatchObject({ kind: "refused", reason: expect.stringContaining("deliberate retry") });
  expect(f.crews.store.read().claims).toEqual([]);
});

test("the crew names the destination without a receipt and keeps an outstanding move visible after other work ends", async () => {
  const f = fixture = await inCloud({ session: undefined });
  f.change({ cloudRefill: { host: "codex", home: "/private/profile", limit: "uncapped" } });
  const { run, project } = f.row();
  const move = { destination: { host: "codex" as const, home: "/private/profile" }, notes: [] };
  f.add({ workers: Array.from({ length: 12 }, (_, i) => ({ id: "id" + i, project, run, host: "claude" as const, kind: "execute" as const,
    spec: "alpha", target: String(i + 20), title: "other", madeAt: i, state: "ended" as const, closing: {}, ...(i === 0 && { moveToCloud: move }) })) });
  const said = await showCrew(f.root, ["--spec", "alpha"], f.crews, f.deps);
  expect(said).toContain("Claude Code (cloud)");
  expect(said).toContain("uncapped cloud workers (1 active) · Codex Cloud");
  expect(said).toContain("alpha 20 is scheduled to move to Codex Cloud");
  expect(said).not.toContain("/private/profile");
});

test("a fill selected under a different profile cannot take a place even on the same provider", async () => {
  const f = fixture = await crewInHub();
  f.change({ cloudRefill: { host: "codex", home: f.root, limit: 1 } });
  const run = f.runs()[0]!;
  const result = admit(f.crews.store.read(), run.overseer!, { id: "12345678-start", run: run.id, project: run.project,
    host: "codex", kind: "execute", spec: "alpha", target: "1", title: "test", cloud: "filled", profile: { home: f.lane }, previous: undefined }, 1);
  expect(result.kind).toBe("refused");
});
