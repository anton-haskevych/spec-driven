import type { CloseFacts } from "./facts";
import { docOwner, splitUncommitted } from "./paths";

// What is here as well and keeps nobody from closing.
export function alsoHere({ uncommitted, specDir, also, place, remote }: CloseFacts): string[] {
  const { otherDocs, code } = splitUncommitted(uncommitted.ok ? uncommitted.value : [], specDir, also);
  const owners = [...new Set(otherDocs.map(docOwner))];
  const parts = [
    ...owners.length ? [`uncommitted docs of ${owners.join(", ")}`] : [],
    ...place === "main" && code.length ? [`${code.length} uncommitted code ${code.length === 1 ? "file" : "files"} in the main checkout`] : [],
  ];
  const others = parts.length ? [`Also here: ${parts.join(" · ")} (not this session's to send)`] : [];
  if (remote.kind !== "read") return others;
  const { board, elsewhere } = remote, waits = board.ok && board.value?.state === "waits" ? board.value : undefined;
  return [...others,
    ...waits ? [`Also here: board change #${waits.n} is saved and leaves by itself later${waits.reason === undefined ? "" : ` (${waits.reason})`}`] : [],
    ...elsewhere.map(({ spec, phase }) => `Also here: this session has phase ${phase} of ${spec} as well. Run spec.ts finish ${spec} for it`)];
}
