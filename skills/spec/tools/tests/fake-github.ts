import type { AsyncRunner, RunResult, Runner } from "../core/run";
import { ghPrsAnswer } from "./pr-factories";
import type { TestRepo } from "./git-repo";

interface Pull {
  number: number;
  state: "OPEN" | "MERGED" | "CLOSED";
  headRefName: string;
  baseRefName: string;
  title: string;
  body: string;
  isDraft: boolean;
  labels: { name: string }[];
  reviewDecision: string;
  headRefOid: string;
  mergeCommit: { oid: string } | null;
  closedAt: string | null;
  mergedAt: string | null;
}

const ENDED = "2026-12-30T10:00:00Z";
const ok = (stdout: string): RunResult => ({ code: 0, stdout, stderr: "" });

// GitHub for one origin: a PR created here is found, listed, merged or closed afterwards, and its head follows the
// branch while it is open. Git itself runs for real.
export function fakeGithub(repo: TestRepo, git: Runner, first = 42) {
  const pulls: Pull[] = [];
  const reviews: Record<string, unknown>[] = [];
  const control: { down?: true; loseCreate?: true; beforeCreate?: () => void } = {};
  const tip = (branch: string) => repo.git("ls-remote", "origin", `refs/heads/${branch}`).split("\t")[0] ?? "";
  const shown = (pull: Pull) => {
    if (pull.state === "OPEN") pull.headRefOid = tip(pull.headRefName);
    return { ...pull, url: `https://github.com/acme/app/pull/${pull.number}`, mergeable: "MERGEABLE", mergeStateStatus: "CLEAN", isCrossRepository: false, statusCheckRollup: [] };
  };
  const find = (target = "") => pulls.findLast((pull) => String(pull.number) === target || pull.headRefName === target);
  const value = (argv: readonly string[], flag: string) => argv[argv.indexOf(flag) + 1] ?? "";

  const gh = (argv: readonly string[]): RunResult => {
    if (control.down) return { code: 1, stdout: "", stderr: "error connecting to api.github.com" };
    const [, area, action, target] = argv;
    if (area === "repo") return ok("main\n");
    if (area === "api" && action === "graphql") {
      const asked = [...argv.join(" ").matchAll(/pullRequest\(number:(\d+)\)/g)].map((match) => String(match[1]));
      return { ...ok(""), ...ghPrsAnswer(Object.fromEntries(asked.map((number) => { const pull = find(number); return [Number(number), pull ? shown(pull) : null]; }))) };
    }
    if (area === "api" && action?.includes("/reviews")) return ok(JSON.stringify([reviews]));
    if (area !== "pr") return { code: 1, stdout: "", stderr: "not faked" };
    if (action === "view") {
      const pull = find(target);
      return pull ? ok(JSON.stringify(shown(pull))) : { code: 1, stdout: "", stderr: `no pull requests found for branch "${target}"` };
    }
    if (action === "list") return ok(JSON.stringify(pulls.filter((pull) => value(argv, "--state") === "all" || pull.state === "OPEN").map(shown)));
    if (action !== "create") return { code: 1, stdout: "", stderr: "not faked" };
    control.beforeCreate?.();
    const head = value(argv, "--head");
    if (pulls.some((pull) => pull.headRefName === head && pull.state === "OPEN")) return { code: 1, stdout: "", stderr: "a pull request already exists" };
    const number = first + pulls.length;
    pulls.push({ number, state: "OPEN", headRefName: head, baseRefName: value(argv, "--base"), title: value(argv, "--title"), body: value(argv, "--body"), isDraft: argv.includes("--draft"),
      labels: [], reviewDecision: "", headRefOid: tip(head), mergeCommit: null, closedAt: null, mergedAt: null });
    return control.loseCreate ? { code: 1, stdout: "", stderr: "unexpected EOF" } : ok(`https://github.com/acme/app/pull/${number}\n`);
  };
  const runner: Runner = { run: (argv, options) => argv[0] === "gh" ? gh(argv) : git.run(argv, options) };
  const asyncRunner: AsyncRunner = { run: async (argv, options) => runner.run(argv, options) };
  const end = (number: number, state: "MERGED" | "CLOSED", mergeCommit?: string) => {
    const pull = find(String(number));
    if (!pull) throw new Error(`no PR #${number}`);
    shown(pull);
    Object.assign(pull, { state, closedAt: ENDED, ...(mergeCommit && { mergedAt: ENDED, mergeCommit: { oid: mergeCommit } }) });
  };
  return {
    pulls, reviews, control, runner, asyncRunner,
    label: (number: number, name: string) => void find(String(number))?.labels.push({ name }),
    close: (number: number) => end(number, "CLOSED"),
    // Somebody presses the button on github.com.
    squash(number: number): void {
      const pull = find(String(number));
      if (!pull) throw new Error(`no PR #${number}`);
      repo.git("fetch", "-q", "origin");
      repo.git("pull", "-q", "--no-rebase", "--no-edit", "origin", "main");
      repo.git("merge", "-q", "--squash", `origin/${pull.headRefName}`);
      repo.commitAll(`${pull.title} (#${number})`);
      repo.git("push", "-q", "origin", "main");
      end(number, "MERGED", repo.git("rev-parse", "HEAD"));
    },
  };
}
