import { createHash } from "node:crypto";
import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { join, relative } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { RuntimeBoardInputs } from "../board/load";
import { validHolder } from "../claims/managed-owner";
import { claimOriginKey } from "../claims/managed-store";
import { readClaimDocuments } from "../claims/read-documents";
import { validClaimSha } from "../claims/remote-documents";
import { CLAIM_REFS, claimRef, type Holder } from "../claims/remote-payload";
import { claimsDir } from "../claims/store";
import { pendingBoardChange } from "../close/board";
import { isPhaseId, normalizePhaseHint } from "../context/request";
import { gitAt, runnerName, type Git } from "../core/git";
import { phaseInFlightFile } from "../core/in-flight";
import { NETWORK } from "../core/remote-push";
import type { Result } from "../core/result";
import { isSpecDocPath } from "../core/spec-folders";
import { specStateFrom, type PhaseState, type SpecState } from "../core/spec-state";
import { SPEC_NAME } from "../launch/title";
import { joinedSpecState, type JoinedPlan } from "../plan/state-source";
import { parseSettings, SETTINGS_FILE } from "../playbook/settings";
import { NOTES_LAYOUT, RECORD_REF } from "../record/layout";
import { recordViewOf } from "../record/read";
import type { SessionRef } from "../runtime/sessions";
import { verifiedIndexForRemoval } from "../trees/uncommitted";
import { withWorkspaceLease } from "../workspaces/coordination";
import type { OwnershipDeps } from "./managed-ownership";
import { freshNotes, noPriorNotes, notesAbsent } from "./managed-pickup-fresh";
import { pickupPlan, type PickupEvidence, type PickupTarget } from "./managed-pickup-plan";

export interface PickupConfirmation extends PickupTarget {
  originKey: string;
  cwd: string;
  own: SessionRef;
  holder: Holder;
  main: string;
  recordHead: string | null;
  plan: "files" | "joined";
}

export type PickupRequest = PickupTarget & (
  | { mode: "resume"; confirmation?: PickupConfirmation }
  | { mode: "execute"; confirmation?: never }
);

export type Pickup = PickupEvidence & { title: string } & (
  | { kind: "orientation"; syncRequired: string; syncPin?: PickupConfirmation & { attempt: string }; confirmation?: never }
  | { kind: "orientation"; confirmation: PickupConfirmation; syncRequired?: never }
  | { kind: "ready"; mode: "execute" | "resume"; entry: string; pointer: string }
);

export type PreparePickup = (
  pickup: Pickup, plan: { state: SpecState; phase: PhaseState }, inputs: RuntimeBoardInputs,
) => void;

function validRequest(request: PickupRequest, git: Git): boolean {
  const { mode, spec, phase, branch, defaultBranch, head } = request;
  return (mode === "resume" || (mode === "execute" && request.confirmation === undefined)) &&
    SPEC_NAME.test(spec) && isPhaseId(phase) && normalizePhaseHint(phase) === phase && validClaimSha(head)
    && branch !== defaultBranch && [branch, defaultBranch].every((name) => git.out(["check-ref-format", "refs/heads/" + name]).ok);
}

function cleanCheckout(git: Git, dir: string, request: PickupTarget): boolean {
  const head = git.out(["rev-parse", "HEAD"]);
  const branch = git.out(["symbolic-ref", "-q", "HEAD"]);
  const root = git.out(["rev-parse", "--show-toplevel"]);
  const status = git.run(["--no-optional-locks", "-c", "core.fsmonitor=false", "-c", "core.untrackedCache=false",
    "status", "--porcelain", "-z", "--untracked-files=normal", "--ignore-submodules=none"]);
  return root.ok && root.value === dir && realpathSync(dir) === dir && head.ok && head.value === request.head
    && branch.ok && branch.value === "refs/heads/" + request.branch && verifiedIndexForRemoval(git)
    && status.code === 0 && !status.stderr && !status.stdout;
}

function current(git: Git, pin: PickupConfirmation, inputs: RuntimeBoardInputs): Result<true> {
  const { defaultBranch, branch, main, head, spec, recordHead } = pin;
  const ref = "refs/heads/" + branch;
  const expected = ["ref: refs/heads/" + defaultBranch + "\tHEAD", main + "\tHEAD", head + "\t" + ref];
  if (recordHead) expected.push(recordHead + "\t" + RECORD_REF);
  for (const { document: { claim }, sha } of inputs.remoteDocuments ?? []) {
    expected.push(sha + "\t" + claimRef(claim.spec, claim.phase));
  }
  const listed = git.out(["ls-remote", "--symref", "origin", "HEAD", ref, RECORD_REF, CLAIM_REFS + "/*"], NETWORK);
  if (!listed.ok || !isDeepStrictEqual(expected.sort(), listed.value.split("\n").sort()))
    return { ok: false, reason: "origin branch, record or ownership changed, refresh pickup" };
  const origin = claimOriginKey(git);
  const user = runnerName(git);
  const dir = claimsDir(git);
  const claude = inputs.snapshot.coverage.filter(({ source }) => source.runtime === "claude");
  const legacyKey = claude.length === 1 && claude[0]?.source.key;
  const claims = dir.ok && readClaimDocuments(dir.value, legacyKey ? { runtime: "claude", key: legacyKey } : undefined);
  if (!origin.ok || origin.value !== pin.originKey || !user.ok || user.value !== pin.holder.user ||
    !claims || !claims.ok || !isDeepStrictEqual(claims.value, inputs.documents))
    return { ok: false, reason: "origin, actor or local claims changed during pickup" };
  const pending = pendingBoardChange(git, spec, recordViewOf(inputs.plans.record));
  if (!pending.ok) return pending;
  if (pending.value) return { ok: false, reason: "board change #" + pending.value.n + " is " + pending.value.state };
  if (!cleanCheckout(git, pin.cwd, pin)) return { ok: false, reason: "preserve local work and verify the published checkout" };
  return { ok: true, value: true };
}

export function committedDocuments(git: Git, cwd: string, head: string, paths: string[]) {
  const wanted = new Set(paths);
  const verified = new Map<string, string>();
  if (!wanted.size) return verified;
  if (paths.some(path => path.split("/").some(part => !part || part === "." || part === ".."))) return;
  const tree = git.run(["--no-replace-objects", "--literal-pathspecs", "ls-tree", "-z", "--full-tree", head, "--", ...wanted]);
  const rows = tree.stdout.split("\0");
  if (tree.code || tree.stderr || rows.pop() !== "" || rows.length !== wanted.size) return;
  for (const row of rows) {
    const [, id, path] = /^100(?:644|755) blob ([0-9a-f]+)\t(.+)$/s.exec(row) ?? [];
    if (!id || !path || !wanted.delete(path)) return;
    const file = join(cwd, path);
    if (realpathSync.native(file) !== file || !lstatSync(file).isFile()) return;
    const bytes = readFileSync(file);
    const hash = createHash(head.length === 40 ? "sha1" : "sha256").update("blob " + bytes.length + "\0").update(bytes);
    const text = bytes.toString("utf8");
    if (hash.digest("hex") !== id || !Buffer.from(text).equals(bytes)) return;
    verified.set(path, text);
  }
  return verified;
}

function verifiedPlan(git: Git, pin: PickupConfirmation, state: SpecState, joined?: JoinedPlan) {
  const dir = relative(pin.cwd, state.spec.dir) + "/";
  const files = ["CLAUDE.md", "progress.md", ...state.phases.map(p => p.pointer)];
  if (!pin.fresh && (!joined || joined.spec.layout < NOTES_LAYOUT)) files.push(phaseInFlightFile(pin.phase));
  for (const note of state.inFlight ?? []) {
    if (!note.record || note.record.base === "file") files.push(note.file);
  }
  const verified = committedDocuments(git, pin.cwd, pin.head, files.map(name => dir + name));
  if (!verified) return false;
  const read = (name: string) => verified.get(dir + name);
  const expected = joined ? joinedSpecState(state.spec, read, joined) : specStateFrom(state.spec, read);
  return isDeepStrictEqual(expected.phases, state.phases) && isDeepStrictEqual(expected.inFlight, state.inFlight);
}

function policyMatches(git: Git, pin: PickupConfirmation): boolean {
  const tree = git.out(["--no-replace-objects", "ls-tree", pin.main, "--", SETTINGS_FILE]);
  const matches = git.out(["--no-replace-objects", "diff", "--quiet", pin.main, pin.head, "--", SETTINGS_FILE]);
  if (!matches.ok || !tree.ok) return false;
  const file = join(pin.cwd, SETTINGS_FILE);
  if (!tree.value) return !lstatSync(file, { throwIfNoEntry: false }) && pin.docs === "branch" && pin.plan === "files";
  const text = committedDocuments(git, pin.cwd, pin.head, [SETTINGS_FILE])?.get(SETTINGS_FILE);
  if (text === undefined) return false;
  const { settings, problems } = parseSettings(text);
  return !problems.length && settings.docs === pin.docs && (pin.plan === "files" || settings.board.record);
}

function docsSync(git: Git, pin: PickupConfirmation, dir: string): Result<string | undefined> {
  if (pin.docs === "branch") return { ok: true, value: undefined };
  const sync = "Sync origin/" + pin.defaultBranch + " into " + pin.branch + ", publish the synced branch and refresh pickup before editing.";
  const agrees = (revision: string) =>
    git.out(["--no-replace-objects", "--literal-pathspecs", "diff", "--quiet", pin.main, revision, "--", dir]).ok;
  if (!agrees(pin.head)) return { ok: false, reason: "Published spec docs diverged. " + sync };
  const base = git.out(["--no-replace-objects", "merge-base", "--all", pin.main, pin.head]);
  if (!base.ok || !validClaimSha(base.value)) return { ok: false, reason: "cannot verify shared documentation history" };
  return { ok: true, value: agrees(base.value) ? undefined : sync };
}

interface Context {
  git: Git;
  cwd: string;
  originKey: string;
  own: SessionRef;
  holder: Holder;
}

function inspect(context: Context, request: PickupRequest, inputs: RuntimeBoardInputs, prepare?: PreparePickup): Result<Pickup> {
  const { git, cwd, originKey, own, holder } = context;
  const { mode, confirmation, ...target } = request;
  const main = inputs.base.sha;
  if (inputs.currentPath !== cwd || !validClaimSha(main)) return { ok: false, reason: "invalid checkout or default tip" };
  const read = pickupPlan(inputs, request, { own, user: holder.user }, mode === "resume" ? git : undefined);
  if (!read.ok) return read;
  const { phase, state, kind: plan } = read.value;
  const tip = recordViewOf(inputs.plans.record)?.tip;
  const recordHead = tip?.kind === "at" ? tip.sha : null;
  const pin = { ...target, main, recordHead, plan, cwd, originKey, own, holder };
  if ((recordHead !== null && !validClaimSha(recordHead)) || !policyMatches(git, pin))
    return { ok: false, reason: "cannot verify published settings or record" };
  const dir = relative(cwd, state.spec.dir) + "/";
  if (!isSpecDocPath(dir) || !phase.entry || !verifiedPlan(git, pin, state, inputs.plans.joined(pin.spec)))
    return { ok: false, reason: "phase, plan or note is not committed in this checkout" };
  const sync = docsSync(git, pin, dir);
  if (!sync.ok) return sync;
  const details = read.value.fresh ? { fresh: true, title: phase.name, ...(read.value.after && { after: read.value.after }) } as const
    : { note: read.value.note, title: phase.name };
  let pickup: Pickup;
  if (mode === "resume" && confirmation === undefined) {
    pickup = sync.value ? { ...details, kind: "orientation", syncRequired: sync.value, syncPin: { ...pin, attempt: crypto.randomUUID() } }
      : { ...details, kind: "orientation", confirmation: pin };
  } else {
    if (sync.value) return { ok: false, reason: sync.value };
    if (mode === "resume" && !isDeepStrictEqual(confirmation, pin))
      return { ok: false, reason: "pickup changed, repeat orientation and confirm the exact phase" };
    pickup = { ...details, kind: "ready", mode, pointer: phase.pointer, entry: phase.entry };
  }
  const notes = pickup.fresh && freshNotes(state.spec.dir, phase);
  if (notes && !noPriorNotes(git, cwd, target, notes)) return { ok: false, reason: "cannot verify absence of earlier phase notes" };
  prepare?.(structuredClone(pickup), structuredClone({ state, phase }), inputs);
  const fresh = current(git, pin, inputs);
  if (notes && !notesAbsent(notes)) return { ok: false, reason: "phase notes changed during pickup" };
  return fresh.ok ? { ok: true, value: pickup } : fresh;
}

// A preview cannot issue a ready entry. The leased path checks the pin again before execution.
export function previewPickup(context: Context, target: PickupTarget, inputs: RuntimeBoardInputs) {
  const request = { ...target, mode: "resume", confirmation: undefined } as const;
  const { git, cwd, holder } = context;
  if (!validRequest(request, git) || !validHolder(holder) || !cleanCheckout(git, cwd, target)) return;
  let state: SpecState | undefined;
  const result = inspect(context, request, inputs, (_, selected) => { state = selected.state; });
  if (state && result.ok && result.value.kind === "orientation" && result.value.confirmation)
    return { preview: result.value, state };
}

export async function managedPickup(
  cwd: string, input: PickupRequest, deps: OwnershipDeps, prepare?: PreparePickup,
): Promise<Result<Pickup>> {
  try {
    const request = structuredClone(input);
    const git = gitAt(cwd, deps.runner);
    if (!validRequest(request, git)) return { ok: false, reason: "invalid pickup operation or target" };
    return await withWorkspaceLease<Pickup>(cwd, deps.runner, async (verify) => {
      const writer = deps.verifyWriter(verify);
      if (!writer.ok) return writer;
      const origin = claimOriginKey(git);
      if (!origin.ok || !origin.value || !validHolder(deps.holder)) return { ok: false, reason: "cannot verify pickup actor or origin" };
      if (!cleanCheckout(git, cwd, request)) return { ok: false, reason: "verify the published checkout and preserve local work" };
      const actor = structuredClone({ own: deps.own, holder: deps.holder });
      const inputs = await deps.read();
      if (!inputs.ok) return inputs;
      const result = inspect({ git, cwd, originKey: origin.value, ...actor }, request, inputs.value, prepare);
      if (!result.ok) return result;
      const fresh = deps.verifyWriter(verify);
      if (!fresh.ok) return fresh;
      return isDeepStrictEqual(actor, { own: deps.own, holder: deps.holder }) ? result
        : { ok: false, reason: "pickup session changed" };
    });
  } catch {
    return { ok: false, reason: "pickup interrupted, refresh origin, checkout and ownership" };
  }
}
