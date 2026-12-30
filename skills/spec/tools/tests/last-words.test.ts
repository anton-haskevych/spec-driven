import { expect, test } from "bun:test";
import { handOver, type EndPorts } from "../crew/actions/deliver-cloud";
import type { LastWords } from "../crew/rules/cloud-run";
import type { Worker } from "../crew/rules/crews";

// A cloud worker that ends leaves a note on its phase. The process that writes it can die between any two steps.

const TIP = "abcdef1234567890", branch = "cloud/alpha-2-1a2b3c4d";
const worker: Worker = { id: "1a2b3c4d-0", project: "p", host: "claude", kind: "execute", spec: "alpha", target: "2", title: "alpha execute 2", madeAt: 0, state: "started", session: "cloud-1a2b3c4d", cloud: { branch, base: "0".repeat(16) } };

const unasked = () => { throw Error("not at the end of a worker that is stopped"); };

function phase(before?: string) {
  let note = before, version = 1, stays: string | undefined = "1 saved change is not on the board yet";
  const written: LastWords[] = [], told: string[] = [];
  const ports: EndPorts = { passGates: unasked, askApproval: unasked, deliver: unasked, now: () => 0, measure: async () => ({}), leaveQuestion: () => "It asked twice",
    noteNow: () => ({ ...(note !== undefined && { text: note }), basedOn: { note: `v${version}`, tip: "t1" } }),
    note: async (_, words) => { written.push(words); if (words.basedOn?.note === `v${version}`) { note = words.text; version++; } return undefined; },
    sendSaved: async () => stays, tellDisplaced: () => void told.push("told") };
  const step = async (row: Worker) => { const answer = await handOver(ports, row, { why: "stopped", tip: TIP, words: "half of it" }, () => true); return answer.kind === "next" ? answer.row! : row; };
  return { step, written, told, sent: () => stays = undefined, replace: (text: string) => { note = text; version++; }, note: () => note };
}

test("a process that dies after it wrote the note never writes it over the one of a successor", async () => {
  const at = phase("Its last commits did not fit on the phase's branch. They are on origin/cloud/alpha-2-older, up to 1111111."), saved = await at.step(worker);
  expect(at.written).toEqual([]);
  await at.step(saved);
  expect(at.note()).toContain("half of it\n\nIt asked twice\n\nIts last commits");
  expect(at.note()).toContain("origin/cloud/alpha-2-older");
  at.replace("The successor's");
  // Its row never got as far.
  await at.step(saved);
  expect([at.note(), at.written[1]]).toEqual(["The successor's", at.written[0]]);
});

test("a sentence resembling an old handoff cannot report commits left on another branch", async () => {
  const at = phase("Its last commits did not fit the original plan.");
  await at.step(await at.step(worker));
  expect(at.note()).not.toContain("original plan");
  expect(at.note()).toContain("origin/" + branch);
});

test("as long as something waits for the network it writes nothing again, and then it ends and says what was displaced", async () => {
  const at = phase();
  let row = await at.step(await at.step(worker));
  for (let tick = 0; tick < 3; tick++) row = await at.step(row);
  expect([at.written.length, row.state, at.told, at.note()?.split(`origin/${branch}`).length]).toEqual([1, "started", [], 2]);
  at.sent();
  expect(await at.step(row)).toMatchObject({ state: "ended", closing: { stoodDown: true }, cloud: { stayed: TIP } });
  expect(at.told).toEqual(["told"]);
});
