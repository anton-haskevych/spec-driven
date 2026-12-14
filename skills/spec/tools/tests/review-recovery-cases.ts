import { expect } from "bun:test";
import { existsSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { cycleHost } from "./author-review-cycle-host";
import type { WorkingCopy } from "./git-repo";

type Host = ReturnType<typeof cycleHost>;
type Refuse = () => Promise<void>;

export async function rejectOutOfOrder(f: Host, refuse: Refuse) {
  const items = f.turns.get(f.reviewer.env.CODEX_THREAD_ID)![0]!.items;
  const start = items.findIndex(item => item.agentPath === "/root/principal_engineer");
  const end = items.findIndex(item => item.agentPath === "/root/council_4" && item.kind === "completed");
  expect(start).toBeGreaterThan(end);
  const [early] = items.splice(start, 1);
  items.splice(end, 0, early!);
  try { await refuse(); }
  finally { items.splice(end, 1); items.splice(start, 0, early!); }

  const specialist = f.turns.get("child-principal_engineer")![0]!;
  const original = specialist.items;
  const output = String(original[1]!.aggregatedOutput);
  const text = output.slice(output.indexOf("\n") + 1);
  specialist.items = [{ type: "userMessage", id: "input", content: [{ type: "text", text }] }, original.at(-1)!];
  try { await refuse(); }
  finally { specialist.items = original; }
}

export async function rejectChangedReport(f: Host, seat: string, refuse: Refuse) {
  const report = f.turns.get("child-" + seat)![0]!.items.at(-1)!;
  const saved = report.text;
  report.text = "Different advice under the same id and turn.\n" + saved;
  try { await refuse(); }
  finally { report.text = saved; }
}

export async function checkLostFinish(pilot: WorkingCopy, file: string, f: Host, refuse: Refuse) {
  const reservation = readFileSync(file, "utf8");
  const sha = pilot.git("rev-parse", "HEAD");
  const parent = pilot.git("rev-parse", "HEAD^");
  const proof = readdirSync(dirname(file)).filter(name => name.endsWith(".findings"));
  expect(proof).toHaveLength(1);
  const path = join(dirname(file), proof[0]!);
  const lock = file + ".writer";
  expect(existsSync(lock)).toBeFalse();
  writeFileSync(lock, "uncertain", { flag: "wx" });
  try { await refuse(); expect(readFileSync(lock, "utf8")).toBe("uncertain"); }
  finally { unlinkSync(lock); }
  renameSync(path, path + ".held");
  try { await refuse(); }
  finally { renameSync(path + ".held", path); }
  const other = pilot.git("commit-tree", "HEAD^{tree}", "-p", parent, "-m", "Same findings, different child");
  pilot.git("update-ref", "HEAD", other, sha);
  try { await refuse(); expect(pilot.git("rev-parse", "HEAD")).toBe(other); }
  finally { pilot.git("update-ref", "HEAD", sha, other); }
  await rejectChangedReport(f, "council_1", refuse);
  expect(readFileSync(file, "utf8")).toBe(reservation);
  expect(pilot.git("rev-parse", "HEAD")).toBe(sha);
  expect(pilot.git("status", "--porcelain")).toBe("");
  return sha;
}
