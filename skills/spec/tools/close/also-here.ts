import { ago } from "../board/cells";
import { previewPaths } from "../core/preview-paths";
import type { CloseFacts } from "./facts";
import { docOwner, splitUncommitted } from "./paths";

// A session that works looks every few minutes at most.
const OLD_MS = 10 * 60_000;

// What is here as well and keeps nobody from closing.
export function alsoHere({ uncommitted, specDir, also, place, remote }: CloseFacts, now = new Date()): string[] {
  const { otherDocs, journals, code } = splitUncommitted(uncommitted.ok ? uncommitted.value : [], specDir, also);
  const owners = [...new Set(otherDocs.map(docOwner))];
  const parts = [
    ...owners.length ? [`uncommitted docs of ${owners.join(", ")}`] : [],
    ...place === "main" && code.length ? [`${code.length} uncommitted code ${code.length === 1 ? "file" : "files"} in the main checkout`] : [],
  ];
  const waiting = remote.kind === "read" && remote.unpushed.ok ? remote.unpushed.value.journals ?? [] : [], stay = [...new Set([...journals, ...waiting])];
  const others = [
    ...parts.length ? [`Also here: ${parts.join(" · ")} (not this session's to send)`] : [],
    ...stay.length ? [`Also here: what is new in ${previewPaths(stay)} stays on this computer. Journals are never sent by themselves`] : [],
  ];
  if (remote.kind !== "read") return others;
  const { board, elsewhere, readAt } = remote, change = board.ok ? board.value : undefined, waits = change?.state === "waits" ? change : undefined;
  return [...others,
    ...waits ? [`Also here: board change #${waits.n} is saved and leaves by itself later${waits.reason === undefined ? "" : ` (${waits.reason})`}`] : [],
    // One that just waits its turn is said by the close sentence.
    ...change?.state === "unsent" && change.reason !== undefined ? [`Also here: board change #${change.n} could not be sent yet (${change.reason}). It is saved here and tried again by itself`] : [],
    ...now.getTime() - readAt > OLD_MS ? [`Also here: origin was last seen ${ago(new Date(readAt), now)} ago, and this goes by what it had then`] : [],
    ...elsewhere.map(({ spec, phase }) => `Also here: this session has phase ${phase} of ${spec} as well. Run spec.ts finish ${spec} for it`)];
}
