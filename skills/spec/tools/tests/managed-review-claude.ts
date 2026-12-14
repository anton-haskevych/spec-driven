import { realpathSync } from "node:fs";
import { join } from "node:path";
import { createExclusive } from "../claims/atomic-file";
import { managedStatus } from "../commands/managed-status";
import { systemAsyncRunner, systemRunner, type RunOptions } from "../core/run";
import { SPEC_NAME } from "../launch/title";
import { captureActiveClaude } from "../runtime/claude/active-capture";
import type { ClaudePairedDeps } from "../runtime/claude/paired-entry";
import { activeReviewAuthor, managedReviewScope, type ManagedReviewAuthor, type ManagedReviewAuthority, type ReviewHost } from "../runtime/codex/managed-review";
import { publishedReviewPlan } from "../runtime/codex/managed-review-plan";
import { connectReadOnly } from "../runtime/codex/transport";
import { defaultClaudeHome } from "../sessions/live";
import { procStartDirs } from "../sessions/procfs";
import { noPullRequests, proofCatalogs, proofProjectAt, ProofRefusal } from "./installed-file-proof-catalogs";
import { reviewApproval } from "./managed-review-approval";
import type { ReviewTrial } from "./managed-review-controller";

type Approved = Extract<ReturnType<typeof reviewApproval>, { kind: "approved" }>;
const verified = new WeakMap<ManagedReviewAuthor, Approved>();

function checkNativeHome(home: string) {
  const sessions = join(home, "sessions");
  if (process.env.CLAUDE_CONFIG_DIR !== undefined || home !== defaultClaudeHome({})
    || realpathSync.native(home) !== home || realpathSync.native(sessions) !== sessions)
    throw new ProofRefusal("Use the active SDK's physical default Claude home.");
}

// A fixture author with matching fields must never gain a native transcript reader.
export function verifiedSdkTurns(author: ManagedReviewAuthor, decision: ManagedReviewAuthority) {
  const approval = verified.get(author);
  if (!approval) return;
  if (approval.decision !== decision) throw new ProofRefusal("Verify the original SDK approval.");
  checkNativeHome(author.home);
  return approval.readTurns;
}

// Dedicated preload process only. Keep the authenticated SDK's default HOME.
// Use the marked file-proof layout, verified writer floor and isolated
// installer catalogs. Keep Claude busy.
// In the same SDK session save the actual init in <root>/claude-init.json.
// Run bun --preload <tools>/tests/installed-claude-review.ts <tools>/spec.ts context -
// with stdin "review <spec>", PROOF_SOURCE=sdk, the five file-proof variables
// below and PROOF_STEP=plan, invite, confirm on successive turns (one Bash call per turn).
// Echo each question verbatim as the sole final. Before each next call retain
// the independently approved SDK events in claude-{accept-plan,invite-review}.json
// as { action, approved: true, head, request, tool, assistant, result, reply }.
// For pickup use a controller preload importing withClaudeReview on confirm.
// Pass trial.input unchanged, retain trial.select in this process and close
// the receiver inside the callback. Never reconstruct a trial from stdout.
export async function withClaudeReview<T>(receive: (trial: ReviewTrial) => Promise<T>) {
  const env = process.env;
  const { PROOF_ROOT: root, PROOF_STEP: step } = env;
  const args = [env.PROOF_CODEX_HOME, env.PROOF_SOCKET, env.PROOF_CLAUDE_HOME, env.PROOF_REVISION, root];
  const home = defaultClaudeHome({});
  if (!root || env.CODEX_THREAD_ID || env.PROOF_SOURCE !== "sdk" || !args.every((a): a is string => !!a)
    || env.CLAUDE_CONFIG_DIR !== undefined || root === home || root.startsWith(home + "/")
    || (step !== "plan" && step !== "invite" && step !== "confirm")) throw new ProofRefusal("Verify the private SDK pilot.");
  const request = (await Bun.stdin.text()).replace(/\n$/, "");
  const spec = request.slice("review ".length);
  if (!SPEC_NAME.test(spec) || request !== "review " + spec) throw new ProofRefusal("Expected review <spec>.");
  const bound = await proofCatalogs(args, "claude");
  if (!bound) throw new ProofRefusal("Verify the private catalogs.");
  const { cwd, catalogs, key } = bound;
  const original = { ...systemRunner };
  const asyncOriginal = { ...systemAsyncRunner };
  let author: ReviewHost | undefined;
  try {
    noPullRequests();
    const sync = systemRunner.run;
    const asyncRun = systemAsyncRunner.run;
    const guard = (argv: readonly string[], options?: RunOptions) => {
      if (argv[0] !== "git") return options;
      if (argv.includes("push")) throw new ProofRefusal("Invitation cannot publish.");
      if (argv.includes("fetch") || argv.includes("ls-remote")) {
        const project = proofProjectAt(root, cwd, env, original);
        if (project.key !== key || options?.cwd !== cwd || (!argv.includes("origin") && !argv.includes(project.origin)))
          throw new ProofRefusal("Origin changed.");
      }
      return { ...options, env: { ...options?.env, GIT_ALLOW_PROTOCOL: "file", GIT_NO_LAZY_FETCH: "1", GIT_NO_REPLACE_OBJECTS: "1" } };
    };
    systemRunner.run = (argv, options) => sync(argv, guard(argv, options));
    systemAsyncRunner.run = (argv, options) => asyncRun(argv, guard(argv, options));
    const deps: ClaudePairedDeps = {
      capture: {
        claudeHome: home, runner: systemRunner, marketplace: catalogs.claude,
        entry() {
          checkNativeHome(home);
          return { cwd: process.cwd(), argv: Bun.argv, main: Bun.main, env };
        },
      },
      managed: { env, runner: systemRunner, asyncRunner: systemAsyncRunner, connect: connectReadOnly, claudeHome: home, startDirs: procStartDirs() },
      codex: catalogs.codex,
    };
    const active = await captureActiveClaude(AbortSignal.timeout(5000), deps.capture);
    if (!active.ok) throw new ProofRefusal(active.reason);
    author = await activeReviewAuthor(deps);
    if (!author || author.home !== home || author.caller.common !== join(cwd, ".git") || author.pin.originKey !== key)
      throw new ProofRefusal("Cannot verify the active Claude writer.");
    const read = await author.read();
    if (!read.ok) throw new ProofRefusal(read.reason);
    const scope = managedReviewScope(spec, author, read.value);
    if (!scope) throw new ProofRefusal("Cannot bind the published review scope.");
    const approval = reviewApproval(root, active.value, author, scope, step);
    if (approval.kind === "question") {
      const status = await managedStatus(cwd, { spec }, { ...author, read: async () => read });
      if (!status.ok || !await publishedReviewPlan(bound.git, scope.publication, read.value.plans))
        throw new ProofRefusal("Cannot verify the published plan.");
      return approval;
    }
    const { inviteReviewTrial } = await import("./managed-review-controller");
    verified.set(author, approval);
    const trial = await inviteReviewTrial(root, spec, author, approval.decision);
    // One released brief per approval, even across simultaneous preloads.
    // Lost output requires reconciliation, never an automatic second invite.
    const spent = join(root, "claude-review-" + trial.invitation.reviewTurn + ".used");
    if (proofProjectAt(root, cwd, env, original).key !== key || !createExclusive(spent, scope.publication.head, crypto.randomUUID()))
      throw new ProofRefusal("Preserve the original invitation and reconcile its pickup.");
    return await receive(trial);
  } finally {
    if (author) verified.delete(author);
    systemRunner.run = original.run;
    systemAsyncRunner.run = asyncOriginal.run;
    bound.close();
  }
}
