// Private, read-only delivery. Arguments are selectors, never prompt text or evidence.
import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { isRecord } from "../../core/frontmatter";
import { parseJson } from "../../core/json";
import { systemRunner } from "../../core/run";
import { LOCAL_CODEX } from "../../hooks/codex-scope";
import { SPEC_NAME } from "../../launch/title";
import { resolveIdentity } from "../resolve-identity";
import { inspectCandidate } from "./candidate";
import { pendingPickup, pickupFile, pinCheckout, type Pickup } from "./pickup-state";
import { localRunner } from "./planning-publication-git";
import { reviewCheckout } from "./review-commit";
import { reviewerKey } from "./review-evidence";
import { reviewerPrompt, reviewPrompts, type ReviewContext } from "./review-panel-prompts";

export type Selection = { projectCouncil?: readonly string[]; context?: ReviewContext };

export function assignmentPrompts(p: Pickup, selection: Selection) {
  const prompts = reviewPrompts(p, selection.projectCouncil);
  const expected = new Map(prompts.council.map(job => [job.role.replaceAll("-", "_"), job.instructions]));
  if (selection.context) {
    for (const { seat, instructions } of prompts.specialists(selection.context)) {
      expected.set(seat.role.replaceAll("-", "_"), reviewerPrompt(p, seat, instructions));
    }
  }
  return expected;
}

export function seatSelection(seat: string, { projectCouncil, context }: Selection): Selection {
  if (seat.startsWith("council_")) return { projectCouncil };
  if (!context) throw Error("Missing specialist context");
  const { phaseTable, graph, ledgerPaths, playbooks, lessons } = context;
  return { projectCouncil, context: { phaseTable, graph, ledgerPaths, playbooks, lessons: seat === "prior_art_reviewer" ? lessons : "" } };
}

const limit = 16_384;

export function independentSuccessor(successor: string, author: string, idleChildren: readonly string[] = []) {
  const key = reviewerKey(successor);
  return reviewerKey(author) !== key && !idleChildren.some(id => reviewerKey(id) === key);
}

export function assignmentCommand(pickup: Pickup, seat: string, selection: Selection) {
  const script = join(pickup.root, "skills/spec/tools/runtime/codex/review-assignment.ts");
  const encoded = Buffer.from(JSON.stringify({ pickup, ...seatSelection(seat, selection) })).toString("base64url");
  const command = [process.execPath, script, seat, encoded].join(" ");
  if (!pickup.successor || !independentSuccessor(pickup.successor, pickup.outgoing, pickup.idleChildren)
    || !pickup.orientation || pickup.reviewTurn !== pickup.orientation
    || ![process.execPath, script].every(path => /^\/[\w./@+-]+$/.test(path))
    || !/^[a-z][a-z0-9_]+$/.test(seat) || command.length > limit) throw Error("Unsafe assignment command");
  return command;
}

export function assignmentOutput(pickup: Pickup, seat: string, child: string, prompt: string) {
  const output = JSON.stringify({ pickup, seat, child }) + "\n" + prompt;
  if (Buffer.byteLength(output) > limit) throw Error("Assignment too large");
  return output;
}

// The private driver can store the long selector locally. The command
// still binds the complete canonical request, including pickup and seat.
export function briefAssignment(command: string) {
  const split = command.lastIndexOf(" ");
  const encoded = command.slice(split + 1);
  const token = Bun.CryptoHasher.hash("sha256", command, "hex");
  return { encoded, token, command: command.slice(0, split + 1) + token };
}

export function selectorPath(file: string, token: string) {
  if (!/^[a-f0-9]{64}$/.test(token)) throw Error("Invalid assignment reference");
  return join(dirname(file), "spec-driven-review-" + token + ".json");
}

export function readSelector(file: string, token: string) {
  const path = selectorPath(file, token);
  const stat = lstatSync(path);
  if (!stat.isFile() || stat.nlink !== 1 || stat.size > limit) throw Error("Unsafe assignment selector");
  return readFileSync(path, "utf8");
}

function strings(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(s => typeof s === "string");
}

export function reviewContext(value: unknown): value is ReviewContext {
  return isRecord(value) && Object.keys(value).length === 5 && typeof value.phaseTable === "string"
    && typeof value.graph === "string" && strings(value.ledgerPaths)
    && typeof value.playbooks === "string" && typeof value.lessons === "string";
}

function deliver(args: string[]) {
  const [seat, encoded] = args;
  if (args.length !== 2 || !seat || !encoded || encoded.length > limit || !/^[\w-]+$/.test(encoded) || process.env.CODEX_HOME) return;
  const cwd = realpathSync(process.cwd());
  const runner = localRunner(systemRunner);
  const file = pickupFile(cwd, runner);
  const short = /^[a-f0-9]{64}$/.test(encoded);
  const wire = short ? readSelector(file, encoded) : encoded;
  const request = parseJson(Buffer.from(wire, "base64url").toString());
  if (!isRecord(request)) return;
  const { projectCouncil, context } = request;
  if ((projectCouncil !== undefined && !strings(projectCouncil)) || (context !== undefined && !reviewContext(context))) return;
  const p = pendingPickup(file);
  const assets = inspectCandidate(join(import.meta.dir, "../../../../.."));
  const own = resolveIdentity({ env: process.env, sources: [LOCAL_CODEX] });
  if (!assets.ok || !own.ok || p?.mode !== "review" || !p.successor || p.cwd !== cwd || !SPEC_NAME.test(p.spec)
    || p.root !== assets.value.root || p.revision !== assets.value.revision
    || [p.successor, p.outgoing, ...p.idleChildren ?? []].map(reviewerKey).includes(reviewerKey(own.value.id))
    || !pinCheckout(p, runner).ok || !reviewCheckout(p, runner).ok) return;
  const full = assignmentCommand(p, seat, { projectCouncil, context });
  const brief = briefAssignment(full);
  if (brief.encoded !== wire || !isDeepStrictEqual((short ? brief.command : full).split(" "), Bun.argv)) return;
  const prompt = assignmentPrompts(p, { projectCouncil, context }).get(seat);
  if (!prompt || !isDeepStrictEqual(pendingPickup(file), p) || !pinCheckout(p, runner).ok) return;
  return assignmentOutput(p, seat, own.value.id, prompt);
}

if (import.meta.main) {
  try {
    const output = deliver(Bun.argv.slice(2));
    if (output) process.stdout.write(output);
    else process.exitCode = 1;
  } catch { process.exitCode = 1; }
}
