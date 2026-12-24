import { bringCommit } from "../core/bring-commit";
import { gitAt } from "../core/git";
import type { Result } from "../core/result";
import type { AsyncRunner, Runner } from "../core/run";
import { storedTip } from "../record/confirmed";
import { gitRecordPort } from "../record/ref";
import { openUpkeep, type OpenUpkeep } from "../sync/keep-current";
import { RETRY_MS } from "../sync/rules";
import type { BoardHistory, BoardStep } from "./landed";

export type AskRemote = (commonDir: string) => Promise<Result<BoardHistory>>;

// Longer than a round of somebody else takes.
const PATIENCE_MS = 30_000;

// Reads the board and the claims into the hub now, and answers with the board's history. Refused when the remote didn't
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
      return tip.ok ? boardHistory(commonDir, runner, tip.value) : tip;
    } finally {
      close();
    }
  };
}

function boardHistory(commonDir: string, runner: Runner, tip: string | undefined): Result<BoardHistory> {
  const nothing = new Map<string, string>();
  if (tip === undefined) return { ok: true, value: { since: () => ({ before: nothing, steps: [] }), read: () => "" } };
  const git = gitAt(commonDir, runner), port = gitRecordPort(git);
  if (!port || !bringCommit(git, tip)) return { ok: false, reason: "the board's newest version can't be read" };
  const must = <T>(read: Result<T>): T => {
    if (!read.ok) throw Error(read.reason);
    return read.value;
  };
  const log = (...args: string[]) => must(git.out(["-c", "log.showRoot=true", "log", "--first-parent", "--reverse", ...args, "--"]));
  return { ok: true, value: {
    since(second) {
      // The clocks of two people differ, so a later commit can say an earlier time.
      const first = log("--format=%ct %P", tip).split("\n").map((line) => line.split(" ")).find(([made]) => made && Number(made) >= second);
      if (!first) return { before: nothing, steps: [] };
      const [, parent] = first;
      const steps = log("--raw", "--no-renames", "--no-abbrev", "--format=%x1e%ct", parent ? `${parent}..${tip}` : tip);
      return { before: parent ? must(port.blobIdsByPath(parent)) : nothing, steps: steps.split("\x1e").slice(1).map(stepOf) };
    },
    read: (version) => must(port.readBlob(version)),
  } };
}

// `:<mode> <mode> <version> <version> <what>\t<path>` for each document. One that is gone has only zeros.
function stepOf(entry: string): BoardStep {
  const [second, ...documents] = entry.split("\n").filter(Boolean);
  return { second: Number(second), changed: new Map(documents.map((line) => {
    const [facts = "", path = ""] = line.split("\t"), version = facts.split(" ")[3];
    return [path, version === undefined || /^0+$/.test(version) ? undefined : version];
  })) };
}
