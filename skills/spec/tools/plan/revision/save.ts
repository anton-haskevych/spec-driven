import { isDeepStrictEqual } from "node:util";
import { gitAt, type Git } from "../../core/git";
import { recordPortsOf } from "../../sync/write-ports";
import type { RecordPorts } from "../../core/git-seams";
import type { Env } from "../../core/env";
import { isPlainObject } from "../../record/document";
import { gitHistory } from "../../record/git-history";
import { readRecordSnapshot, type RecordView } from "../../record/view";
import { writeRecord } from "../../record/write";
import { stampedBy } from "../../sessions/facts";
import { pushGate } from "../push-gate";
import { validateRecordDoc } from "../kinds";
import { planSourceOf, readPlansAt, type PlanReadDeps } from "../read-plans";
import { pendingView, revisionKey, verify } from "./authority";
import { revisionOps } from "./record-ops";
import { saveRevisionHere } from "./save-here";
import { acceptance, type Receipt } from "./receipt";
import { prepareRevision } from "./preview";
import { checkout, destinationOf } from "../../publish/revision-checkout";
import { publish, reconcile, stage, type Saved } from "../../publish/revision";

type Dependencies = PlanReadDeps & { env?: Env; now: () => Date };
type Preview = Record<string, unknown>;

function documents(git: Git, preview: Preview, key: string, commit?: string) {
  const base = checkout(git), shown = preview.publication;
  if (!isPlainObject(shown) || typeof shown.head !== "string" ||
    (preview.dependencies !== undefined && shown.destination !== base.destination) ||
    shown.branch !== base.branch || shown.remote !== base.remote) throw Error("Checkout changed");
  return reconcile(git, { ...base, head: shown.head }, key, preview.outputs, commit);
}

export async function saveRevision(root: string, spec: string, input: unknown, deps: Dependencies, also: string[]): Promise<Saved> {
  if (!isPlainObject(input)) throw Error("Apply requires the resolved preview");
  const { readiness: _advice, ...preview } = input;
  if (preview.spec !== spec || !isPlainObject(preview.draft)) throw Error("Apply requires the resolved preview");
  const git = gitAt(root, deps.runner);
  if (preview.dependencies !== undefined && preview.destination !== destinationOf(git)) throw Error("Origin changed");
  const ports = recordPortsOf(git, deps);
  const key = revisionKey(preview);
  if (!Array.isArray(preview.sources) || !isDeepStrictEqual(preview.sources.map(s => s?.name), [spec, ...also])) throw Error("Scope changed");
  const names = preview.sources.filter(s => s.source === "board").map(s => String(s.name));
  const prepare = (view?: RecordView) => {
    const plans = view ? planSourceOf({ kind: "read", view, live: true }) : readPlansAt(root, deps, new Date());
    const revision = prepareRevision(root, spec, preview.draft, deps, also, plans, preview.steps ?? []);
    verify(revision, preview);
    return revision;
  };
  const prepareFiles = (revision: ReturnType<typeof prepare>) => {
    const base = revision.preview.publication;
    return base && stage(git, base, revision.files, key, pushGate(root, deps));
  };
  if (!names.length) {
    const status = documents(git, preview, key);
    if (status) return status;
    const docs = prepareFiles(prepare());
    if (!docs) throw Error("Missing document publication");
    const sent = publish(git, docs);
    if (sent.kind === "failed") return unconfirmed(sent.reason);
    return documents(git, preview, key, docs.commit) ?? unconfirmed("file publication unconfirmed");
  }
  if (!ports) throw Error("Missing board origin");
  const history = ports.history ?? gitHistory(git, ports.port);
  if (names.length === also.length + 1) {
    if (preview.steps !== undefined) return saveRevisionHere(root, preview, also, key, history, { ...deps, env: deps.env ?? {}, now: deps.now });
    const earlier = readPlansAt(root, deps, deps.now()).record, found = earlier.kind === "read" && acceptance(ports.port, history, names, key, preview)(earlier.view);
    return found ? { saved: true, line: "plan: already on the board at " + found.tip } : { saved: false, line: "plan: not saved. An older version made this preview. Preview the changes again." };
  }
  const stamp = stampedBy(git, deps.env, root, new Date());
  const result = await saveBoard({ git, ports, prepare, prepareFiles, stamp }, names, preview, key);
  if ("line" in result) return result;
  if (preview.publication) return documents(git, preview, key, result.documents) ?? unconfirmed("document publication unconfirmed");
  return { saved: true, line: "plan: revision confirmed at " + result.tip };
}

const unconfirmed = (reason: string): Saved => ({ saved: false, line: "plan: " + reason });

interface BoardSave {
  git: Git;
  ports: RecordPorts;
  prepare(view: RecordView): ReturnType<typeof prepareRevision>;
  prepareFiles(revision: ReturnType<typeof prepareRevision>): ReturnType<typeof stage> | undefined;
  stamp: ReturnType<typeof stampedBy>;
}

async function saveBoard({ git, ports, prepare, prepareFiles, stamp }: BoardSave, names: string[], preview: Preview, key: string): Promise<Receipt | Saved> {
  const { port, read } = ports;
  const accepted = acceptance(port, ports.history ?? gitHistory(git, port), names, key, preview);
  let saved: Receipt | undefined, docs: ReturnType<typeof stage> | undefined;
  const destination = { ...port, push(commit: string, lease: Parameters<typeof port.push>[1]) {
    if (destinationOf(git) !== preview.destination) throw Error("Origin changed");
    return docs ? publish(git, docs, { commit, lease }) : port.push(commit, lease);
  } };
  const result = await writeRecord(destination, stamp(view => {
    try {
      saved = accepted(view);
      if (saved) return { unchanged: true };
      const revision = prepare(view);
      const pending = read.unsent();
      if (pending.length) prepare(pendingView(view, pending, revision));
      docs ??= prepareFiles(revision);
      const receipt = docs ? key + ":" + docs.commit : key;
      const same = names.find(name => isDeepStrictEqual(revision.before.get(name), revision.after.get(name)));
      if (same) throw Error("No change to " + same);
      return { ops: revisionOps(view, new Map(names.map(name => [name, revision.before.get(name)!])), revision.after, receipt), message: "record: revise " + names.join(", ") };
    } catch (error) { return { refused: "Inputs changed or invalid revision, read again: " + String(error) }; }
  }), { validate: validateRecordDoc, maxOps: 500, snapshot: true });
  if (saved) return saved;
  if (result.kind === "landed") return { tip: result.tip, documents: docs?.commit };
  if (result.kind === "refused" || result.kind === "invalid") return unconfirmed(result.kind === "refused" ? result.reason : result.problems.join(", "));
  if (result.kind === "failed") return unconfirmed(result.reason + ". Keep this preview for reconciliation.");
  if (result.kind === "offline") {
    const tip = port.fetchTip();
    const snapshot = tip.kind === "at" && readRecordSnapshot(port, tip.sha);
    if (snapshot && snapshot.ok) {
      const found = accepted(snapshot.value);
      if (found) return found;
    }
  }
  return unconfirmed("publication unconfirmed. Keep this preview for reconciliation.");
}
