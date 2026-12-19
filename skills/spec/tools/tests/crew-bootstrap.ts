import { expect } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseRunFile, withLaunched } from "../crew/run-state";
import { readReservations } from "../crew/machine-participants";
import { rotateWorker, type joinedSocket } from "./crew-joined-socket";

type Socket = ReturnType<typeof joinedSocket>;

export async function bootstrapStops(socket: Socket, cwd: string,
  invoke: (dir: string, id: string, request: string, args: string[]) => Promise<string>) {
  const common = join(cwd, ".git");
  const dir = join(common, "spec-board", "crew");
  const file = join(dir, "run-alpha.md");
  const tick = (launch = false) => invoke(cwd, "controller", "oversee-crew alpha",
    ["crew", "tick", "--spec", "alpha", ...(!launch ? ["--no-launch"] : [])]);
  const { state, frames } = socket;
  const root = "/cache/spec-driven/2.95.1";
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
    state.status = "completed";
    state.report = "Package mismatch before claim";
    const audit = { type: "commandExecution", source: "agent", processId: null, cwd: state.worker,
      id: "assets", status: "completed", exitCode: 0, command: "bun " + root + "/skills/spec/tools/codex.ts --assets",
      aggregatedOutput: JSON.stringify({ root, version: "2.95.1", revision: "sha256:" + "f".repeat(64) }) };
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
      state.actions = [audit];
      await tick();
      expect(readFileSync(records, "utf8")).toBe(before);
      expect(parseRunFile(readFileSync(file, "utf8")).launched).toBeEmpty();
      expect(frames).toHaveLength(sent);
      save(reservation);
    }
    const held = readReservations(common);
    state.actions = [];
    await tick();
    expect(readReservations(common)).toEqual(held);
    expect(frames).toHaveLength(sent);
    state.actions = [audit, { type: "fileChange", id: "edit", status: "completed" }];
    await tick();
    expect(readReservations(common)).toEqual(held);
    state.actions = [audit];
    const original = state.input![0].text;
    state.input![0].text += "\nDifferent instruction";
    await tick();
    expect(readReservations(common)).toEqual(held);
    state.input![0].text = original;
    if (missing) expect(await tick()).toContain("Confirmed original launch");
    expect(await tick()).toContain("stopped before claim");
    expect(readReservations(common)).toEqual([]);
    expect(parseRunFile(readFileSync(file, "utf8")).launched).toBeEmpty();
    expect(frames).toHaveLength(sent);
  }
}
