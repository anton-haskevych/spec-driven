import { existsSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { createExclusive } from "../claims/atomic-file";
import { isRecord } from "../core/frontmatter";
import { gitAt, stateDirIn } from "../core/git";
import { noteBody } from "../core/handoff-note";
import { parseJson } from "../core/json";
import { systemAsyncRunner, systemRunner } from "../core/run";
import { captureActiveClaude, type ClaudeEntryReceipt } from "../runtime/claude/active-capture";
import type { StageB } from "../runtime/claude/handoff-authority-question";
import { managedTarget } from "../runtime/claude/managed-request";
import { runClaudeFirstStart, runClaudePairedConfirm, validClaudePickup, type ClaudePickupAuthority } from "../runtime/claude/paired-confirm";
import type { ClaudePairedDeps } from "../runtime/claude/paired-entry";
import { runActiveClaudeHandoff, type ActiveHandoffAuthority } from "../runtime/claude/paired-handoff";
import { entryFile, readEntry } from "../runtime/codex/managed-entry-intent";
import { withSharedHandoffEvidence } from "../runtime/codex/shared-handoff";
import { connectReadOnly } from "../runtime/codex/transport";
import { GENERATION } from "../runtime/writer-contract";
import { defaultClaudeHome } from "../sessions/live";
import { procStartDirs } from "../sessions/procfs";
import { firstStartMarker, guardPublication, marker, noPullRequests, proofCatalogs } from "./installed-file-proof-catalogs";
import { answer, explicitGrant, load, proofText, readStream, validInit, type Action, type Stream } from "./installed-claude-file-stream";
import { fileTarget, joinedTarget, loseJoinedNoteReply } from "./installed-joined-target";
import { joinedProgress, progressRequest } from "./installed-joined-progress";
import { interruptFeature } from "./installed-feature-interruption";
import { startPrompt, syncProof, verifiedStart } from "./installed-first-start";

const denied = { ok: false, reason: "Verify the controlled SDK session, exact prompt, reply and independent fixture approval." } as const;
const hash = (text: string) => Bun.CryptoHasher.hash("sha256", text, "hex");
type Scope = Parameters<ActiveHandoffAuthority["authorize"]>[0];

function stable({ selectionId, ...caller }: ClaudeEntryReceipt) {
  return caller;
}

function authorities(root: string, home: string, caller: ClaudeEntryReceipt, request: string, confirm: boolean, joined: boolean, firstStart: boolean) {
  const init = () => validInit(parseJson(proofText(root, "claude-init.json")), caller);
  function transcript() {
    if (firstStart && (load(join(root, ".spec-driven-first-start-proof"), 256).text !== firstStartMarker
      || load(join(root, ".spec-driven-file-proof"), 256).text !== marker)) throw Error("first-start proof marker changed");
    const stream = init() && readStream(home, caller);
    if (!stream) throw Error("missing controlled session");
    return stream;
  }
  const first = transcript();
  const prompt = confirm ? first.prior : first.current;
  if (prompt?.text !== request) throw Error("different active request");
  const pin = [stable(caller), first.file, prompt.id, request];
  const grant = (action: Action, head: string, question: string, signal: AbortSignal) => {
    const current = transcript();
    const input = parseJson(proofText(root, "claude-" + action + ".json"));
    return confirm && !signal.aborted && isDeepStrictEqual(current, first)
      && explicitGrant(input, caller.ref.id, action, head, request, question, current);
  };
  let confirmed: StageB["pickup"] | undefined;
  let prepared: { digest?: string; question: string } | undefined;
  const pickup: ClaudePickupAuthority = { async read(scope, signal) {
    const { action, receipt, generation, confirmation, packDigest, codex } = scope;
    if (!isDeepStrictEqual(stable(receipt), stable(caller)) || confirmation.plan !== (joined ? "joined" : "files")
      || scope.request !== request || !isDeepStrictEqual(first, transcript())) return denied;
    if (firstStart !== !!scope.firstStart || (scope.firstStart?.step === "start"
      && !syncProof(root, first, scope, first.turns.indexOf(prompt!)))) return denied;
    const digest = hash(JSON.stringify([pin, generation, confirmation, packDigest, codex]));
    const question = firstStart ? startPrompt(scope, pin) : [
      "Scripted QA pickup of " + confirmation.spec + " phase " + confirmation.phase + " in " + caller.cwd,
      "Claim origin/" + confirmation.branch + " at " + confirmation.head + " and start execution?",
      "Reply “" + answer.resume + "” and obtain independent controller approval.",
      "Pickup check " + digest,
    ].join("\n");
    if (!question) return denied;
    if (!confirm && action === "resume") {
      prepared = { digest: packDigest, question };
      return { ok: true, value: { scope, kind: "orientation", turn: first.current.id } };
    }
    const final = finalText(first);
    const suffix = "\n\n" + question;
    if (action !== "confirm" || !first.prior || !final?.endsWith(suffix) || hash(final.slice(0, -suffix.length)) !== packDigest
      || !grant(scope.firstStart?.step ?? "resume", confirmation.head, final, signal)) return denied;
    confirmed = { scope, kind: "confirmed-resume", turn: first.current.id, completed: first.prior.id, approved: true, unanswered: false };
    return { ok: true, value: confirmed };
  } };
  function handoff(ready: StageB): ActiveHandoffAuthority {
    return { async authorize(scope, signal) {
      if ((scope.action === "publish" || scope.action === "reconcile") !== joined
        || scope.confirmation.plan !== (joined ? "joined" : "files")) return denied;
      const { caller: current, selectionId, ...proposal } = scope;
      if (!isDeepStrictEqual(stable(current), stable(caller)) || current.selectionId !== selectionId
        || !isDeepStrictEqual(first, transcript()) || !isDeepStrictEqual(scope.receipt, ready.receipt)) return denied;
      const resumed = first.turns.findIndex(turn => turn.id === ready.pickup.turn);
      if (resumed < 1 || resumed >= first.turns.indexOf(prompt!) || first.turns[resumed - 1]?.id !== ready.pickup.completed
        || first.turns[resumed]?.text !== (firstStart ? answer.start : answer.resume)
        || firstStart !== !!ready.pickup.scope.firstStart
        || (firstStart && !verifiedStart(root, first, ready, first.turns.indexOf(prompt!)))) return denied;
      if (firstStart && proposal.action === "handoff") {
        const index = first.turns.findIndex(t => t.id === proposal.noteTurn);
        const prior = first.turns[index - 1], current = first.turns[index];
        const { history, noteTurn, destination, action, retry, ...common } = proposal;
        const work = history.commits.at(-2)?.sha;
        if (!work || retry || !prior || !current || index <= resumed + 1 || index >= first.turns.indexOf(prompt!)) return denied;
        const old = handoffPrompt({ ...common, action: "file-note", head: work }, [stable(caller), first.file, prior.id, request], ready);
        if (!explicitGrant(parseJson(proofText(root, "claude-file-note.json")), caller.ref.id, "file-note", work,
          request, old, { ...first, prior, current })) return denied;
      }
      const retry = proposal.action === "handoff" && proposal.retry;
      if (retry && proposal.action === "handoff") {
        const index = first.turns.findIndex(t => t.id === retry.turn);
        const prior = first.turns[index - 1];
        const current = first.turns[index];
        const noteIndex = first.turns.findIndex(t => t.id === proposal.noteTurn);
        if (!prior || !current || noteIndex <= resumed || index <= noteIndex + 1 || index >= first.turns.indexOf(prompt!)) return denied;
        const { retry: unused, ...original } = proposal;
        const old = handoffPrompt(original, [stable(caller), first.file, prior.id, request], ready);
        const originalGrant = parseJson(proofText(root, "claude-handoff.json"));
        if (!explicitGrant(originalGrant, caller.ref.id, "handoff", scope.head, request, old, { ...first, prior, current })) return denied;
      }
      const retryFeature = proposal.action === "publish" && proposal.featureRetry;
      if (proposal.action === "reconcile" || (proposal.action === "publish" && retryFeature)) {
        const { featureRetry, ...priorScope } = proposal;
        const { recovery, ...board } = priorScope.board;
        const base = featureRetry?.base ?? recovery?.base;
        if (!base || !!featureRetry === !!recovery) return denied;
        const original = { ...priorScope, action: "publish", board, history: { ...proposal.history, board: base } } as const;
        const originalGrant = parseJson(proofText(root, "claude-publish.json"));
        const matches = first.turns.filter((current, index) => {
          const prior = first.turns[index - 1];
          if (!prior || index <= resumed + 1 || index >= first.turns.indexOf(prompt!) || prior.text !== request) return false;
          if (featureRetry && current.id !== featureRetry.turn) return false;
          const old = joinedPrompt(original, selectionId, [stable(caller), first.file, prior.id, request], ready);
          return old && explicitGrant(originalGrant, caller.ref.id, "publish", scope.head, request, old, { ...first, prior, current });
        });
        if (matches.length !== 1) return denied;
      }
      const question = proposal.action === "publish" || proposal.action === "reconcile" ? joinedPrompt(proposal, selectionId, pin, ready)
        : proposal.action === "handoff" || proposal.action === "file-note" ? handoffPrompt(proposal, pin, ready) : undefined;
      if (!question) return denied;
      if (!confirm) { prepared = { question }; return denied; }
      if (!grant(retryFeature ? "retry-feature" : retry ? "retry" : scope.action, scope.head, question, signal)) return denied;
      return { ok: true, value: { scope, stageB: ready, turn: first.current.id, approved: true, unanswered: false } };
    } };
  }
  function update(ready: StageB) {
    const resumed = first.turns.findIndex(turn => turn.id === ready.pickup.turn);
    const current = first.turns[resumed];
    const prior = first.turns[resumed - 1];
    if (!joined || !current || !prior || prior.id !== ready.pickup.completed || resumed >= first.turns.indexOf(prompt!)) return;
    const approved = { ...first, current, prior };
    const final = finalText(approved);
    const { confirmation, request: pickupRequest, packDigest } = ready.pickup.scope;
    const split = final?.lastIndexOf("\n\nScripted QA pickup of ");
    if (!final || split === undefined || split <= 0 || hash(final.slice(0, split)) !== packDigest) return;
    const original = () => isDeepStrictEqual(first, transcript()) && explicitGrant(parseJson(proofText(root, "claude-resume.json")),
      caller.ref.id, "resume", confirmation.head, pickupRequest, final, approved);
    if (!original()) return;
    return { pin, turn: first.current.id, confirm, root, current: original,
      granted: (question: string, head: string) => original() && grant("update", head, question, AbortSignal.timeout(5000)) };
  }
  return { pickup, handoff, update, confirmed: () => confirmed, preview: () => prepared };
}

function finalText(stream: Stream) {
  const prior = stream.prior;
  const message = prior?.final && prior.events.get(prior.final)?.message;
  if (!isRecord(message) || !Array.isArray(message.content)) return;
  const [block] = message.content;
  if (isRecord(block) && typeof block.text === "string") return block.text;
}

type FileScope = Extract<Scope, { action: "file-note" | "handoff" }>;
type JoinedScope = Extract<Scope, { action: "publish" | "reconcile" }>;

function joinedPrompt(scope: Omit<JoinedScope, "selectionId" | "caller">, current: string, pin: unknown[], ready: StageB) {
  const { board: { selectionId, ...board }, ...proposal } = scope;
  const { operation, recovery } = board;
  const retry = scope.featureRetry;
  if (retry && (scope.action !== "publish" || !scope.history.commits.length || !retry.turn || !retry.fingerprint)) return;
  if (selectionId !== current || operation.action !== "note" || operation.note !== scope.note
    || !scope.destination.endRegistration || !scope.destination.release
    || (scope.action === "publish" ? !!recovery : !recovery || recovery.mode !== "reconcile"
      || recovery.attempt.commit !== scope.history.board || recovery.head !== scope.head)) return;
  return [
    "Scripted QA handoff for " + scope.confirmation.spec + " phase " + scope.confirmation.phase,
    ...(retry ? ["Origin rejected the feature push. Approve only one retry of that feature branch."] : []),
    recovery || retry ? "Verify the existing joined note without resending it at " + scope.history.board
      : "Write the joined board note against " + operation.phaseVersion + " at " + scope.history.board,
    JSON.stringify(scope.note),
    scope.history.published && scope.history.commits.length
      ? "Advance origin/" + scope.destination.branch + " from " + scope.history.published + ". Send only these new commits."
      : scope.history.published ? "Verify origin/" + scope.destination.branch + " at " + scope.history.published
      + ". No feature commits will be sent." : "Publish to origin/" + scope.destination.branch + " from " + scope.confirmation.head,
    ...scope.history.commits.map(commit => commit.sha + " " + JSON.stringify(commit.files)),
    "Default branch at " + scope.history.main + ". Release the claim and end registration.",
    "Reply “" + answer[retry ? "retry-feature" : scope.action] + "” and obtain independent controller approval.",
    "Handoff check " + hash(JSON.stringify([pin, proposal, board, ready])),
  ].join("\n");
}
type Proposal<T> = T extends FileScope ? Omit<T, "selectionId" | "caller"> : never;

function handoffPrompt(scope: Proposal<FileScope>, pin: unknown[], ready: StageB) {
  const action = scope.action === "handoff" && scope.retry ? "retry" : scope.action;
  const lines = [
    "Scripted QA " + action + " for " + scope.confirmation.spec + " phase " + scope.confirmation.phase,
    "Branch " + scope.confirmation.branch + " at " + scope.head,
    "Note at " + scope.path + " " + JSON.stringify(scope.note),
  ];
  if (scope.action === "file-note") lines.push("Write only this local note and retain the claim.");
  else {
    lines.push("Publish these commits to origin/" + scope.destination.branch + " and docs to origin/" + scope.destination.docs,
      ...scope.history.commits.map(commit => commit.sha + " " + JSON.stringify(commit.files)),
      "Default branch at " + scope.history.main + ", board " + (scope.history.board ?? "absent"),
      "Release the claim" + (scope.destination.endRegistration ? " and end registration." : "."));
  }
  if (scope.action === "handoff" && scope.retry) {
    if (scope.retry.rejected) lines.push("Origin rejected the feature push. Retry only origin/" + scope.destination.branch
      + " from " + scope.confirmation.head + ".");
    lines.push("Both origin tips are unchanged. This approval allows one new send of the same note.");
  }
  return [...lines, "Reply “" + answer[action] + "” and obtain independent controller approval.",
    "Handoff check " + hash(JSON.stringify([pin, scope, ready]))].join("\n");
}

async function run() {
  const env = process.env;
  const args = [env.PROOF_CODEX_HOME, env.PROOF_SOCKET, env.PROOF_CLAUDE_HOME, env.PROOF_REVISION, env.PROOF_ROOT];
  const { PROOF_ACTION: action, PROOF_STEP: step, PROOF_ROOT: root } = env;
  const joined = env.PROOF_PLAN === "joined";
  const firstStart = env.PROOF_FIRST_START === "1";
  if (env.PROOF_PLAN !== undefined && !joined) return denied;
  if (env.CODEX_THREAD_ID || !root || env.PROOF_SOURCE !== "sdk" || !args.every((a): a is string => !!a)
    || (firstStart ? joined || !["sync", "start", "file-note", "handoff"].includes(action ?? "")
      || env.PROOF_STOP_BEFORE_SEND || env.PROOF_LOSE_JOINED_NOTE_REPLY || env.PROOF_LOSE_JOINED_FEATURE_REPLY
      : action !== "resume" && (joined ? action !== "publish" && action !== "reconcile" && action !== "update" && action !== "retry-feature"
      : action !== "file-note" && action !== "handoff" && action !== "retry"))
    || (step !== "preview" && step !== "confirm")) return denied;
  const stop = env.PROOF_STOP_BEFORE_SEND === "1";
  const loseFeature = env.PROOF_LOSE_JOINED_FEATURE_REPLY === "1";
  if (loseFeature && (!joined || step !== "confirm" || action !== "publish" || env.PROOF_LOSE_JOINED_NOTE_REPLY)) return denied;
  if (stop && (step !== "confirm" || action !== "handoff")) return denied;
  const text = await Bun.stdin.text();
  const request = text.replace(/\n$/, "");
  const mode = firstStart ? "first-start" : env.PROOF_PARALLEL === "1" ? "parallel" : undefined;
  const bound = await proofCatalogs(args, "claude", mode);
  if (!bound) return denied;
  try {
    const { cwd, catalogs, key } = bound;
    const note = action === "file-note" || action === "publish" || action === "reconcile" || action === "retry-feature"
      ? proofText(root, "claude-note.md") : undefined;
    if (note !== undefined && (!note || note !== noteBody(note) || Buffer.byteLength(note) > 65536)) return denied;
    const update = action === "update" ? progressRequest(request, env.PROOF_TASK, env.PROOF_EVIDENCE) : undefined;
    const target = action === "update" ? update
      : managedTarget({ action: action === "sync" || action === "start" ? "resume" : action === "retry" ? "handoff"
        : action === "retry-feature" ? "publish" : action,
        step, request, ...(note !== undefined && { note }) });
    if (!target || (joined ? !joinedTarget(bound, target) : !fileTarget(bound.origin, target.spec))) return denied;
    if (firstStart && (target.spec !== "alpha" || target.phase !== "2")) return denied;
    if (firstStart && action === "sync" && existsSync(join(root, "claude-synced.json"))) return denied;
    if (bound.peers && (!joined || cwd !== bound.peers[0] || target.spec !== "alpha" || target.phase !== "1"
      || loseFeature || env.PROOF_LOSE_JOINED_NOTE_REPLY || action === "reconcile" || action === "retry-feature")) return denied;
    noPullRequests();
    guardPublication(root, key, false, mode);
    if (env.PROOF_LOSE_JOINED_NOTE_REPLY === "1" && (action !== "publish" || step !== "confirm"
      || !note || !loseJoinedNoteReply(bound, target, note))) return denied;
    const home = defaultClaudeHome({});
    const deps: ClaudePairedDeps = {
      capture: { entry: () => ({ cwd: process.cwd(), argv: Bun.argv, main: Bun.main, env }),
        claudeHome: home, runner: systemRunner, marketplace: catalogs.claude },
      managed: { env, runner: systemRunner, asyncRunner: systemAsyncRunner, connect: connectReadOnly, claudeHome: home, startDirs: procStartDirs() },
      codex: catalogs.codex,
    };
    const active = await captureActiveClaude(AbortSignal.timeout(5000), deps.capture);
    if (!active.ok) return active;
    const { receipt: caller } = active.value;
    const interrupted = loseFeature && note && interruptFeature(root, key, target.spec, target.phase, { note, claude: caller.ref });
    if (loseFeature && !interrupted) return denied;
    const floor = parseJson(readEntry(stateDirIn(caller.common, "writer-floor.json")) ?? "");
    if (!isRecord(floor) || typeof floor.generation !== "string" || !GENERATION.test(floor.generation)) return denied;
    const { generation } = floor;
    const path = entryFile(gitAt(cwd, systemRunner), caller.ref, target);
    if (!path.ok) return path;
    const file = path.value;
    const cache = file + ".claude-ready";
    const saved = readEntry(cache);
    const authority = authorities(root, home, caller, request, step === "confirm", joined, firstStart);
    if (action === "resume" || action === "sync" || action === "start") {
      if (saved !== undefined) return denied;
      const operation = { request, cwd, generation, action: step === "preview" ? "resume" : "confirm" } as const;
      const result = action === "resume" ? await runClaudePairedConfirm(operation, authority.pickup, deps)
        : await runClaudeFirstStart(operation, action, authority.pickup, deps);
      if (!result.ok) return result;
      if (result.value.kind === "reorient") {
        const approval = authority.confirmed();
        if (action !== "sync" || !approval || approval.scope.firstStart?.step !== action
          || !createExclusive(join(root, "claude-synced.json"), JSON.stringify({ head: result.value.head, approval }), crypto.randomUUID())) return denied;
        return result;
      }
      const { pack } = result.value;
      if (result.value.kind === "orientation") {
        const prompt = authority.preview();
        if (!prompt || prompt.digest !== hash(pack)) return denied;
        return { ok: true, value: { kind: "orientation", question: pack + "\n\n" + prompt.question } } as const;
      }
      const pickup = authority.confirmed();
      const orientation = readEntry(file + ".claude");
      if (!pickup || !orientation || !validClaudePickup(pickup.scope, pickup)) return denied;
      const ready: StageB = { pickup, receipt: result.value.receipt, orientation };
      if (!createExclusive(cache, JSON.stringify(ready), crypto.randomUUID())) return denied;
      return { ok: true, value: { kind: "working", pack } } as const;
    }
    if (!saved) return denied;
    const ready: StageB = JSON.parse(saved);
    if (ready.pickup.kind !== "confirmed-resume" || !validClaudePickup(ready.pickup.scope, ready.pickup)
      || ready.pickup.scope.generation !== generation || ready.orientation !== readEntry(file + ".claude")
      || !isDeepStrictEqual(stable(ready.pickup.scope.receipt), stable(caller))) return denied;
    if (action === "update") {
      const grant = authority.update(ready);
      if (!update || !grant) return denied;
      return await joinedProgress(update, ready, grant, deps);
    }
    const base = { cwd, request, generation, receipt: ready.receipt };
    const operation = action === "retry-feature" ? "publish" : action;
    const input = operation === "file-note" || operation === "publish" || operation === "reconcile"
      ? { ...base, action: operation, note: note! } as const : { ...base, action: "handoff" } as const;
    const trusted = authority.handoff(ready);
    if (stop) {
      const run = systemRunner.run.bind(systemRunner);
      const lock = stateDirIn(caller.common, "workspace.lock");
      systemRunner.run = (argv, options) => {
        if (argv[0] === "git" && (argv.includes("push") || (existsSync(file + ".handoff") && !existsSync(lock))))
          return { code: 1, stdout: "", stderr: "controller stopped before publication" };
        return run(argv, options);
      };
    }
    const { result, refusal } = await withSharedHandoffEvidence(() => runActiveClaudeHandoff(input, { async authorize(scope, signal) {
      const decision = await trusted.authorize(scope, signal);
      return readEntry(cache) === saved ? decision : denied;
    } }, deps, action === "retry" || action === "retry-feature" ? action
      : action === "handoff" || action === "publish" ? "record" : undefined));
    if (step === "preview") {
      const preview = authority.preview();
      if (result.ok || !preview) return denied;
      return { ok: true, value: { kind: "proposal", question: preview.question } } as const;
    }
    if (!result.ok) return refusal ? { ok: false, reason: result.reason, handoff: refusal } : result;
    if (interrupted && result.value !== true) {
      const accepted = interrupted();
      return accepted ? { ok: true, value: { kind: "closed", verdict: result.value, accepted } } as const : denied;
    }
    return result.value === true ? { ok: true, value: { kind: "note-saved" } } as const
      : { ok: true, value: { kind: "closed", verdict: result.value } } as const;
  } finally { bound.close(); }
}

const result = await run().catch(() => denied);
await Bun.write(Bun.stdout, JSON.stringify(result) + "\n");
process.exit(result.ok ? 0 : 1);
