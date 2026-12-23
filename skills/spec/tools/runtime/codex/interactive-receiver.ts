import { join } from "node:path";
import { isRecord } from "../../core/frontmatter";
import { parseJson } from "../../core/json";
import { validRoot } from "../../launch/managed-terminal-state";
import { terminalWord } from "../../launch/request";
import { launchPrompt } from "./launch";
import { pendingReceiver, readProofFile, witnessedRoot } from "./launch-witness";

type Reserved = NonNullable<ReturnType<typeof pendingReceiver>>;
const digest = (value: unknown) => Bun.CryptoHasher.hash("sha256", JSON.stringify(value), "hex");
const token = (value: unknown): value is string => typeof value === "string" && terminalWord(value) && value === value.trim();

function params({ attempt: { target } }: Reserved, threadId: string) {
  return { threadId, input: [
    { type: "text", text: launchPrompt(target) },
    { type: "skill", name: "spec", path: target.installation.skill },
  ] };
}

function ticket(reservation: Reserved, endpoint: string, owner: string, threadId: string, turn: string | null) {
  const { state, attempt } = reservation;
  const floor = readProofFile(join(state, "writer-floor.json"));
  if (!floor || !token(threadId) || !token(endpoint) || !token(owner) || (turn !== null && !token(turn))) return;
  const file = join(state, "launch-delivery-" + attempt.id + ".json");
  const key = digest([attempt, floor, owner, endpoint, params(reservation, threadId), turn]);
  return { file, text: JSON.stringify({ schema: 1, threadId, turn, owner, key }) };
}

function recorded(reservation: Reserved, endpoint: string, threadId: string, turn: string, owner?: string) {
  const text = readProofFile(join(reservation.state, "launch-delivery-" + reservation.attempt.id + ".json"));
  const proof = text && parseJson(text);
  if (!text || !isRecord(proof) || !token(proof.owner) || (owner !== undefined && proof.owner !== owner)
    || (proof.turn !== null && proof.turn !== turn)) return;
  const expected = ticket(reservation, endpoint, proof.owner, threadId, proof.turn);
  if (expected?.text === text) return expected;
}

export function witnessedDelivery(reservation: Reserved) {
  const witness = witnessedRoot(reservation);
  if (!witness || !validRoot(witness.root, reservation.attempt.target) || !token(witness.endpoint)) return;
  const { root, endpoint, text } = witness;
  const proof = recorded(reservation, endpoint, root.ref.id, root.firstTurn);
  if (proof) return { root, current: () => readProofFile(reservation.file) === text
    && recorded(reservation, endpoint, root.ref.id, root.firstTurn)?.text === proof.text };
}

