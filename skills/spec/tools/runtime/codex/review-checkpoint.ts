import { basename, dirname, join } from "node:path";
import { lstatSync, readdirSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { createExclusive } from "../../claims/atomic-file";
import { fullCommit } from "../../core/commit";
import type { Runner } from "../../core/run";
import { readProofFile } from "./launch-witness";
import { pinCheckout, type Pickup } from "./pickup-state";
import { committedReview, type ReviewRecord } from "./review-commit";
import type { Assignment, Task } from "./review-entry-native";
import { requireEvidence } from "./review-history";

function digest(value: unknown) {
  return Bun.CryptoHasher.hash("sha256", JSON.stringify(value), "hex");
}

// The route pin binds the reserved roots, project, package, arguments and installer socket.
// Only digests live beside the pickup. Native histories remain the source of every report.
export class ReviewCheckpoint {
  private readonly prefix: string;
  private readonly records = new Map<string, string>();

  constructor(private readonly file: string, pin: string) {
    this.prefix = file + ".panel-" + digest(pin);
  }

  private remember(key: string, value: string, create: boolean) {
    const path = this.prefix + "." + key;
    if (create && !lstatSync(path, { throwIfNoEntry: false })) createExclusive(path, value, crypto.randomUUID());
    requireEvidence(readProofFile(path) === value);
    this.records.set(path, value);
  }

  current() {
    return Array.from(this.records).every(([path, value]) => readProofFile(path) === value);
  }

  issue(task: Task, slots: number[], rows: string[]) {
    requireEvidence(!lstatSync(this.prefix + "." + task.task_name + ".attempt", { throwIfNoEntry: false }));
    this.remember(task.task_name + ".request", digest([task, slots, rows]), true);
  }

  observe(task: Task, slots: number[], rows: string[], assignment: Assignment) {
    const key = task.task_name;
    this.remember(key + ".request", digest([task, slots, rows]), false);
    this.remember(key + ".attempt", digest(task.task_name), true);
    if (!assignment) return;
    const { id, delivery } = assignment;
    requireEvidence(delivery && delivery.seat === key && delivery.prompt === task.message);
    this.remember(key + ".owner", digest([id, delivery.turn, delivery.started, delivery.commandId]), true);
    if (!("gap" in delivery)) this.remember(key + ".report", digest(assignment), true);
  }

  stage(stage: "council" | "specialists", snapshot: unknown, first: boolean) {
    this.remember(stage, digest(snapshot), first);
  }

  questions(stage: "council" | "specialists", questions: string[], asking: boolean) {
    const key = stage + ".questions";
    if (questions.length || lstatSync(this.prefix + "." + key, { throwIfNoEntry: false }))
      this.remember(key, digest(questions), asking);
  }

  answers(rows: string[], writing: boolean) {
    if (rows.length) this.remember("answers", digest(rows), !writing);
  }

  checkout(p: Pickup, runner: Runner, draft?: ReviewRecord) {
    requireEvidence(!lstatSync(this.file + ".writer", { throwIfNoEntry: false }));
    const path = this.prefix + ".findings";
    if (!lstatSync(path, { throwIfNoEntry: false })) {
      requireEvidence(pinCheckout(p, runner).ok);
      return;
    }
    const sha = readProofFile(path)?.split("\n")[0];
    requireEvidence(sha && fullCommit(sha) && draft);
    const record = committedReview(p, runner, sha, "applied");
    requireEvidence(record.ok && isDeepStrictEqual(record.value, draft));
    return sha;
  }

  // Rebuild the evidence set on a fresh read. A missing report or a
  // different local receipt invalidates the handoff even at the same SHA.
  delivery(p: Pickup, sha: string, native: string, create: boolean) {
    const dir = dirname(this.prefix);
    const entries = readdirSync(dir).filter(name => name.startsWith(basename(this.prefix) + ".")
      && name !== basename(this.prefix) + ".delivery").sort();
    const records = entries.map(name => {
      const value = readProofFile(join(dir, name));
      requireEvidence(value);
      return [name, value];
    });
    requireEvidence(readProofFile(this.prefix + ".findings")?.startsWith(sha + "\n"));
    const value = digest([p, sha, records, native]);
    this.remember("delivery", value, create);
    return value;
  }

  private receipt(p: Pickup, sha: string, draft: ReviewRecord, decisions: unknown) {
    const evidence = [...this.records].filter(([path]) => !path.endsWith(".findings") && !path.endsWith(".delivery")).sort(([a], [b]) => a.localeCompare(b));
    const hash = digest([p, sha, draft.path, draft.text, decisions, evidence, ...draft.edits ?? []]);
    return sha + "\n" + hash;
  }

  recordFindings(p: Pickup, sha: string, draft: ReviewRecord, decisions: unknown) {
    this.remember("findings", this.receipt(p, sha, draft, decisions), true);
  }

  verifyFindings(p: Pickup, sha: string, draft: ReviewRecord, decisions: unknown) {
    this.remember("findings", this.receipt(p, sha, draft, decisions), false);
  }
}
