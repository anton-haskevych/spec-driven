import { fullCommit } from "../../../../core/commit";
import { isRecord } from "../../../../core/frontmatter";
import type { Git } from "../../../../core/git";
import type { WorkerHandle } from "../../../../crew/worker-ownership";
import { phaseDocPath, questionDocPath } from "../../../../plan/kinds";
import { readWritablePlan } from "../../../../plan/state-source";
import { questionsOn } from "../../../../questions/on-phase";
import { blobVersion, serializeDoc } from "../../../../record/document";
import type { RecordView } from "../../../../record/view";
import { readActor, readSessionDoc, sameActor, sessionDocPath, type SessionActor } from "../../../../sessions/session-doc";

interface Changes {
  view: RecordView;
  tip: string;
  stage: "decision" | "released";
  peers?: readonly WorkerHandle[];
  controller?: SessionActor;
}

function questions(handle: WorkerHandle, changes: Changes, allowed: Set<string>, prior: (path: string) => string | undefined) {
  const { session, reservation: { target: { spec, id }, machine, user } } = handle;
  const { view, stage, controller } = changes;
  const plan = readWritablePlan(view, spec);
  if (!plan) return false;
  for (const q of questionsOn(plan, id)) {
    const path = questionDocPath(spec, q.id);
    const raw = view.doc(path);
    if (!isRecord(raw)) continue;
    const actor = readActor(raw.askedBySession);
    if (!actor || q.askedBy !== session.id || !sameActor(actor, { ref: session, host: machine })) continue;
    if (stage === "released" && !q.answer) continue;
    if (!q.answer || stage === "released") {
      allowed.add("A\t" + path);
      continue;
    }
    const { answer, ...proposal } = raw;
    const by = isRecord(answer) && readActor(answer.actor);
    if (!by || !((controller && q.kind === "question" && q.answer.by === "overseer" && sameActor(by, controller))
      || (q.answer.by === user && sameActor(by, actor)))) continue;
    allowed.add("A\t" + path);
    if (prior(path) === blobVersion(serializeDoc(proposal))) allowed.add("M\t" + path);
  }
  return true;
}

export function workerRecordChanges(git: Git, handle: WorkerHandle, original: string, changes: Changes) {
  const { session, reservation: { target: { spec, id } } } = handle;
  const { view, tip, stage, peers = [] } = changes;
  if (!fullCommit(original) || !fullCommit(tip)
    || !git.out(["--no-replace-objects", "merge-base", "--is-ancestor", original, tip]).ok) return false;
  const diff = git.out(["--no-replace-objects", "diff", "--name-status", "--no-renames", original, tip]);
  if (!diff.ok) return false;
  const lines = diff.value ? diff.value.split("\n") : [];
  const allowed = new Set<string>();
  const prior = (path: string) => {
    if (!lines.includes("M\t" + path)) return;
    const version = git.out(["--no-replace-objects", "rev-parse", "--verify", original + ":" + path]);
    if (version.ok) return version.value;
  };
  if (stage === "released") {
    const change = "M\t" + phaseDocPath(spec, id);
    if (!lines.includes(change)) return false;
    allowed.add(change);
  } else {
    allowed.add("A\t" + sessionDocPath(session));
    for (const peer of peers) {
      const path = sessionDocPath(peer.session);
      const registered = readSessionDoc(view.doc(path)).doc;
      if (!registered) continue;
      // The joined registry also verifies the peer's checkout, plan version and registration.
      if (!sameActor(registered, { ref: peer.session, host: peer.reservation.machine })
        || registered.spec !== peer.reservation.target.spec || registered.mode !== peer.reservation.target.kind) return false;
      allowed.add("A\t" + path);
      if (peer.reservation.target.kind === "execute" && !questions(peer, changes, allowed, prior)) return false;
    }
  }
  return questions(handle, changes, allowed, prior) && lines.every(line => allowed.has(line));
}
