import { copyFileSync, mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { CleanupHost, Mode } from "./fixtures/codex-lifecycle/worker-cleanup";
import { cleanupPass } from "./fixtures/codex-lifecycle/worker-pass";
import { execution } from "./supervised-worker-fixture";
import type { Tree } from "./tree";
import { processTree } from "./worker-process-fixture";
import { receiptFixture } from "./worker-receipt-fixture";

type Item = Record<string, unknown>;

export function cleanupFixture(tree: Tree, mode: Mode, real?: Parameters<typeof receiptFixture>[1]) {
  const f = receiptFixture(tree, real);
  const { state, controller, seed } = f;
  const origin = join(realpathSync.native(seed.root), "origin.git");
  if (!real) {
    seed.root = realpathSync.native(seed.root);
    controller.installation.root = join(seed.root, "catalog/plugins/cache/private");
    controller.executionPath = controller.installation.skill = join(controller.installation.root, "skills/spec/SKILL.md");
    controller.originUrl = f.choice.assignment.base.url = origin;
    mkdirSync(origin);
    writeFileSync(join(origin, "spec-driven-worker-trial"), seed.generation);
  }
  const script = join(origin, "process-tree.ts");
  copyFileSync(join(import.meta.dir, "fixtures/codex-lifecycle/short-process-tree.ts"), script);
  state.request = "private worker cleanup " + mode + " alpha 1";
  const sample = (key: string) => processTree(key, mode, process.execPath, script);
  let processes = sample("unstarted");
  const hooks = {
    start: (_item: Item, _tree: typeof processes) => {},
    terminal: (_rows: Item[]) => {},
    end: (_item: Item, _tree: typeof processes, _disconnect: () => void) => {},
  };
  const host: CleanupHost = {
    ...f.host, supervisor: structuredClone(processes.ancestor),
    runner: { run: (argv, options) => argv[0] === "ps" ? processes.runner.run(argv) : f.host.runner.run(argv, options) },
    async connectTrial(observe, disconnected) {
      const opened = await f.host.connect();
      if (!opened.ok) return opened;
      const { start, read, close } = opened.value;
      let finish: (() => void) | undefined;
      const rows: Item[] = [];
      let closed = false;
      return { ok: true, value: {
        async start(call, signal) {
          const result = await start(call, signal);
          if (call.method !== "turn/start") return result;
          const worker = f.saved();
          if (worker?.state !== "outcome-unknown" || !worker.session) throw Error("unreserved worker");
          const { reservation, session } = worker;
          processes = sample(reservation.launchKey);
          const { command, trial } = processes;
          const event = execution({ session, reservation, turn: f.ack.id }, command, trial.processId);
          hooks.start(event.start, processes);
          for (const marker of trial.markers)
            writeFileSync(join(origin, "pid-" + marker.depth + ".json"), JSON.stringify(marker), { flag: "wx" });
          observe(event.frame("item/started", event.start));
          if (mode === "yielded") rows.push({ processId: trial.processId, itemId: event.start.id, cwd: reservation.cwd,
            command, osPid: null, cpuPercent: null, rssKb: null });
          hooks.terminal(rows);
          finish = () => {
            if (closed) return;
            const end = { ...event.start, status: "completed", exitCode: 0, aggregatedOutput: "", durationMs: 4030 };
            processes.listing.stdout = processes.parent;
            observe(event.frame("item/completed", end));
            f.native.state.actions.unshift(end);
            hooks.end(end, processes, disconnected);
          };
          return result;
        },
        async read(call, signal) {
          const result = await read(call, signal);
          if (call.method === "thread/backgroundTerminals/list" && finish) {
            setImmediate(finish);
            finish = undefined;
            return { ok: true, value: { data: rows, nextCursor: null } };
          }
          return result;
        },
        close() { closed = true; close(); },
      } };
    },
  };
  async function approve() {
    const result = await cleanupPass(seed, "question", mode, host);
    if (!result.ok || result.value.kind !== "question") throw Error(result.ok ? "missing cleanup question" : result.reason);
    state.question = result.value.question;
    state.answer = "Yes, run one " + mode + " cleanup fixture";
    controller.selectionId = "cleanup approval";
  }
  const reply = () => cleanupPass(seed, "reply", mode, host);
  return { ...f, host, hooks, script, approve, receiptReply: f.reply, reply, processes: () => processes };
}
