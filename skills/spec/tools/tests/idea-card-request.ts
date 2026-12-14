import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { hostname } from "node:os";
import { basename, join } from "node:path";
import { cardDocPath, sourceDocPath } from "../cards/paths";
import { gitAt } from "../core/git";
import { validateRecordDoc } from "../plan/kinds";
import { gitRecordPort } from "../record/ref";
import { writeRecord } from "../record/write";
import { runCoordinationRequest } from "../runtime/codex/coordination-request";
import { sessionDocPath } from "../sessions/session-doc";
import type { boardCommands } from "./board-command-fixture";
import { sessionDoc } from "./record-factories";

type Fixture = ReturnType<typeof boardCommands>;
const quote = "  Keep both  discounts.\r\nShow zero.  ";
const args = ["card", "add", "Discounts", "--quote", quote, "--commitment", "idea"];

function singleTurn(f: Fixture) {
  const { capture } = f.readers.board;
  const stages: string[] = [];
  f.readers.board.capture = async (input, stage) => {
    stages.push(stage);
    assert.equal(stage, "question");
    const request = f.turn.request;
    const bound = await capture(input, stage);
    if (!bound.ok) return bound;
    const { refresh } = bound.value;
    return { ok: true, value: { ...bound.value, matchesRequest: text => request === text,
      async refresh(signal) {
        if (request !== f.turn.request) return { ok: false, reason: "changed request" };
        return refresh(signal);
      },
    } };
  };
  return stages;
}

export async function ideaCardRequest(f: Fixture) {
  const stages = singleTurn(f);
  const actor = { ref: f.own, host: hostname() };
  const port = gitRecordPort(gitAt(f.cwd, f.runner));
  assert(port);
  const stamp = sessionDoc({ ...actor, tree: basename(f.cwd), branch: "main", who: "spec-tests", spec: "alpha", planVersion: 1 });
  f.turn.request = "idea " + quote;
  const run = () => runCoordinationRequest(args, f.readers);
  assert(!(await run()).ok);
  const seed = await writeRecord(port, () => ({ ops: [
    { op: "create", path: sessionDocPath(f.own), doc: stamp },
  ] }), { validate: validateRecordDoc });
  assert.equal(seed.kind, "landed");
  f.sends.length = 0;
  f.fault.at = 1;
  f.fault.lost = true;
  assert(!(await run()).ok);
  assert.equal(f.sends.length, 1);
  const result = await run();
  assert(result.ok && result.value.kind === "landed", JSON.stringify(result));
  assert.equal(result.value.sha, f.tip());
  assert.equal(f.remote("rev-parse", f.tip() + "^"), seed.tip);
  const doc = (path: string) => JSON.parse(f.remote("show", f.tip() + ":" + path));
  const origin = doc(sourceDocPath("c1", "a"));
  assert.partialDeepStrictEqual(origin, { card: "c1", role: "origin", app: "codex", quote, actor,
    ref: "session " + f.own.id + " turn " + f.turn.id });
  assert.deepEqual(doc(cardDocPath("c1")), { id: "c1", title: "Discounts", status: "open", commitment: "idea",
    tags: [], coveredBy: [], createdAt: origin.occurredAt });
  assert.deepEqual(f.remote("diff", "--name-only", seed.tip, f.tip()).split("\n"),
    [sessionDocPath(f.own), cardDocPath("c1"), sourceDocPath("c1", "a")].sort());
  assert(!(await runCoordinationRequest(args.with(2, "Changed"), f.readers)).ok);
  await prepAndConflicts(f);
  assert(stages.every(stage => stage === "question"));
  assert.equal(f.sends.length, 2);
  assert.deepEqual(f.queue(), []);
  assert(!existsSync(join(f.cwd, "docs/specs/_backlog")));
}

async function prepAndConflicts(f: Fixture) {
  const tip = f.tip();
  const prep = ["card", "prep", "c1", "--brief", "# Product brief", "--at-tip", tip];
  const run = (command: string[]) => runCoordinationRequest(command, f.readers);
  assert(!(await run(prep)).ok);
  Object.assign(f.turn, { id: crypto.randomUUID(), request: "prep c1" });
  assert(!(await run(prep.with(6, "a".repeat(40)))).ok);
  const result = await run(prep);
  assert(result.ok && result.value.kind === "idea-brief", JSON.stringify(result));
  assert.equal(result.value.brief, "# Product brief\n\n## Original idea\n\n" + quote + "\n");
  assert.equal(result.value.origin.quote, quote);
  assert.equal(f.tip(), tip);
  for (const words of [quote.trim(), "drop c1", "that"]) {
    Object.assign(f.turn, { id: crypto.randomUUID(), request: "idea " + words });
    assert(!(await run(args.with(2, "New title").with(4, words))).ok);
  }
  assert.equal(f.sends.length, 1);
  const other = args.with(2, "History").with(4, "Show cart history");
  Object.assign(f.turn, { id: crypto.randomUUID(), request: "idea " + other[4] });
  f.fault.at = 2;
  f.fault.lost = false;
  assert(!(await run(other)).ok);
  assert(!(await run(other)).ok);
  assert.equal(f.tip(), tip);
}
