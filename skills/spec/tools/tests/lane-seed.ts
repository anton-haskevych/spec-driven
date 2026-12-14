import { expect } from "bun:test";
import { gitAt } from "../core/git";
import type { Result } from "../core/result";
import type { Runner } from "../core/run";
import { GATES_FILE } from "../playbook/gates";
import type { LaneRequest } from "../publish/managed-lane";
import { SETTINGS_FILE } from "../playbook/settings";
import { serializeDoc } from "../record/document";
import { RECORD_LAYOUT } from "../record/layout";
import { gitRecordPort } from "../record/ref";
import { joinedDocs, phaseDoc, task } from "./record-factories";
import { joinedFiles, type Writable } from "./tree";

interface Fixture extends Writable {
  dir: string;
  git(...args: string[]): string;
  commitAll(subject: string): void;
}

export function laneValue<T>(result: Result<T>): T {
  if (!result.ok) throw Error(result.reason);
  return result.value;
}

export function seedLane(repo: Fixture, deps: { runner: Runner }, spec: string, docs: LaneRequest["docs"], done = false) {
  const phases = [phaseDoc({ pr: "A", tasks: [task({ done })] }), phaseDoc({ id: "2", pr: "A" }), phaseDoc({ id: "3", pr: "B" })];
  repo.git("fetch", "-q", "origin");
  repo.git("checkout", "-q", "-b", "setup-" + spec, "refs/remotes/origin/main");
  repo.write(SETTINGS_FILE, "---\ndocs: " + docs + "\nboard:\n  record: on\ngates:\n  per-commit: unit\n  after-merge-main: full\n---\n");
  repo.write(GATES_FILE, "## unit\n- [ ] Check lane file\n- [ ] Check patch\n## full\n- [ ] Check history\n");
  joinedFiles(repo, phases, spec);
  repo.commitAll("enable joined plan");
  const cutFrom = repo.git("rev-parse", "HEAD");
  const specBranch = "feat/" + spec;
  const branch = specBranch + "-pr-a";
  repo.git("push", "-q", "origin", "HEAD:refs/heads/main", "HEAD:refs/heads/" + specBranch);
  repo.git("checkout", "-q", "-b", branch);
  repo.write("src/" + spec + ".ts", "work\n");
  if (docs === "main") repo.write("docs/specs/" + spec + "/technical.md", "lane docs\n");
  repo.commitAll("phase work");
  const record = gitRecordPort(gitAt(repo.dir, deps.runner));
  const tip = record?.fetchTip();
  if (!record || !tip || (tip.kind !== "at" && tip.kind !== "absent")) throw Error("missing record");
  const data = joinedDocs(spec, phases, { layout: RECORD_LAYOUT, specBranch: { cutFrom, shipAlone: ["B"] } });
  const files = Object.entries(data).map(([path, doc]) => ({ path, text: serializeDoc(doc) }));
  const recordHead = laneValue(record.commit(tip, files, "join"));
  expect(record.push(recordHead, tip).kind).toBe("pushed");
  return { branch, specBranch, recordHead, cutFrom };
}

export function laneCommands(spec: string) {
  return new Map([
    ["Check lane file", ["git", "cat-file", "-e", "HEAD:src/" + spec + ".ts"]],
    ["Check patch", ["git", "diff", "--check", "HEAD^", "HEAD"]],
    ["Check history", ["git", "merge-base", "--is-ancestor", "HEAD^", "HEAD"]],
  ]);
}
