import { afterEach, expect, test } from "bun:test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { showCrew } from "../commands/crew/show-crew";
import { answer, ask } from "../crew/run-notes";
import { codexCloudHost } from "../runtime/codex/cloud-host";
import { inCloud } from "./cloud-in-hub";
import { OWN } from "./crew-tick-fast";
import { valueOf } from "./hub-fixture";

const id = "0194b080-915a-7d57-a528-98717d2de633";
let cleanup: (() => void) | undefined;
afterEach(() => cleanup?.());

async function answering() {
  const f = await inCloud({ session: id, profile: { home: import.meta.dir }, question: { sha: "c1", on: { crew: 1 } } },
    "\x1ec1\x1fWhich?\x1f\x1fSpec-Session: trial\nSpec-State: parked");
  cleanup = f.cleanup;
  mkdirSync(join(f.common, "spec-board"), { recursive: true });
  const run = f.row().run!;
  valueOf(ask(f.crews.hub, OWN, run, { text: "Which?", spec: "alpha", phase: "1" }, f.now()));
  valueOf(answer(f.crews.hub, OWN, run, 1, "Keep both", f.now()));
  valueOf(f.crews.store.change(all => ({ ok: true, value: { ...all, workers: all.workers.map(w => ({ ...w, host: "codex" })) } })));
  const stdout = new TransformStream<Uint8Array, Uint8Array>(), stderr = new TransformStream<Uint8Array, Uint8Array>();
  const out = stdout.writable.getWriter(), err = stderr.writable.getWriter(), bytes = (s: string) => new TextEncoder().encode(s + "\n");
  const messages: string[] = [];
  let interrupts = 0;
  f.deps.env = { ...f.deps.env, CODEX_HOME: "/new" };
  f.deps.hosts["codex-cloud"] = codexCloudHost((argv, text, _cwd, home) => {
    expect(home).toBe(import.meta.dir);
    messages.push(text);
    expect(argv).toEqual(["codex", "exec", "resume", "--cloud", "--json", id, "-"]);
    return { stdout: stdout.readable, stderr: stderr.readable, exited: Promise.resolve(0), interrupt() { interrupts++; }, disconnect() {} };
  });
  const started = f.tick("--no-launch");
  await out.write(bytes(JSON.stringify({ type: "thread.started", thread_id: id }) + '\n{"type":"turn.started"}'));
  await started;
  expect(messages).toEqual([expect.stringMatching(/^Message 1\n[\s\S]*Keep both/)]);
  await err.write(bytes("Error: Cloud thread " + id + " is waiting for approval or user input. Open it in an interactive client to continue."));
  await err.write(bytes(""));
  return { ...f, messages, interrupts: () => interrupts, async resolve() {
    await out.write(bytes('{"type":"turn.completed"}'));
    await out.close();
    await err.close();
  } };
}

test("late approval during a numbered reply wakes the overseer on entry and resolution without a push", async () => {
  const f = await answering();
  expect(f.row().cloud?.waitingFor).toContain(id);
  expect(await f.wait("--timeout", "1m")).toContain("approval");
  const line = await f.tick("--no-launch");
  expect(line.match(/approval or user input/g)).toHaveLength(1);
  expect(line).not.toContain("claude attach");
  expect(await showCrew(f.root, ["--spec", "alpha"], f.crews, f.deps)).toContain("approval");
  f.later(61);
  f.round();
  await f.pass();
  expect(f.row().message?.number).toBe(1);
  expect(f.heard()?.news).toBeUndefined();
  await f.resolve();
  await f.pass();
  await f.pass();
  expect(f.heard()?.news).toBeTrue();
  expect(await f.wait("--timeout", "1m")).toContain("crew tick");
  await f.tick("--no-launch");
  expect(f.heard()?.news).toBeUndefined();
  expect(f.messages).toHaveLength(1);
  expect(f.row().cloud?.waitingFor).toBeUndefined();
  expect(f.row().message?.number).toBe(1);
  expect(f.told).toEqual([]);
});

test("silence after an answer wakes once per quiet spell without repeating the turn or giving up the claim", async () => {
  const f = await answering();
  await f.resolve();
  const claims = () => f.crews.store.read().claims;
  const held = claims();
  expect(held).toHaveLength(1);
  f.later(21);
  f.round();
  await f.pass();
  expect(f.heard()?.news).toBeTrue();
  const notice = await f.tick("--no-launch");
  expect(notice).toContain("may need you");
  expect(notice).toContain("codex://threads/" + id + "?hostId=durable");
  f.later(90);
  f.round();
  await f.pass();
  expect(f.heard()?.news).toBeUndefined();
  expect(await f.tick("--no-launch")).not.toContain("may need you");
  expect(f.row().message?.number).toBe(1);
  expect(f.messages).toHaveLength(1);
  f.origin.tip = "c2";
  f.origin.log += "\x1ec2\x1fWorking\x1f\x1fSpec-Ack: 1";
  f.round();
  expect(await f.tick("--no-launch")).not.toContain("may need you");
  expect(f.row().message).toBeUndefined();
  f.later(21);
  f.round();
  await f.pass();
  expect(f.heard()?.news).toBeTrue();
  f.origin.tip = "c3";
  f.origin.log += "\x1ec3\x1fProgress\x1f\x1f";
  f.round();
  expect(await f.tick("--no-launch")).not.toContain("may need you");
  f.later(21);
  f.round();
  expect(await f.tick("--no-launch")).toContain("may need you");
  expect(f.row().state).toBe("started");
  expect(claims()).toEqual(held);
});

test("return interrupts only the attached answer turn and preserves the deadline and unconfirmed answer", async () => {
  const f = await answering();
  await f.giveUp();
  const deadline = f.row().cloud?.leaves?.by;
  f.later(1);
  await f.giveUp();
  expect(f.interrupts()).toBe(1);
  expect(f.row().cloud?.leaves?.by).toBe(deadline);
  expect(f.row().cloud?.leaves?.remoteEnded).toBeUndefined();
  f.later(5);
  await f.tick("--no-launch");
  expect(f.row().cloud?.lastWords?.text).toContain("Keep both");
  expect(f.messages).toHaveLength(1);
  await f.resolve();
});
