import { OLDER_PLUGIN } from "../record/layout";
import { hostname } from "node:os";
import { isDeepStrictEqual } from "node:util";
import { isPlainObject, parseDoc } from "../record/document";
import { digest } from "../core/digest";
import { changeWords } from "../record/change-words";
import type { ChangePlanners } from "../record/next-group";
import type { MarkedChange, SavedChange } from "../record/unsent";
import { legacyClaudeRef } from "../sessions/own";
import { readActor, sameHost } from "../sessions/session-doc";
import { replay } from "../record/replay";

// A change of the board that a version up to 2.101 kept in `outbox/<n>.json` until the remote answered.

export type OldChange = { change: MarkedChange } | { hasLanded: true } | { about: string; why: string };

interface OldFile { name: string; text: string }
interface ReadFile extends SavedChange { text: string; madeAt: number; refused?: string; waits: boolean; session?: string }

const OLD_FIELDS = new Set(["n", "queuedAt", "refused", "waits", "session", "actor", "command", "args", "attempt"]);

// `landed`: which of them the board has already.
export function oldChanges(files: readonly OldFile[], commonDir: string, planners: ChangePlanners, landed: (changes: readonly ReadFile[]) => ReadonlySet<SavedChange>): OldChange[] {
  const all = files.map((file) => ({ name: file.name, saved: readFile(file) })), onBoard = landed(all.flatMap(({ saved }) => saved ?? []));
  return all.map(({ name, saved: each }): OldChange => {
    if (!each) return { about: name, why: "it can't be read" };
    const { text, command, args, refused, waits, session, madeAt } = each, about = changeWords(each);
    // Those versions tried again without knowing that the first try had arrived, and could be refused by their own change.
    if (onBoard.has(each)) return { hasLanded: true };
    if (refused !== undefined && !waits && !isRefusedForItsVersion(refused)) return { about, why: `it was refused: ${refused}` };
    const actor = each.actor ?? (session === undefined ? undefined : { ref: legacyClaudeRef(session), host: hostname() });
    const checked = replay({ ...each, ...(actor && { actor }) }, planners);
    if (checked.kind !== "ready") return { about, why: checked.kind === "recover" ? checked.reason : "it can't be read" };
    return { change: { command, args, ...(actor && { actor }), madeAt, marker: digest([commonDir, name, text]) } };
  });
}

function readFile({ text }: OldFile): ReadFile | undefined {
  const saved = parseDoc(text);
  if (!isPlainObject(saved) || typeof saved.command !== "string") return undefined;
  const { command, args, refused, session } = saved, queuedAt = Date.parse(String(saved.queuedAt)), actor = readActor(saved.actor);
  const invalid = Object.keys(saved).some((key) => !OLD_FIELDS.has(key))
    || (session !== undefined && (typeof session !== "string" || !session || session.trim() !== session))
    || (saved.actor !== undefined && (!actor || !isDeepStrictEqual(actor, saved.actor) || actor.ref.id !== session || !sameHost(actor.host, hostname())));
  return { text, command, args, madeAt: Number.isFinite(queuedAt) ? queuedAt : 0, waits: saved.waits === true,
    ...(invalid && { authorProblem: "conflicting or unreadable writer details" }),
    ...(actor && { actor }), ...(typeof refused === "string" && { refused }), ...(typeof session === "string" && { session }) };
}

// Said by a version that could not read the spec. This one can.
const isRefusedForItsVersion = (reason: string) => reason === OLDER_PLUGIN || reason.endsWith(" is not on the board");
