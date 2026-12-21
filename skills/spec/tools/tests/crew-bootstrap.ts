import { reservationOf } from "../crew/reservations-document";
import { attemptFile, recordPickup } from "../crew/pickup-evidence";
import { expect } from "bun:test";
import { readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseRunFile, withLaunched } from "../crew/run-state";
import { readReservations } from "../crew/machine-participants";
import { rotateWorker, type joinedSocket } from "./crew-joined-socket";
import { nativeThread } from "./codex-fixture";

type Socket = ReturnType<typeof joinedSocket>;

export async function bootstrapStops(socket: Socket, cwd: string,
  invoke: (dir: string, id: string, request: string, args: string[]) => Promise<string>) {
  const common = join(cwd, ".git");
  const dir = join(common, "spec-board", "crew");
  const file = join(dir, "run-alpha.md");
  const tick = (launch = false) => invoke(cwd, "controller", "oversee-crew alpha",
    ["crew", "tick", "--spec", "alpha", ...(!launch ? ["--no-launch"] : [])]);
  const { state, frames } = socket;

  for (const [name, missing] of [["D", false], ["E", true]] as const) {
    socket.hooks.native = method => {
      if (method === "initialize") return { codexHome: join(cwd, "..", ".codex") };
      if (method === "thread/start") rotateWorker(socket, name);
    };
    expect(await tick(true)).toContain("Launched: background codex-" + name);
    const sent = frames.length;
    const row = readReservations(common)?.find(r => r.state === "owned" && r.handle.session.id === name);
    if (row?.state !== "owned") throw Error("missing original worker");
    const reservation = row.handle.reservation;
    const worker = (...args: string[]) => invoke(state.worker, name, "execute alpha 1", args);
    const before = socket.calls.length;
    const opening = missing ? undefined : await worker();
    if (opening) {
      expect(opening).toContain("Verified placement and enrollment.");
      expect(socket.calls.slice(before)).not.toContain("thread/loaded/list");
      const originalRead = socket.hooks.native;
      const active = { type: "active", activeFlags: [] };
      const actor = { ...nativeThread(name, state.worker).thread, status: active };
      const peer = { ...nativeThread("sibling", state.worker).thread, status: active };
      socket.hooks.native = (method, params) => {
        if (method !== "thread/list" || params.cwd !== state.worker) return originalRead(method, params);
        return params.cursor ? { data: [peer], nextCursor: null } : { data: [actor], nextCursor: "more" };
      };
      expect(await worker()).toContain("Use normal placement and join");
      socket.hooks.native = originalRead;
      socket.hooks.outside = new Map([["sibling", { thread: { ...peer, cwd: join(state.worker, "src") } }]]);
      await expect(worker("claim", "take", "alpha", "1")).rejects.toThrow("Another active Codex session");
      socket.hooks.outside = undefined;
      expect(readReservations(common)).toEqual([row]);
      const cli = join(cwd, "..", "bin", "codex");
      const saved = readFileSync(cli, "utf8");
      const count = socket.calls.length;
      writeFileSync(cli, "#!/bin/sh\necho discovery-failed >&2\nexit 7\n");
      const checks = await worker("gates", "--name", "after-merge-main", "per-commit");
      expect(checks).toContain("Check merged work");
      expect(checks).toContain("Run project tests");
      expect(await worker("settings")).toContain("Settings");
      expect(await worker("playbooks", "alpha")).toContain("playbook");
      expect(socket.calls).toHaveLength(count);
      await expect(worker("claim", "take", "alpha", "1")).rejects.toThrow("codex app-server daemon version exited 7");
      writeFileSync(cli, saved.replace("#!/bin/sh", '#!/bin/sh\nif [ ! -f "$HOME/retried" ]; then touch "$HOME/retried"; exit 7; fi'));
    }
    state.status = "completed";
    state.report = "Package mismatch before claim";
    const reads = ["pwd; git status --short", "cat ~/.claude/CLAUDE.md",
      "S=/cache/spec-driven/2.95.1/skills/spec; cat $S/native-entry.md",
      "P=/cache/spec-driven/2.95.1; bun $P/skills/spec/tools/codex.ts --assets; git rev-parse HEAD",
      ...(missing ? ["cat docs/specs/alpha/CLAUDE.md"] : [])].map((command, index) => ({
        type: "commandExecution", source: "agent", processId: null, cwd: state.worker,
        id: name + index, status: "completed", exitCode: 0, command: "/bin/zsh -lc '" + command + "'",
        aggregatedOutput: "combined output with unrelated reads",
      }));
    state.actions = reads;
    if (missing) {
      const run = readFileSync(file, "utf8");
      expect(parseRunFile(run).launched).toHaveLength(1);
      writeFileSync(file, withLaunched(run, []));
      const records = join(dir, "reservations.json");
      const save = (value: typeof reservation) => writeFileSync(records, JSON.stringify({ schemaVersion: 1,
        workers: [{ state: "outcome-unknown", reservation: value }] }));
      const legacy = structuredClone(reservation);
      delete legacy.checkout!.bootstrap;
      save(legacy);
      const before = readFileSync(records, "utf8");
      await tick();
      expect(readFileSync(records, "utf8")).toBe(before);
      expect(parseRunFile(readFileSync(file, "utf8")).launched).toBeEmpty();
      expect(frames).toHaveLength(sent);
      save(reservation);
    }
    const held = readReservations(common);
    const records = join(dir, "reservations.json");
    const bytes = readFileSync(records, "utf8");
    const legacy = structuredClone(held);
    if (!legacy?.[0]) throw Error("missing original reservation");
    delete reservationOf(legacy[0]).checkout!.admission;
    writeFileSync(records, JSON.stringify({ schemaVersion: 1, workers: legacy }));
    await tick();
    expect(readReservations(common)).toEqual(legacy);
    expect(frames).toHaveLength(sent);
    writeFileSync(records, bytes);
    state.actions = [...reads, { type: "fileChange", id: "edit", status: "completed" }];
    await tick();
    expect(readReservations(common)).toEqual(held);
    state.actions = reads;
    const original = state.input![0].text;
    state.input![0].text += "\nDifferent instruction";
    await tick();
    expect(readReservations(common)).toEqual(held);
    state.input![0].text = original;
    if (opening) {
      const check = () => invoke(cwd, "controller", "oversee-crew alpha", ["crew", "check", "codex-" + name]);
      expect(await check()).toContain("stopped before claim");
      state.actions = [{ type: "userMessage", id: "steer", content: [{ type: "text", text: "Please stop." }] }, ...reads];
      expect(await check()).toContain("follow-up instructions");
      await tick();
      expect(readReservations(common)).toEqual(held);
      expect(frames).toHaveLength(sent);
      state.actions = reads;
      recordPickup(reservation, "entered");
      expect(await check()).toContain("no published work");
      state.actions = [
        { ...reads[0], exitCode: 1, status: "failed", aggregatedOutput: "native entry: configured Codex daemon endpoint unavailable\n" },
        { ...reads[1], aggregatedOutput: opening },
      ];
      const claim = attemptFile(reservation) + ".claim";
      writeFileSync(claim, "prior claim");
      expect(await check()).toContain("no published work");
      unlinkSync(claim);
    }
    if (missing) expect(await tick()).toContain("Confirmed original launch");
    expect(await tick()).toContain("stopped before claim");
    expect(readReservations(common)).toEqual([]);
    expect(parseRunFile(readFileSync(file, "utf8")).launched).toBeEmpty();
    expect(frames).toHaveLength(sent);
  }
}
