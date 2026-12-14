import { join, relative } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { finishPublishedBranch, inspectPublishedBranch, resumePublishedHandoff } from "../../commands/managed-handoff";
import { previewOwnership, type OwnershipDeps } from "../../commands/managed-ownership";
import { fullCommit } from "../../core/commit";
import { isRecord } from "../../core/frontmatter";
import { stateDirIn } from "../../core/git";
import { phaseInFlightFile } from "../../core/in-flight";
import { parseJson } from "../../core/json";
import { systemRunner } from "../../core/run";
import { resolveSpec } from "../../core/spec-folders";
import { verifyWriter } from "../writer-contract";
import { previousFloor } from "../writer-drained";
import { relocateMissingRoot } from "../writer-relocation";
import { priorBranchApproval, publicationAnswer, releaseAnswer } from "./branch-release";
import { inspectCandidate } from "./candidate";
import { completedFiles, verifiedFiles } from "./completed-files";
import { cycleReaders } from "./cycle-readers";
import { originalProof } from "./entry-recovery";
import { codexTurn, previousTurn } from "./installed-cycle";
import type { RestartCatalogs } from "./installed-restart";
import { installedWriterHost } from "./installed-selection";
import { managedReaders } from "./managed";
import { readEntry, validOperation } from "./managed-entry-intent";
import { pickupSource } from "./native-execute-entry";
import { publicationQuestion } from "./native-handoff";
import { discoverNativeStep } from "./native-pickup";
import { entryOperation } from "./shared-handoff";

const stale = { ok: false, reason: "Keep the checkout intact. Verify the original handoff reply, claim and publication." } as const;

export async function recoverNativeHandoff(spec: string, phase: string, catalogs?: RestartCatalogs, docs: "main" | "branch" = "main",
  stage: "question" | "reply" = "reply") {
  if (stage !== "reply" && !(stage === "question" && docs === "branch")) return stale;
  const discovery = await discoverNativeStep(spec, phase, stage, "handoff", catalogs);
  if (!discovery.ok) return stale;
  const { captured, git, file, native, selection, common, base, holder, installations, origin, unchanged, input } = discovery.value;
  const { cwd, target: live, executionPath } = base;
  const { own } = selection;
  const { peerBinding } = captured;
  const fresh = docs === "branch" && (stage === "question" || captured.matchesAnswer(releaseAnswer));
  if (!peerBinding || (!fresh && !captured.matchesAnswer(publicationAnswer)) || live.docs !== docs) return stale;
  const saved = parseJson(readEntry(file) ?? "");
  if (!isRecord(saved) || (discovery.value.approvalGeneration !== undefined && saved.generation !== discovery.value.approvalGeneration)
    || !isRecord(saved.target) || typeof saved.generation !== "string"
    || typeof saved.target.head !== "string" || !fullCommit(saved.target.head)) return stale;
  const source = pickupSource(saved);
  if (source?.plan.kind !== "files" || source.originKey !== origin) return stale;
  const { generation } = saved;
  const target = { ...live, head: saved.target.head, ...(saved.target.fresh === true && { fresh: true as const }) };
  const op = entryOperation({ cwd, target, runtime: "codex", generation, plan: source.plan, shared: true }, saved, native);
  if (!op || !validOperation(op)) return stale;
  const runner = systemRunner;
  const entry = originalProof(cwd, op, { ...native, runner });
  if (!entry?.current()) return stale;
  const { receipt } = entry;
  const marker = JSON.stringify({ schema: 1, binding: receipt.binding, nonce: receipt.nonce, head: live.head, plan: source.plan });
  if (docs === "branch" && readEntry(file + ".handoff") === marker) {
    const floor = previousFloor(stateDirIn(common, "writer-floor.json"), { generation, originKey: origin }, installations);
    if (!floor) return stale;
    if (!isDeepStrictEqual(floor.previous, installations)) {
      const moved = relocateMissingRoot(floor.text, generation, installations, origin);
      const why = moved ? "One package moved. The prior handoff approval still requires its original path."
        : "The installed packages differ from the pair recorded for this handoff.";
      return { ok: false, reason: [
        why, "Keep the claim and checkout intact. Do not resend the commits or edit the writer record.",
        "Restore the exact versions, contents and paths recorded in .git/spec-board/writer-floor.json.",
        "In the original Codex session, request “handoff " + spec + " " + phase + "” again and approve only a verified release.",
      ].join(" ") } as const;
    }
  }
  const request = { action: "handoff", generation, target, receipt } as const;
  const prior = () => previousTurn({ selection, common, holder, request }, file, readEntry(file + ".installed"));
  const entryTurn = prior();
  if (!entryTurn || entryTurn === captured.originalTurn || entryTurn === captured.selectionId) return stale;
  const history = fresh ? await priorBranchApproval(discovery.value, entryTurn) : undefined;
  if (fresh && !history) return stale;
  const intact = () => unchanged() && entry.current() && readEntry(file + ".handoff") === marker && prior() === entryTurn
    && (!history || history.intact());
  const current = async () => intact() && await codexTurn(selection, entryTurn) && (await captured.refresh()).ok
    && (!history || await history.current());
  if (!await current()) return stale;
  const readers = cycleReaders({ selection, holder, common, request: { ...request, executionPath } }, {
    native: managedReaders, runner, current, readHost: installedWriterHost(input, discovery.value.catalogs),
  });
  let active: ReturnType<typeof readers> | undefined;
  const deps: OwnershipDeps = {
    runner, holder, own, now: () => new Date().toISOString(),
    verifyWriter: verifyLease => intact()
      ? verifyWriter({ projectDir: cwd, own, runner, verifyLease, installations, inspectCandidate }, generation) : stale,
    async read() {
      const fresh = await (active ??= readers(cwd, "codex"));
      return fresh.ok ? fresh.value.read() : fresh;
    },
  };
  if (docs === "branch") {
    if (op.action !== "confirm" || op.confirmation.recordHead !== null || !fullCommit(op.confirmation.main)
      || target.fresh || receipt.registration.kind !== "skipped" || receipt.registration.reason !== "branch"
      || readEntry(file + ".ticks") !== undefined) return stale;
    const { main } = op.confirmation;
    const { head, defaultBranch } = live;
    const folder = resolveSpec(cwd, spec);
    if (typeof folder === "string") return stale;
    const path = relative(cwd, join(folder.dir, phaseInFlightFile(phase)));
    const bytes = git.run(["--no-replace-objects", "cat-file", "blob", head + ":" + path]);
    if (bytes.code || bytes.stderr || !bytes.stdout) return stale;
    const note = bytes.stdout;
    const plan = source.plan;
    const original = { ...base, generation, target, plan, head, note, receipt, action: "handoff" } as const;
    let releaseQuestion: string | undefined;
    const approved = async () => {
      const files = verifiedFiles(git, cwd, { entry: file, claude: false, ticks: false },
        { target, entry, note, head, main, approvedMain: main });
      if (!files || files.path !== path || files.commits.length !== 2 || readEntry(file + ".ticks") !== undefined) return false;
      const question = publicationQuestion({ request: original, selection, entryTurn, holder, common, path },
        { commits: files.commits, main, board: null }, history?.prior ?? captured);
      if (!history) return captured.matchesQuestion(question) && await current();
      if (!history.matches(question) || !await current()) return false;
      const prompt = history.question({ head, work: files.commits[0]!.sha, main, path, note });
      if (releaseQuestion !== undefined && releaseQuestion !== prompt) return false;
      releaseQuestion = prompt;
      return stage === "question" || captured.matchesQuestion(prompt);
    };
    if (!await approved()) return stale;
    const preview = await previewOwnership(cwd, { action: "release", spec, phase }, deps);
    if (!preview.ok || !entry.proof.matchesClaim(preview.value)) return stale;
    const approvedHeads = { branch: target.head, main, board: null };
    const operation = { spec, phase, head, docs, defaultBranch, plan, note, expected: preview.value, approvedHeads } as const;
    if (stage === "question") {
      const inspected = await inspectPublishedBranch(cwd, generation, operation, deps, approved);
      if (!inspected.ok || !releaseQuestion || !await current()) return stale;
      return { ok: true, value: { kind: "release-only", plan: "files", question: releaseQuestion } } as const;
    }
    return finishPublishedBranch(cwd, generation, operation, deps, approved);
  }
  return resumePublishedHandoff(cwd, { spec, phase, generation }, deps, peerBinding, async (attempt, publish) => {
    const { head, note, expected, approvedHeads } = attempt;
    if (!note || !approvedHeads || approvedHeads.branch !== target.head || !entry.proof.matchesClaim(expected)
      || !isDeepStrictEqual(attempt, { spec, phase, head: live.head, defaultBranch: live.defaultBranch, docs: "main",
        plan: source.plan, expected, approvedHeads, note }) || !await current()) return false;
    const history = { entry: file, claude: false, ticks: readEntry(file + ".ticks") !== undefined };
    return completedFiles(git, cwd, history, { target, entry, note, head, main: publish, approvedMain: approvedHeads.main });
  });
}
