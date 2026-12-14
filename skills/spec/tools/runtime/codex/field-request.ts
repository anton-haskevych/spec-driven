import { isDeepStrictEqual } from "node:util";
import { CLAUDE_CODE_SOURCE, sameActor } from "../../sessions/session-doc";
import { finishBoardSession, rememberBoardSession } from "./board-end";
import type { BoardBinding } from "./board-invocation";
import { fieldPreview, stale } from "./field-request-preview";
import { attemptedWriter, fieldHistory } from "./field-conflict";
import { keepPublishedCommand, validFieldRequest, type FieldRequest } from "./field-request-target";
import { recordQueue } from "./paired-export";
import { bindBoardWriter } from "./paired-board-writer";
import { publishBoardChange } from "./board-publication";

export type { FieldRequest };
type Preview = Extract<Awaited<ReturnType<typeof fieldPreview>>, { ok: true }>;
const declined = { ok: false, reason: "Verify the original field request and writer before continuing." } as const;
const uncertain = { ok: false, uncertain: true, reason: "Check origin and the pending field before retrying. Do not send it again." } as const;

async function apply(bound: BoardBinding, draft: Preview) {
  const { active, input, deps } = bound;
  const writer = await bindBoardWriter(input, ["spec", "spec-update"], deps);
  if (!writer.ok) return writer;
  const { operation } = draft.scope;
  const { decision, planVersion, queuedText, tip } = draft;
  const { generation } = operation;
  const preview = "preview" in draft.scope ? draft.scope.preview : undefined;
  const approved = preview && "entries" in preview ? preview.entries[0] : undefined;
  const scope = { ...writer.scope, operation, ...(preview && { preview }) };
  if (!isDeepStrictEqual(scope, draft.scope) || scope.selectionId !== active.selectionId
    || (approved && !fieldHistory(bound, approved, tip))) return declined;
  return publishBoardChange(writer, {
    request: decision, generation, expectedTip: tip, planVersion, now: writer.bound.now(), current: bound.current,
    async approve(change) {
      if (change.receipt?.text !== queuedText || !isDeepStrictEqual(change.receipt?.entry, approved)
        || !active.matchesRequest(draft.command) || active.selectionId !== bound.pin.originalTurn
        || !(await active.refresh()).ok || !bound.consume(draft.receipt)) return declined;
      return { ok: true, value: true };
    },
  });
}

async function retainedConflict(bound: BoardBinding, draft: Preview) {
  if (!draft.conflict) return uncertain;
  const { entry, refusal, spec, field, previous, queued, published, canKeepPublished } = draft.conflict;
  const expected = { ...entry, refused: refusal };
  const retained = () => {
    const queue = recordQueue(bound.common, [bound.input.expectedOwn.source, CLAUDE_CODE_SOURCE]);
    return queue?.length === 1 && isDeepStrictEqual(queue[0]?.entry, expected) && bound.current();
  };
  const author = attemptedWriter(bound, entry);
  if (!author || author.stamp.spec !== spec || !retained() || !(await bound.active.refresh()).ok
    || !isDeepStrictEqual(author.port.fetchTip(), { kind: "at", sha: draft.tip }) || !retained()) return uncertain;
  const keep = keepPublishedCommand(spec, field);
  const next = canKeepPublished ? ["record pending", keep] : ["record status"];
  const reason = "Conflict recorded locally. Change #" + entry.n + " is still pending. Nothing was sent or removed."
    + (canKeepPublished ? " Inspect it with record pending. To discard only this change, request " + keep
      + " and confirm separately." : " Inspect it with record status.");
  return { ok: false, status: "conflict", pending: 1, spec, field, n: entry.n, previous, queued, published, reason, next } as const;
}

export async function applyFieldRequest(bound: BoardBinding, input: FieldRequest, queuedText?: string) {
  try {
    const request = structuredClone(input);
    if (!validFieldRequest(request, "preview") || bound.active.selectionId !== bound.pin.originalTurn) return stale;
    const draft = await fieldPreview(bound, request);
    if (!draft.ok) return draft;
    if (draft.queuedText !== queuedText || (request.action === "sync" && !queuedText)) return stale;
    if (draft.conflict && attemptedWriter(bound, draft.conflict.entry)?.stamp.spec !== draft.spec) return stale;
    const result = await apply(bound, draft);
    if (draft.conflict) {
      if (!result.ok || result.value.kind !== "conflict" || !result.attemptedBy
        || !sameActor(result.attemptedBy, { ref: bound.input.expectedOwn, host: bound.holder.host })) return uncertain;
      return await retainedConflict(bound, draft);
    }
    if (!result.ok) return "attemptedBy" in result ? { ...result, uncertain: true } as const : result;
    const { value, attemptedBy } = result;
    if (!attemptedBy || !sameActor(attemptedBy, { ref: bound.input.expectedOwn, host: bound.holder.host })) return uncertain;
    if (value.kind === "queued") return { ok: true, value, attemptedBy } as const;
    if ((value.kind !== "landed" && value.kind !== "synced") || !value.sha) return uncertain;
    if (!draft.end) return { ok: true, value, attemptedBy } as const;
    const operation = { action: "field", generation: draft.scope.operation.generation, spec: draft.spec,
      expectedTip: draft.end, request: draft.command } as const;
    const evidence = { instruction: draft.command, completedJoin: false };
    if (await rememberBoardSession(bound, operation, value.sha, evidence)) {
      const end = await finishBoardSession(bound);
      if (end.ok && end.value.kind === "ended" && sameActor(end.value.actor, attemptedBy))
        return { ok: true, value, attemptedBy, ended: end.value.sha } as const;
    }
    return { ok: false, status: "pending-end", published: value.sha, attemptedBy,
      reason: "The field is published. Verify the standalone board session before closing. Do not publish again." } as const;
  } catch { return uncertain; }
}
