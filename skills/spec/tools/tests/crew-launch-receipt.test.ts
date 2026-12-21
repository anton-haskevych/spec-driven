import { attemptFile } from "../crew/pickup-evidence";
import { existsSync } from "node:fs";
import { expect, test } from "bun:test";
import { realpathSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { crewLaunch } from "../commands/crew/launch";
import { crewTick } from "../commands/crew/tick";
import { readReservations } from "../crew/machine-participants";
import { parseRunFile, transferOwner } from "../crew/run-state";
import { nativeCrew } from "../runtime/codex/native-crew";
import type { ProbeRpc } from "../runtime/codex/probe-rpc";
import { withCrewHost } from "../runtime/crew-host";
import { LOCAL_CODEX } from "../runtime/sessions";
import { boardInputs, specFixture } from "./board-factories";
import { nativeThread } from "./codex-fixture";
import { fastCrewDeps } from "./crew-fake-deps";
import { crewTree, tickPorts } from "./crew-tick-fast";
import { phaseState } from "./factories";

function lostTurn(cwd: string, lane: string) {
  const calls: string[] = [];
  let input: unknown;
  let name: string | undefined;
  const state = { wrong: true, afterName: () => {} };
  const ok = (value: unknown) => ({ ok: true as const, value });
  const page = (...data: unknown[]) => ok({ data, nextCursor: null });
  const rpc: ProbeRpc = { close() {}, async request(method, params) {
    calls.push(method);
    const thread = { ...nativeThread("worker", lane).thread, name, turns: [],
      status: input ? { type: "active", activeFlags: [] } : { type: "idle" } };
    switch (method) {
      case "thread/start": return ok({ cwd: lane, thread });
      case "thread/read": return ok({ thread });
      case "thread/name/set": name = String(params.name); state.afterName(); return ok({});
      case "turn/start": input = params.input; throw Error("lost response");
      case "thread/turns/list": return input ? page({ id: "first", status: "inProgress" }) : page();
      case "thread/items/list": return page({ turnId: "first", item: { type: "userMessage", id: "item",
        content: state.wrong ? JSON.parse(JSON.stringify(input).replace("execute alpha 1", "execute beta 1")) : input } });
      default: throw Error(method);
    }
  }};
  const own = { source: LOCAL_CODEX, id: "controller" };
  const host = () => nativeCrew({ own, cwd, root: "/plugin", revision: "sha256:" + "a".repeat(64), rpc, workers: () => [] });
  return { state, calls, host };
}

test.each([true, false])("native dispatch retains the original root through lost replies and takeover (transfer %s)", async transfer => {
  const tree = crewTree();
  try {
    const cwd = realpathSync(tree.root);
    const common = join(cwd, ".git");
    const lane = join(cwd, "lane");
    const path = tree.run({ overseer: "codex-controller" });
    const f = lostTurn(cwd, lane);
    const branch = { stdout: "feat/alpha" };
    const deps = fastCrewDeps(cwd, { env: { CODEX_THREAD_ID: "controller" },
      machine: { automatic: true, host: "mac", directory: () => join(cwd, "machine") },
      gitAnswers: [
        [["git", "rev-parse", "--path-format=absolute", "--show-toplevel", "--git-common-dir"], { stdout: lane + "\n" + common + "\n" }],
        [["git", "rev-parse", "HEAD"], { stdout: "a".repeat(40) }],
        [["git", "branch", "--show-current"], branch],
      ],
      observeBoard: async () => ({ ok: true, value: boardInputs([specFixture("alpha", { phases: [phaseState()] })],
        { sessions: { ok: true, value: [] } }) }),
      place: async () => ({ ok: true, value: { kind: "found", branch: "feat/alpha", path: lane } }) });
    const rows = () => readReservations(common);
    const launches = () => parseRunFile(readFileSync(path, "utf8")).launched;
    const launch = () => withCrewHost(f.host(), () => crewLaunch(cwd, ["execute", "alpha", "1"], deps));
    const tick = () => withCrewHost(f.host(), () => crewTick(cwd, [], deps, tickPorts({}, []).fake));
    if (transfer) f.state.afterName = () => {
      const moved = transferOwner(readFileSync(path, "utf8"), "codex-new", "mac")!;
      writeFileSync(path, transferOwner(moved, "codex-controller", "mac")!);
    };
    expect(await launch()).toContain("unconfirmed");
    const held = rows();
    expect(held).toMatchObject([{ state: "outcome-unknown", session: { id: "worker" } }]);
    const row = held?.[0];
    if (row?.state !== "outcome-unknown") throw Error("missing original attempt");
    expect(existsSync(attemptFile(row.reservation) + ".unsent")).toBe(transfer);
    if (transfer) {
      expect(f.calls).toContain("thread/name/set");
      expect(f.calls).not.toContain("turn/start");
      expect(launches()).toEqual([]);
      return;
    }
    await tick();
    expect(rows()).toEqual(held);
    expect(launches()).toEqual([]);
    f.state.wrong = false;
    branch.stdout = "feat/other";
    await tick();
    expect(rows()).toEqual(held);
    expect(launches()).toEqual([]);
    branch.stdout = "feat/alpha";
    await tick();
    await tick();
    expect(rows()).toMatchObject([{ state: "owned", handle: { session: { id: "worker" }, turn: "first" } }]);
    expect(launches()).toMatchObject([{ id: "codex-worker", title: "alpha execute 1" }]);
    expect(await launch()).not.toContain("Launched:");
    expect(f.calls.filter(method => method.endsWith("/start"))).toEqual(["thread/start", "turn/start"]);
  } finally { tree.cleanup(); }
});
