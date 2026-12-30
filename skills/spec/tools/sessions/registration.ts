import { isDeepStrictEqual } from "node:util";
import { count, oneOf, optionalText, requiredText, withoutUndefined } from "../core/read-fields";
import { readSpecDoc } from "../plan/docs/spec-doc";
import { specDocPath } from "../plan/kinds";
import { isPlainObject } from "../record/document";
import type { RecordPlan } from "../record/write";
import { readSessionDoc, sameActor, SESSION_MODES, sessionDocPath, type SessionActor, type SessionMode } from "./session-doc";
import { STAMP_CONFLICT, stampSession, type SessionFacts } from "./stamp";

// What a session said it does, as it waits to be sent. Who it is stands beside it, as with every saved change.
export interface Registration {
  spec: string;
  mode: SessionMode;
  title?: string;
  // The plan it saw. By the time this is sent there can be a newer one.
  planVersion?: number;
  at: string;
  who: string;
  tree: string;
  branch?: string;
  ahead?: number;
  edited?: number;
}

export function registrationOf({ who, tree, branch, work }: SessionFacts, at: string, said: Pick<Registration, "spec" | "mode" | "title">): Registration {
  return withoutUndefined({ ...said, at, who, tree, branch, ahead: work?.ahead, edited: work?.edited });
}

export function readRegistration(args: unknown): Registration | undefined {
  if (!isPlainObject(args)) return;
  const problems: string[] = [], required = (key: string) => requiredText(args[key], key, problems) ?? "", optional = (key: string) => optionalText(args[key], key, problems);
  const mode = oneOf(args.mode, SESSION_MODES, "mode", problems);
  if (!mode) return;
  const saved: Registration = withoutUndefined({ spec: required("spec"), mode, title: optional("title"), planVersion: count(args.planVersion, "planVersion", problems), at: required("at"),
    who: required("who"), tree: required("tree"), branch: optional("branch"), ahead: count(args.ahead, "ahead", problems), edited: count(args.edited, "edited", problems) });
  return !problems.length && isDeepStrictEqual(saved, args) ? saved : undefined;
}

export function registrationPlan({ spec, mode, title, planVersion, at, who, tree, branch, ahead, edited }: Registration, actor: SessionActor): RecordPlan {
  const facts: SessionFacts = { ...actor, who, tree, ...(branch !== undefined && { branch }), ...(edited !== undefined && { work: { edited, ...(ahead !== undefined && { ahead }) } }) };
  const said = { spec, mode, ...(title !== undefined && { title }) }, message = `record: ${mode} session on ${spec}`;
  return (view) => {
    const version = planVersion ?? readSpecDoc(view.doc(specDocPath(spec))).doc?.planVersion;
    const ops = stampSession(view, facts, new Date(at), { ...said, ...(version !== undefined && { planVersion: version }) });
    if (ops.length) return { ops, message };
    // It wrote something newer itself, for example a card. That doesn't say what it does.
    const path = sessionDocPath(actor.ref), newer = readSessionDoc(view.doc(path)).doc;
    if (!newer || !sameActor(newer, actor) || newer.who !== who) return { refused: STAMP_CONFLICT };
    return { ops: [{ op: "update", path, patch: { ...said, ...(newer.spec !== spec && { planVersion: version ?? null }) } }], message };
  };
}
