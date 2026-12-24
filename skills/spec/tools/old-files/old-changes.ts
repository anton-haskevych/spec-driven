import { hostname } from "node:os";
import { isPlainObject, parseDoc } from "../record/document";
import { digest } from "../core/digest";
import { changeWords } from "../record/change-words";
import type { ChangePlanners } from "../record/next-group";
import type { MarkedChange } from "../record/unsent";
import { OLDER_PLUGIN } from "../record/write";
import { legacyClaudeRef } from "../sessions/own";
import { readActor } from "../sessions/session-doc";
import type { HasLanded } from "./landed";

// A change of the board that a version up to 2.101 kept in `outbox/<n>.json` until the remote answered.

export type OldChange = { change: MarkedChange } | { about: string; why: string };

export function oldChange(name: string, text: string, commonDir: string, { planners, hasLanded }: { planners: ChangePlanners; hasLanded: HasLanded }): OldChange {
  const saved = parseDoc(text);
  if (!isPlainObject(saved) || typeof saved.command !== "string") return { about: name, why: "it can't be read" };
  const { command, args, refused, session } = saved, about = changeWords({ command, args });
  const queuedAt = Date.parse(String(saved.queuedAt)), madeAt = Number.isFinite(queuedAt) ? queuedAt : 0, writer = readActor(saved.actor);
  // Those versions tried again without knowing that the first try had arrived, and could be refused by their own change.
  if (hasLanded({ command, args, madeAt, ...(writer && { actor: writer }) })) return { about, why: "it is on the board already" };
  if (typeof refused === "string" && saved.waits !== true && !isRefusedForItsVersion(refused)) return { about, why: `it was refused: ${refused}` };
  const actor = writer ?? (typeof session === "string" ? { ref: legacyClaudeRef(session), host: hostname() } : undefined);
  if (!planners[command]?.(args, actor)) return { about, why: "it can't be read" };
  return { change: { command, args, ...(actor && { actor }), madeAt, marker: digest([commonDir, name, text]) } };
}

// Said by a version that could not read the spec. This one can.
const isRefusedForItsVersion = (reason: string) => reason === OLDER_PLUGIN || reason.endsWith(" is not on the board");
