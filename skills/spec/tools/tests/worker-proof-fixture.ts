import { expect } from "bun:test";
import { copyFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isRecord } from "../core/frontmatter";
import { parseJson } from "../core/json";
import { proveCrewWorker } from "./support/runtime/codex/crew-worker";
import { WorkerProcessReceipt } from "./support/runtime/codex/worker-processes";
import { GENERATION } from "../runtime/writer-contract";
import type { workerPassFixture } from "./crew-worker-lifecycle-fixture";
import { assignedHistory, execution } from "./supervised-worker-fixture";

type Host = Parameters<typeof proveCrewWorker>[0];
type Pass = ReturnType<typeof workerPassFixture>;

export async function checkWorkerProof(f: Pass, origin: string) {
  const root = realpathSync.native(origin);
  const grant = join(root, "spec-driven-worker-trial");
  const script = join(root, "process-tree.ts");
  const writerGeneration = crypto.randomUUID();
  const supervisor = WorkerProcessReceipt.self();
  if (!supervisor) throw Error("missing test supervisor");
  const trial = { writerGeneration, supervisor };
  const cwd = f.choice.assignment.path;
  let exit: Promise<number> | undefined;
  let opens = 0;
  let closes = 0;
  const host: Host = {
    request: f.request, authority: f.authority, controller: f.controller, runner: f.input.runner,
    async connect(notify, disconnected) {
      opens++;
      let begin: (() => void) | undefined;
      return { ok: true, value: {
        world: f.world, interrupt: f.transport.interrupt,
        observe(call, signal) {
          // Keep the short process alive across the final Git checks. Its
          // notification still arrives before the controller starts collection.
          if (begin && call.method === "thread/turns/list") {
            begin();
            begin = undefined;
          }
          return f.native.ports.request(call, signal);
        },
        close() { closes++; disconnected?.(); },
        async start(call, signal, accepted, current) {
          const reply = await f.ports.codex.request(call, signal, accepted, current);
          if (call.method !== "turn/start") return reply;
          const data = parseJson(call.input[0].text.split("\n")[1] ?? "");
          if (!notify || exit || !isRecord(data) || typeof data.launchKey !== "string" || !GENERATION.test(data.launchKey)
            || data.cwd !== cwd || call.threadId !== f.session.id) throw Error("unexpected QA turn");
          assignedHistory(f);
          const argv = [process.execPath, script, data.launchKey];
          const { start, frame } = execution({ session: f.session, turn: f.ack.id, reservation: { cwd } }, argv.join(" "), null);
          begin = () => {
            notify(frame("item/started", start));
            const child = Bun.spawn(argv, { cwd, env: { HOME: root }, stdio: ["ignore", "ignore", "inherit"] });
            const began = performance.now();
            exit = child.exited.then(code => {
              const end = { ...start, status: "completed", exitCode: code, durationMs: Math.round(performance.now() - began), aggregatedOutput: "" };
              f.native.state.actions.unshift(structuredClone(end));
              f.native.state.status = "completed";
              notify(frame("item/completed", end));
              return code;
            });
          };
          return reply;
        },
      } };
    },
  };
  const prove = () => proveCrewWorker(host, trial);
  expect((await prove()).ok).toBeFalse();
  writeFileSync(grant, writerGeneration);
  writeFileSync(script, "unverified");
  expect((await prove()).ok).toBeFalse();
  copyFileSync(join(import.meta.dir, "fixtures/codex-lifecycle/short-process-tree.ts"), script);
  expect((await proveCrewWorker(host, { ...trial, writerGeneration: crypto.randomUUID() })).ok).toBeFalse();
  expect((await proveCrewWorker({ ...host, request: { ...host.request, mode: "auto" } }, trial)).ok).toBeFalse();
  expect(opens).toBe(0);
  const answer = f.state.answer;
  f.state.answer = "wrong answer";
  expect((await prove()).ok).toBeFalse();
  expect(f.calls).toBeEmpty();
  expect(opens).toBe(1);
  f.state.answer = answer;
  await Bun.sleep(1050 - Date.now() % 1000);
  const observed = await prove();
  expect(await exit).toBe(0);
  expect(observed).toMatchObject({
    ok: true, value: { capacity: "hold", reason: "missing owned completion evidence" },
    turn: { activity: "completed", children: { foreground: "clear", descendants: "clear", yielded: "clear" } },
  });
  expect(observed).not.toHaveProperty("follow");
  expect(opens).toBe(3);
  expect(closes).toBe(opens);
  expect((await prove()).ok).toBeFalse();
  expect(opens).toBe(3);
  expect(f.calls.filter(c => c.method === "turn/start")).toHaveLength(1);
  expect(f.interrupts).toBeEmpty();
}
