import { realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { reviewTranscript } from "../runtime/claude/review-witness";
import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import { claudeOutput, type ReadFindingsInput } from "../runtime/claude/review-output";
import { openClaudeReviewReceipt, type ClaudeReceiptHost } from "../runtime/codex/managed-claude-receipt";
import { localRunner } from "../runtime/codex/planning-publication-git";
import type { PlanningTransition } from "../runtime/codex/planning-transition";
import { markedProject, proofProjectAt, ProofRefusal } from "./installed-file-proof-catalogs";

const refused = { ok: false, reason: "Verify the marked local pilot and the original Claude review caller." } as const;

// Import only. Keep both the original controller and the active preload witness.
// const opened = await openCheckedClaudeReview(root, transition, reviewTurn, host, readCurrent);
// const received = await opened.value.receive(readDelivery, witness, projectCouncil);
// const council = await received.panel.readCouncil(); // after panel.tasks
// const group = council.specialists(context); // stop on any unresolved council fork
// const complete = await group.readPanel(); // after group.tasks
// Stop on every refusal. For real forks present questions.join("\n").
// Record one choice per line. Prefix each rethink with its role and “ — ”.
// The final is JSON.stringify({ questions, artifact }) including agreed edits.
// Observe that final independently in readCurrent with its original ref, turn and promptId.
// const pending = await complete.prepare();
// await pending.value.commit();
// Only with a scoped disposable destination, preparePublication(), then send() once.
// After a lost reply use receive() alone.
export async function openCheckedClaudeReview(root: string, transition: PlanningTransition, reviewTurn: string,
  host: Omit<ClaudeReceiptHost, "readClaudeSynthesis" | "destination">, readCurrent: ReadFindingsInput, publication?: Runner) {
  try {
    const { cwd, legacyProjectDir: work } = transition;
    const isolated = { GIT_ALLOW_PROTOCOL: "file", GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };
    const local = localRunner(host.runner);
    const sandbox: Runner = { run: (argv, options) => local.run(argv, { ...options, env: { ...options?.env, ...isolated } }) };
    const project = () => proofProjectAt(root, cwd, { ...process.env, ...isolated }, sandbox);
    const { key, origin } = project();
    const check = () => {
      if (work !== join(root, "work") || realpathSync(work) !== work || realpathSync(join(work, ".git")) !== join(work, ".git")
        || project().key !== key) throw new ProofRefusal(refused.reason);
    };
    check();
    const runner: Runner = { run(argv, options) {
      if (!markedProject(root) || argv[0] !== "git" || ![work, cwd, origin].includes(options?.cwd ?? "")
        || argv.includes("push") || argv.includes("fetch")) throw new ProofRefusal(refused.reason);
      if (argv[1] === "add" || argv[1] === "commit") {
        check();
        if (options?.cwd !== work) throw new ProofRefusal(refused.reason);
      }
      return sandbox.run(argv, options);
    } };
    const destination = publication && { origin, runner: { run(argv, options) {
      if (!markedProject(root) || argv[0] !== "git" || options?.cwd !== work) throw new ProofRefusal(refused.reason);
      if (argv[1] === "fetch" || argv[1] === "push") {
        check();
        const url = gitAt(work, sandbox).out(["remote", "get-url", "--all", "origin"]);
        if (!url.ok || realpathSync(url.value) !== origin || (argv[1] === "push" && argv.at(-2) !== origin))
          throw new ProofRefusal(refused.reason);
      }
      return publication.run(argv, { ...options, env: { ...options.env, ...isolated } });
    } } satisfies Runner };
    return await openClaudeReviewReceipt(transition, reviewTurn, {
      ...host, runner, destination,
      async refreshSessions() { check(); return host.refreshSessions(); },
      readClaudeSynthesis(witness) {
        return claudeOutput(async (signal, stage) => {
          if (!markedProject(root)) return refused;
          const result = await witness(signal, stage);
          if (!result.ok || !result.value.file[0]) return refused;
          const { caller, request, file } = result.value;
          const home = dirname(dirname(dirname(file[0]!)));
          if (caller.cwd !== work || !home.startsWith(root + "/") || realpathSync(home) !== home) return refused;
          const actual = await reviewTranscript(home, caller, request, signal, stage);
          return actual && isDeepStrictEqual(actual, result.value) && markedProject(root)
            ? { ok: true, value: actual } : refused;
        }, readCurrent);
      },
    });
  } catch { return refused; }
}
