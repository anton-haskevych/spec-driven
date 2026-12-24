import { expect, test } from "bun:test";
import type { CloudReport } from "../crew/rules/cloud-report";
import { nextCloudStep, whoHears, type CloudSeen } from "../crew/rules/cloud-step";
import type { CloudRun } from "../crew/rules/cloud-run";
import type { Worker } from "../crew/rules/crews";

const NOW = 1000;
const row = (cloud: Partial<CloudRun>, state: Worker["state"] = "started"): Worker =>
  ({ id: "1a2b3c4d", project: "crm", host: "claude", kind: "execute", spec: "alpha", target: "2", title: "alpha execute 2", madeAt: 0, state, cloud: { branch: "cloud/alpha-2-1a2b3c4d", base: "b", ...cloud } });
const seen = ({ tasks = [], unsaid = [], ...more }: Partial<Omit<CloudSeen, "report">> & Partial<CloudReport> = {}): CloudSeen =>
  ({ tip: "t", open: new Set(["2.1"]), unsaid, report: { tasks, state: { kind: "working" }, acknowledged: 0, problems: [], ...more }, ...more });

const done = { state: { kind: "done", checks: "passed", sha: "t" } } as const, named = { tasks: [{ id: "2.1", sha: "a" }] }, due = { leaves: { by: NOW, why: "stopped" as const } };
const rows: [string, Worker, CloudSeen, string | undefined][] = [
  ["nothing was pushed", row({}), seen({ tip: "b" }), undefined],
  ["nothing was pushed, and it is to end", row(due), seen({ tip: "b" }), "hand over"],
  ["a new commit goes home before it is delivered", row({ carried: "s" }), seen({ ...done, open: new Set() }), "land"],
  ["the board lost a tick", row({ carried: "t" }), seen(named), "land"],
  ["a commit that came back is not tried again", row({ carried: "s", returned: [{ about: "moved", tip: "t" }] }), seen({ ...named, ...done }), undefined],
  ["it came back, and the worker is to end", row({ ...due, returned: [{ about: "moved", tip: "t" }] }), seen(named), "hand over"],
  ["done", row({ carried: "t" }), seen({ ...done, open: new Set(), unsaid: ["a note nobody reads"] }), "deliver"],
  ["a note came back, and that holds nothing up", row({ carried: "t", returned: [{ about: "notes", tip: "t" }] }), seen({ ...done, open: new Set() }), "deliver"],
  ["done, while it is to end", row({ ...due, carried: "t" }), seen({ ...done, open: new Set() }), "deliver"],
  ["the last push counts until then", row({ leaves: { by: NOW + 1, why: "stopped" }, carried: "t" }), seen(), undefined],
  ["done too early", row({ carried: "t" }), seen({ unsaid: ["done, but"], doneTooEarly: true }), "turn back"],
  ["it left, whatever it pushed since", row({}, "ended"), seen(done), undefined],
];
test.each(rows)("%s", (_, worker, given, step) => expect(nextCloudStep(worker, given, NOW)?.kind).toBe(step as never));

test("a person hears what the worker was told once at another commit, except what it settles by itself", () => {
  const back = (about: "conflict" | "moved", tip: string) => ({ about, tip }), run = { branch: "", returned: [back("conflict", "s"), back("moved", "s")] };
  expect([whoHears(run, back("conflict", "t")), whoHears(run, back("moved", "t")), whoHears({ branch: "" }, back("conflict", "t"))]).toEqual(["person", "worker", "worker"]);
  expect(whoHears({ ...run, leaves: { by: NOW, why: "stopped" } }, back("conflict", "t"))).toBe("nobody");
});
