import type { Claim } from "../claims/claim";
import { counted } from "../core/counted";
import { isRecord } from "../core/frontmatter";
import { parseJson } from "../core/json";
import { KEPT } from "../crew/move/old-folder";
import type { Worker } from "../crew/rules/crews";
import { knownWorker } from "../crew/worker-identity";
import type { OldChange } from "./old-changes";

// What the move of claims and unsent changes has to say.

export function changeNews(changes: readonly OldChange[]): string[] {
  const brought = changes.filter((each) => "change" in each).length, landed = changes.filter((each) => "hasLanded" in each).length;
  const left = changes.flatMap((each) => "why" in each ? [`${each.about} (${each.why})`] : []);
  return [...brought ? [`${counted(brought, "board change")} of the older version ${brought === 1 ? "is" : "are"} sent now.`] : [],
    ...landed ? [`${counted(landed, "board change")} of the older version ${landed === 1 ? "was" : "were"} on the board already.`] : [],
    ...left.length ? [`Not sent, and kept in spec-board/${KEPT}/outbox: ${left.join(", ")}.`] : []];
}

export const claimNews = (claims: readonly Claim[]): string[] => claims.map(({ spec, phase, sessionId }) =>
  `Phase ${phase} of ${spec} is free for everybody else, but session ${sessionId} had it here. If it still works on it: claim take ${spec} ${phase}.`);

export const notAsked = ({ changes, claims }: { changes: number; claims: number }, reason: string): string =>
  `${[changes && counted(changes, "board change"), claims && counted(claims, "claim")].filter(Boolean).join(" and ")} of the older version ${changes + claims === 1 ? "stays" : "stay"} in files here, because the remote didn't answer (${reason.trim()}). The next command that changes something asks again.`;

// An older publication can't be continued. A new one compares with main first, so nothing is published twice.
export function publishingNews(files: readonly { text: string }[]): string[] {
  return files.flatMap(({ text }) => {
    const saved = parseJson(text), entry = isRecord(saved) && isRecord(saved.entry) ? saved.entry : undefined;
    const progress = isRecord(entry?.progress) ? entry.progress : undefined;
    return progress ? [`Publishing the documents of commit ${String(progress.source).slice(0, 7)} was not finished. Run publish-docs again in its folder.`] : [];
  });
}

export const workerNews = (workers: readonly Worker[]): string[] => workers.length
  ? [`These workers run the older version and can't save anything any more: ${workers.map((worker) => `${worker.title} (${knownWorker(worker).id})`).join(", ")}. Ask the user to close them. Their crew starts the phases again.`] : [];
