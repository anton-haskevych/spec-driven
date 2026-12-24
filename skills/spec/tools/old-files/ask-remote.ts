import { bringCommit } from "../core/bring-commit";
import { gitAt } from "../core/git";
import type { Result } from "../core/result";
import type { AsyncRunner, Runner } from "../core/run";
import { storedTip } from "../record/confirmed";
import { gitRecordPort } from "../record/ref";
import { readRecordSnapshot, viewOfTexts } from "../record/view";
import { openUpkeep, type OpenUpkeep } from "../sync/keep-current";
import { RETRY_MS } from "../sync/rules";
import type { BoardStep } from "./landed";

export type AskRemote = (commonDir: string) => Promise<Result<readonly BoardStep[]>>;

// Longer than a round of somebody else takes.
const PATIENCE_MS = 30_000;

// Reads the board and the claims into the hub now, and answers with the board's commits. Refused when the remote didn't
// answer: what the hub has can be older than what is compared with it.
export function askRemote(runner: Runner, network: AsyncRunner, open: OpenUpkeep = openUpkeep): AskRemote {
  return async (commonDir) => {
    const upkeep = open(commonDir, runner, network);
    if (!upkeep.ok) return upkeep;
    const { hub, project, refresh, freshness, close } = upkeep.value;
    try {
      if (!await refresh({ every: 0, after: Date.now() - 1, patience: PATIENCE_MS, pulls: Infinity, writes: false })) {
        const seen = freshness();
        const { tried = 0, problem } = seen.ok ? seen.value : {};
        // Nobody asks again for a minute after a failure. An older one is no answer to this question.
        return { ok: false, reason: (Date.now() - tried < RETRY_MS && problem?.text) || "it could not be read" };
      }
      const tip = storedTip(hub, project);
      return tip.ok ? boardSteps(commonDir, runner, tip.value) : tip;
    } finally {
      close();
    }
  };
}

function boardSteps(commonDir: string, runner: Runner, tip: string | undefined): Result<readonly BoardStep[]> {
  if (tip === undefined) return { ok: true, value: [] };
  const git = gitAt(commonDir, runner), port = gitRecordPort(git);
  if (!port || !bringCommit(git, tip)) return { ok: false, reason: "the board's newest version can't be read" };
  const log = git.out(["log", "--reverse", "--first-parent", "--format=%H %ct %P", tip, "--"]);
  if (!log.ok) return log;
  const must = <T>(read: Result<T>): T => {
    if (!read.ok) throw Error(read.reason);
    return read.value;
  };
  return { ok: true, value: log.value.split("\n").filter(Boolean).map((line): BoardStep => {
    const [commit = "", second, parent] = line.split(" ");
    let before: ReturnType<BoardStep["before"]> | undefined, after: ReadonlyMap<string, string> | undefined;
    return {
      second: Number(second),
      before: () => before ??= parent ? must(readRecordSnapshot(port, parent)) : viewOfTexts(new Map(), { kind: "absent" }),
      version: (path) => (after ??= must(port.blobIdsByPath(commit))).get(path),
    };
  }) };
}
