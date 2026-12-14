import { join } from "node:path";
import { createExclusive } from "../../claims/atomic-file";
import { fullCommit } from "../../core/commit";
import { readWritablePlan } from "../../plan/state-source";
import { gitRecordPort } from "../../record/ref";
import { openRecordView, type RecordView } from "../../record/view";
import { treeFolder } from "../../sessions/facts";
import { readSessionDoc, sameActor, sessionDocPath } from "../../sessions/session-doc";
import { readEntry } from "../codex/managed-entry-intent";
import type { activePlanWriter } from "./active-plan-writer";

type Writer = NonNullable<Awaited<ReturnType<typeof activePlanWriter>>>;
type Source = { spec: string; transcript: string[] };

function stamp(writer: Writer, source: Source, view: RecordView) {
  if (view.tip.kind !== "at") return;
  const { caller: { selectionId, ...caller }, git, generation, pin } = writer;
  const { holder } = writer.bind({ spent: () => false, granted: async () => false }).scope;
  const { spec } = source;
  const path = sessionDocPath(caller.ref);
  const doc = readSessionDoc(view.doc(path)).doc;
  const version = view.version(path);
  const plan = readWritablePlan(view, spec);
  if (!version || !doc || doc.mode !== "execute" || doc.title || doc.spec !== spec || !plan || doc.planVersion !== plan.spec.planVersion
    || doc.who !== holder.user || !sameActor(doc, { ref: caller.ref, host: holder.host })
    || doc.tree !== treeFolder(git, caller.cwd) || "refs/heads/" + doc.branch !== pin.branch) return;
  const last = git.out(["--no-replace-objects", "--literal-pathspecs", "log", "-1", "--format=%H", view.tip.sha, "--", path]);
  if (!last.ok || !fullCommit(last.value)) return;
  const sha = last.value;
  const file = join(caller.common, "spec-driven-claude-registration-" + sha + ".json");
  const text = JSON.stringify([caller, pin, holder, generation, spec, source.transcript, sha, version]);
  const digest = Bun.CryptoHasher.hash("sha256", text, "hex");
  return { file, digest, version, sha, planVersion: plan.spec.planVersion };
}

export function joinedStamp(writer: Writer, source: Source, view: RecordView) {
  const saved = stamp(writer, source, view);
  if (saved && readEntry(saved.file) === saved.digest) return saved;
}

// Execution and a board join both stamp mode "execute". Only a verified new join starts this chain.
export function rememberJoinedStamp(writer: Writer, input: Source & { prior: string | null; sha: string; joined: boolean; spent(): boolean }) {
  try {
    const { prior, sha, joined } = input;
    const port = gitRecordPort(writer.git);
    if (!port || !fullCommit(sha) || !input.spent()) return;
    const parent = writer.git.out(["--no-replace-objects", "show", "-s", "--format=%P", sha]);
    if (!parent.ok || parent.value !== (prior ?? "")) return;
    const before = openRecordView(port, prior ? { kind: "at", sha: prior } : { kind: "absent" });
    const after = openRecordView(port, { kind: "at", sha });
    if (!before.ok || !after.ok) return;
    if (joined ? before.value.version(sessionDocPath(writer.caller.ref)) : !joinedStamp(writer, input, before.value)) return;
    const current = stamp(writer, input, after.value);
    if (current?.sha === sha && input.spent()) createExclusive(current.file, current.digest, crypto.randomUUID());
  } catch {
    // The board edit already landed. Missing proof keeps the registration open.
  }
}
