import { isDeepStrictEqual } from "node:util";
import type { publicationIntent } from "../../commands/handoff-intent";
import { fullCommit } from "../../core/commit";
import { isRecord } from "../../core/frontmatter";
import { parseJson } from "../../core/json";
import type { HandoffRequest, Publication } from "../../publish/managed-handoff";
import { turnToken } from "./entry-success";
import type { PhaseHandoff } from "./handoff-binding";
import { readEntry } from "./managed-entry-intent";
import { markerAt, noOtherPublication, rejectionDigest, rejectionFile, rememberRejection } from "./pre-send-recovery";

type Intent = NonNullable<ReturnType<typeof publicationIntent>>;
type Pin = { attempt: string; binding: string; selected: string };
const hash = (value: unknown) => Bun.CryptoHasher.hash("sha256", JSON.stringify(value), "hex");

function receipt(s: PhaseHandoff, request: HandoffRequest, destination: Publication, pin: Pin, rejected?: string) {
  const { common, target, generation, turn, entry, selection } = s;
  const { revision, claudeRoot, codexRoot } = selection;
  const seal = hash([common, target, generation, turn, entry.receipt, revision, claudeRoot, codexRoot, request, destination.publish, pin, rejected]);
  return JSON.stringify({ schema: 3, publish: destination.publish, pin, seal });
}

export function reserveScoped(s: PhaseHandoff, request: HandoffRequest, destination: Publication,
  retry?: { digest: string; current(): Promise<boolean> }) {
  const file = retry ? s.marker + ".retry" : s.marker;
  const pin = { attempt: crypto.randomUUID(), binding: hash([s.port.binding, s.executionPath]), selected: s.port.selectionId };
  const text = receipt(s, request, destination, pin, retry?.digest);
  const current = async (intent: Intent) => await s.current() && (!retry || await retry.current())
    && noOtherPublication(s.common, intent.file) && !!markerAt(file) && readEntry(file) === text;
  const rejected = retry ? undefined : rememberRejection(s.common, s.file, pin);
  return { file, text, current, rejected, rejectionMessage: "Origin rejected the publication. Keep the claim and recheck the original destination before retrying." };
}

export function priorScoped(s: PhaseHandoff, intent: Intent, retry?: string, release?: string) {
  const { marker, common } = s;
  const file = retry ? marker + ".retry" : marker;
  const text = readEntry(file);
  const identity = markerAt(file);
  const saved = parseJson(text ?? "");
  if (!s.scoped || !identity || !isRecord(saved) || !isRecord(saved.pin) || !intent.request.approvedHeads
    || (saved.publish !== undefined && (typeof saved.publish !== "string" || !fullCommit(saved.publish)))) return;
  const { attempt, binding, selected } = saved.pin;
  if (!turnToken(selected) || !turnToken(attempt) || typeof binding !== "string" || !/^[a-f0-9]{64}$/.test(binding)) return;
  const pin = { attempt, binding, selected };
  const destination = { main: intent.request.approvedHeads.main, publish: saved.publish };
  if (receipt(s, intent.request, destination, pin, retry) !== text) return;
  const current = async () => await s.current() && isDeepStrictEqual(markerAt(file), identity)
    && readEntry(file) === text && readEntry(intent.file) === intent.text && noOtherPublication(common, intent.file, release);
  const rejection = () => {
    const path = rejectionFile(common, marker);
    const proof = rejectionDigest(marker, intent, pin);
    if (proof && markerAt(path, 64n) && readEntry(path) === proof) return proof;
  };
  return { destination, current, rejection, attempt };
}
