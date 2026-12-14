import { noteBody } from "../../core/handoff-note";
import { priorScoped } from "./scoped-publication";
import { hostname } from "node:os";
import { isAbsolute } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { publicationIntent } from "../../commands/handoff-intent";
import { runnerName } from "../../core/git";
import type { HandoffRequest } from "../../publish/managed-handoff";
import { gitRecordPort } from "../../record/ref";
import { openRecordView } from "../../record/view";
import { verifyWriter } from "../writer-contract";
import { readEntry } from "./managed-entry-intent";
import { previousDecision, publicationDecision } from "./phase-approval";
import type { PhaseBinding } from "./phase-binding";
import { bindHandoff, type PhaseHandoff } from "./handoff-binding";
import { recoverPhaseNote } from "./phase-note";
import { fileEvidence } from "./phase-publication";
import { hasRejection, markerAt, noOtherPublication } from "./pre-send-recovery";
import { releasePath, type ReleaseTarget, type Selection } from "./release-decision";
import { fileCommits, type FileHistory } from "./shared-handoff-scope";

function historyOf(s: PhaseHandoff, request: HandoffRequest): FileHistory | undefined {
  const { approvedHeads: heads, plan, expected, note } = request;
  if (!heads || plan.kind !== s.plan.kind || !s.entry.proof.matchesClaim(expected)) return;
  const { board, main, branch } = heads;
  if (plan.kind === "files") {
    const files = fileEvidence(s);
    if (files && files.note === note && branch === s.target.head) return { main, board, commits: files.commits, progress: files.progress };
    return;
  }
  const records = gitRecordPort(s.git);
  const view = records && openRecordView(records, { kind: "at", sha: plan.recordHead });
  const commits = fileCommits(s.git, branch, request.head);
  if (board === plan.recordHead && commits && (commits.length || (s.scoped && branch === request.head)) && view?.ok
    && recoverPhaseNote({ ...s, own: s.deps.own, holder: s.deps.holder, expected }, view.value, note))
    return { main, board, commits, published: branch };
}

async function published(s: PhaseHandoff, intent: NonNullable<ReturnType<typeof publicationIntent>>, release: string) {
  const history = historyOf(s, intent.request);
  if (!history) return;
  const read = async (retry?: string) => {
    if (s.scoped) {
      const saved = priorScoped(s, intent, retry, release);
      return saved && { ...saved, anchor: saved.attempt };
    }
    const legacy = await previousDecision(s, intent,
      publicationDecision(s, intent.request, history, retry), !!retry, release);
    return legacy && { ...legacy, anchor: legacy.replyId };
  };
  const first = await read();
  if (!first || !await first.current()) return;
  const digest = first.rejection();
  const retry = s.marker + ".retry";
  if (!digest && (hasRejection(s.common, s.file) || readEntry(retry) !== undefined)) return;
  const last = digest ? await read(digest) : first;
  if (!last || (digest && last.anchor === first.anchor) || !await last.current()) return;
  const { destination, anchor } = last;
  const main = destination.publish ?? destination.main;
  const proof = { request: intent.request, main, board: history.board };
  const stamps = () => [readEntry(s.marker), markerAt(s.marker), readEntry(retry), markerAt(retry), first.rejection()];
  const original = stamps();
  const intact = () => isDeepStrictEqual(stamps(), original) && readEntry(intent.file) === intent.text
    && noOtherPublication(s.common, intent.file, release) && s.unchanged();
  const current = async () => await first.current() && await last.current() && await s.current() && intact();
  return { proof, anchor, intact, current, publication: Bun.CryptoHasher.hash("sha256", JSON.stringify(original), "hex") };
}

export async function phaseRelease(target: ReleaseTarget, port: PhaseBinding): Promise<Selection | undefined> {
  if (process.env.GIT_ALLOW_PROTOCOL !== "file" || port.replyTo !== (target.reply ? port.originalTurn : undefined)) return;
  const s = await bindHandoff(target, port, "release");
  if (s?.before) return releaseSelection(s);
}

export async function releaseSelection(s: PhaseHandoff): Promise<Selection | undefined> {
  const { target, port } = s;
  const { common, cwd, deps, executionPath, generation, git } = s;
  const origin = git.out(["remote", "get-url", "--all", "origin"]);
  if (!origin.ok || !isAbsolute(origin.value)) return;
  const intent = publicationIntent(cwd, { ...target, generation }, deps);
  if (!intent || intent.request.head !== s.head || (s.scoped && (!intent.request.note || noteBody(intent.request.note) !== s.requestedNote))) return;
  const recovered = await published(s, intent, releasePath(common, target));
  if (!recovered) return;
  const intact = () => {
    const actor = runnerName(git);
    return actor.ok && actor.value === deps.holder.user && hostname() === deps.holder.host && recovered.intact();
  };
  return { ...recovered, intact, cwd, common, executionPath, active: port, deps: { ...deps,
    verifyWriter: verifyLease => verifyWriter({ ...deps, projectDir: cwd, verifyLease }, generation),
  } };
}
