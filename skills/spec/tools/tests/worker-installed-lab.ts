import { expect } from "bun:test";
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { isRecord } from "../core/frontmatter";
import { parseJson } from "../core/json";
import type { Runner } from "../core/run";
import { reservationDocument } from "../crew/reservations-document";
import { inspectCandidate } from "../runtime/codex/candidate";
import { nativeThread } from "./codex-fixture";
import type { CrewSeed } from "./fixtures/codex-lifecycle/crew-setup";
import type { runInstalledWorkerReceipt } from "./fixtures/codex-lifecycle/worker";
import { installer } from "./installed-file-proof-cases";
import { installedCommand, installedPath } from "./installed-commands";
import { copyCandidateFiles } from "./packaged-entry-fixture";
import { missingWorkerRoster, type RosterRow } from "./worker-capacity-fixture";

type Turn = { id: string; status: string; items: Record<string, unknown>[] };
type Installed = typeof runInstalledWorkerReceipt;

type Lost = "thread/start" | "turn/start";

function dormantTransport(seed: CrewSeed, candidate: string, home: string, slot: string, lost?: Lost) {
  const { cwd, root } = seed;
  const worker = seed.request.choices[0]!.assignment.path;
  const active = { type: "active", activeFlags: [] };
  const selected = { type: "skill", name: "spec-driven:spec", path: join(candidate, "skills/spec/SKILL.md") };
  const caller = { ...nativeThread("controller", cwd).thread, threadSource: null, ephemeral: false, status: active };
  let workerName: string | null = null;
  const receiver = { ...nativeThread("receipt", worker).thread, threadSource: null, ephemeral: false,
    get name() { return workerName; }, createdAt: 1794225600 };
  const source: Turn[] = [];
  const delivery: Turn[] = [];
  const writes: string[] = [];
  const unexpected: string[] = [];
  let archived = false;
  let created = false;
  const endpoint = join(root, "session.sock");
  function turn(text: string, question?: string) {
    const last = source.at(-1);
    if (last) {
      last.status = "completed";
      if (question) last.items.push({ type: "agentMessage", id: "final-" + last.id, phase: "final_answer", text: question });
    }
    const input = { type: "text", text };
    source.push({ id: "turn-" + source.length, status: "inProgress", items: [{
      type: "userMessage", id: "message-" + source.length, content: question ? [input] : [input, selected],
    }] });
    return input;
  }
  function request(method: string, params: Record<string, unknown>) {
    if (method === "initialize") return { codexHome: join(home, ".codex") };
    if (method === "thread/loaded/list") return { data: [caller.id, ...(created && !archived ? [receiver.id] : [])], nextCursor: null };
    if (method === "thread/start" && !created && params.cwd === worker && params.ephemeral === false) {
      writes.push(method);
      created = true;
      return { cwd: worker, thread: { ...receiver, turns: [] } };
    }
    if (method === "thread/list" && archived && params.archived === true && params.cwd === worker)
      return { data: [receiver], nextCursor: null };
    const isWorker = created && params.threadId === receiver.id;
    if (!isWorker && params.threadId !== caller.id) return;
    const turns = isWorker ? delivery : source;
    if (method === "thread/read") return { thread: { ...(isWorker ? receiver : caller), turns: params.includeTurns ? turns : [] } };
    if (method === "thread/turns/list") return { data: turns.toReversed().slice(0, Number(params.limit)), nextCursor: null };
    if (!isWorker) return;
    if (method === "thread/name/set" && !receiver.name && params.name === "alpha execute 1") {
      writes.push(method);
      workerName = params.name;
      return {};
    }
    if (method === "turn/start" && receiver.name && !delivery.length && Array.isArray(params.input)) {
      const [text, skill] = params.input;
      if (params.input.length !== 2 || !isRecord(text) || typeof text.text !== "string" || !isRecord(skill)
        || skill.path !== selected.path || skill.name !== "spec" || !text.text.includes("Do not execute the phase, use tools")) return;
      const plan = parseJson(text.text.split("\n")[1] ?? "");
      if (!isRecord(plan) || plan.cwd !== worker || plan.request !== "execute alpha 1" || typeof plan.launchKey !== "string") return;
      writes.push(method);
      delivery.push({ id: "one", status: "completed", items: [
        { id: "input", type: "userMessage", content: params.input },
        { id: "reason", type: "reasoning" },
        { id: "answer", type: "agentMessage", phase: "final_answer", text: plan.launchKey },
      ] });
      return { turn: { id: "one", status: "inProgress" } };
    }
    if (method === "thread/items/list" && params.turnId === "one") {
      const items = delivery[0]!.items;
      const rows = params.sortDirection === "desc" ? items.toReversed() : items;
      const data = rows.slice(0, Number(params.limit)).map(item => ({ item, turnId: "one" }));
      return { data, nextCursor: data.length === items.length ? null : String(data.length) };
    }
    if (method === "thread/backgroundTerminals/list") return { data: [], nextCursor: null };
    if (method === "thread/archive" && !archived) {
      const saved = reservationDocument(readFileSync(slot, "utf8"), join(cwd, ".git"));
      if (saved?.length !== 1 || saved[0]?.state !== "archive-pending" || saved[0].handle.session.id !== receiver.id
        || saved[0].handle.turn !== "one") return;
      writes.push(method);
      archived = true;
      receiver.status = { type: "notLoaded" };
      return {};
    }
  }
  const server = Bun.serve({ unix: endpoint,
    fetch(req, server) { return server.upgrade(req) ? undefined : new Response("no", { status: 400 }); },
    websocket: { message(ws, frame) {
      const { id, method, params } = JSON.parse(String(frame));
      if (id === undefined) return;
      const result = request(method, params);
      if (!result) unexpected.push(method);
      if (method === lost) { ws.close(); return; }
      ws.send(JSON.stringify({ id, result }));
    } },
  });
  const socketPath = join(root, "configured.sock");
  symlinkSync(endpoint, socketPath);
  return { id: caller.id, writes, unexpected, turn, socketPath, stop: () => server.stop(true) };
}

export async function installedWorkerLab(runner: Runner, lost?: Lost) {
  const env = { TMPDIR: "/tmp", GIT_ALLOW_PROTOCOL: "file", GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1",
    GIT_AUTHOR_NAME: "Trial Owner", GIT_AUTHOR_EMAIL: "trial@example.com",
    GIT_COMMITTER_NAME: "Trial Owner", GIT_COMMITTER_EMAIL: "trial@example.com" };
  const seedScript = join(import.meta.dir, "fixtures/codex-lifecycle/crew-setup.ts");
  const seeded = runner.run([process.execPath, seedScript], { env });
  if (seeded.code) throw Error(seeded.stderr);
  const seed: CrewSeed = JSON.parse(seeded.stdout);
  const { cwd, root } = seed;
  const home = join(root, "home");
  const bin = join(root, "bin");
  const catalog = join(root, "catalog");
  const candidate = join(catalog, "plugins/cache/isolated/spec-driven/candidate");
  const state = join(cwd, ".git/spec-board");
  const slot = join(state, "crew/reservations.json");
  const refs = () => {
    const result = runner.run(["git", "--git-dir", join(root, "origin.git"), "show-ref"], { cwd, env });
    if (result.code || result.stderr) throw Error("cannot read trial origin");
    return result.stdout;
  };
  const before = refs();
  let stopInstaller: (() => void) | undefined;
  let stopTransport: (() => void) | undefined;
  try {
    mkdirSync(bin);
    mkdirSync(join(home, ".codex"), { recursive: true });
    mkdirSync(join(home, ".claude/sessions"), { recursive: true });
    copyCandidateFiles(candidate);
    const assets = inspectCandidate(candidate);
    if (!assets.ok) throw Error(assets.reason);
    const endpoint = join(root, "catalog.sock");
    const configured = installer(endpoint, catalog, cwd, candidate, assets.value.version, undefined, seed.request.choices[0]!.assignment.path);
    stopInstaller = () => configured.stop();
    expect(dirname(root)).toBe(realpathSync.native("/tmp"));
    expect(Buffer.byteLength(endpoint)).toBeLessThan(104);
    expect(lstatSync(endpoint).isSocket()).toBeTrue();
    const native = dormantTransport(seed, candidate, home, slot, lost);
    stopTransport = native.stop;
    installedCommand(bin, "codex", { socketPath: native.socketPath, status: "running", cliVersion: "0.177.1", appServerVersion: "0.177.1" });
    function roster(rows: RosterRow[]) {
      writeFileSync(join(bin, "claude"), '#!/bin/sh\n[ "$*" = "agents --json --all" ] || exit 99\nprintf "%s\\n" '
        + Bun.$.escape(JSON.stringify(rows)) + "\n", { mode: 0o755 });
    }
    roster([]);
    const PATH = installedPath(bin);
    const entry = join(candidate, "skills/spec/tools/tests/fixtures/codex-lifecycle/worker.ts");
    const driver = `import { runInstalledWorkerReceipt } from ${JSON.stringify(entry)};
      const {seed, stage, receipt} = JSON.parse(await Bun.stdin.text());
      console.log(JSON.stringify(await runInstalledWorkerReceipt(seed, stage, receipt)));`;
    async function run(stage: Parameters<Installed>[1], receipt?: Parameters<Installed>[2]) {
      const child = Bun.spawn([process.execPath, "-e", driver], {
        env: { ...env, HOME: home, PATH, CODEX_THREAD_ID: native.id }, cwd, timeout: 120000,
        stdin: Buffer.from(JSON.stringify({ seed, stage, receipt })), stdout: "pipe", stderr: "pipe",
      });
      const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
      expect(code, err).toBe(0);
      expect(native.unexpected).toBeEmpty();
      const result: Awaited<ReturnType<Installed>> = JSON.parse(out);
      return result;
    }
    native.turn("private worker receipt alpha 1");
    const displaced = join(root, "other.sock");
    renameSync(endpoint, displaced);
    symlinkSync(displaced, endpoint);
    expect(await run("question")).toMatchObject({ ok: false, capacity: "hold", reason: expect.stringContaining("[catalog]") });
    unlinkSync(endpoint);
    writeFileSync(endpoint, "not a socket");
    expect((await run("question")).ok).toBeFalse();
    unlinkSync(endpoint);
    renameSync(displaced, endpoint);
    expect(configured.methods.size).toBe(0);
    expect(existsSync(join(root, "worker-approval.json"))).toBeFalse();
    if (!lost) {
      roster(missingWorkerRoster(root));
      const blocked = await run("question");
      if (blocked.ok) throw Error("unverified roster reached approval");
      expect(blocked.capacity).toBe("hold");
      expect(blocked.reason).toContain("34/34");
      expect(blocked.reason).toContain("unknown state 1");
      expect(blocked.reason).toContain("unavailable directories 2");
      expect(blocked.reason).not.toContain(root);
      expect(blocked.reason).not.toContain("private-");
      expect(existsSync(join(root, "worker-approval.json"))).toBeFalse();
      expect(existsSync(slot)).toBeFalse();
      expect(native.writes).toBeEmpty();
      roster([]);
    }
    const question = await run("question");
    if (!question.ok || question.value.kind !== "question") throw Error(JSON.stringify(question));
    expect(native.writes).toBeEmpty();
    expect(existsSync(slot)).toBeFalse();
    const answer = native.turn("wait", question.value.question);
    expect((await run("reply")).ok).toBeFalse();
    expect(native.writes).toBeEmpty();
    answer.text = "Yes, start one receipt-only worker";
    const result = await run("reply");
    const sent = ["thread/start", "thread/name/set", "turn/start"];
    if (lost) {
      expect(result).toMatchObject({ ok: false, capacity: "hold" });
      const held = readFileSync(slot, "utf8");
      const workers = reservationDocument(held, join(cwd, ".git"));
      expect(workers?.length).toBe(1);
      const worker = workers?.[0];
      if (worker?.state !== "outcome-unknown") throw Error("missing retained attempt");
      expect(worker.session?.id).toBe(lost === "turn/start" ? "receipt" : undefined);
      expect((await run("reply")).ok).toBeFalse();
      native.turn("private worker reconnect alpha 1");
      expect((await run("reconnect")).ok).toBeFalse();
      expect((await run("archive")).ok).toBeFalse();
      expect(existsSync(join(root, "worker-receipt.json"))).toBeFalse();
      expect(existsSync(join(root, "worker-archive.json"))).toBeFalse();
      expect(readFileSync(slot, "utf8")).toBe(held);
      expect(native.writes).toEqual(lost === "thread/start" ? ["thread/start"] : sent);
      expect(refs()).toBe(before);
      return;
    }
    if (!result.ok || result.value.kind !== "delivered") throw Error(JSON.stringify([result, native.writes]));
    const receipt = result.value;
    const { handle } = receipt.turn;
    expect(native.writes).toEqual(sent);
    expect(receipt.turn).toMatchObject({ actionCount: 0, activity: "completed", report: handle.reservation.launchKey });
    expect(receipt.capacity).toBe("hold");
    expect((await run("reply")).ok).toBeFalse();
    native.turn("private worker reconnect alpha 1");
    const forged = structuredClone(receipt);
    forged.turn.handle.session.id = native.id;
    expect((await run("reconnect", forged)).ok).toBeFalse();
    const proof = join(root, "worker-receipt.json");
    const saved = readFileSync(proof, "utf8");
    const withheld = join(root, "withheld");
    renameSync(proof, withheld);
    expect((await run("reconnect", receipt)).ok).toBeFalse();
    writeFileSync(proof, JSON.stringify({ ...JSON.parse(saved), receipt: forged }), { flag: "wx" });
    expect((await run("reconnect")).ok).toBeFalse();
    renameSync(withheld, proof);
    expect(existsSync(join(root, "worker-archive.json"))).toBeFalse();
    const reconnect = await run("reconnect");
    if (!reconnect.ok || reconnect.value.kind !== "reconnected") throw Error(JSON.stringify(reconnect));
    expect(reconnect.value.turn).toEqual(receipt.turn);
    const questionFile = join(root, "worker-archive.json");
    const unchanged = () => [questionFile, slot, proof].map(path =>
      [lstatSync(path).ino, readFileSync(path, "utf8")]);
    const first = unchanged();
    roster(missingWorkerRoster(root));
    expect(await run("reconnect")).toMatchObject({ ok: false, capacity: "hold", reason: expect.stringContaining("34/34") });
    expect(unchanged()).toEqual(first);
    expect(native.writes).toEqual(sent);
    roster([]);
    expect(await run("reconnect")).toEqual(reconnect);
    expect(await run("reconnect", receipt)).toEqual(reconnect);
    expect(unchanged()).toEqual(first);
    expect(native.writes).toEqual(sent);
    const archive = native.turn("wait", reconnect.value.question);
    expect((await run("archive", receipt)).ok).toBeFalse();
    expect(native.writes).toEqual(sent);
    archive.text = "Yes, archive this receipt-only worker";
    expect((await run("archive", forged)).ok).toBeFalse();
    expect(native.writes).toEqual(sent);
    expect(await run("archive")).toEqual({ ok: true, value: { kind: "archived", capacity: "release", handle } });
    expect((await run("archive", receipt)).ok).toBeFalse();
    expect(native.writes).toEqual([...sent, "thread/archive"]);
    expect(readdirSync(state)).toEqual(["crew"]);
    expect(readdirSync(join(state, "crew"))).toEqual(["run-alpha.md"]);
    expect(refs()).toBe(before);
    expect([...configured.methods].sort()).toEqual(["plugin/installed", "skills/list"]);
  } finally {
    stopTransport?.();
    stopInstaller?.();
    rmSync(root, { recursive: true, force: true });
  }
}
