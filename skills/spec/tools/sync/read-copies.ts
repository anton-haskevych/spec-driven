import { FETCH_COMMITS } from "../core/bring-commit";
import { gitFailureReason, type Git } from "../core/git";
import { NETWORK } from "../core/remote-push";
import type { Result } from "../core/result";
import type { AsyncRunner } from "../core/run";
import { readSavedCopy, SAVED_REFS, type SavedCopy } from "../sessions/saved-copy";

// Copies of unsaved work, as the remote has them. Rounds don't ask for these.

export interface CopyRef { phase: string; sha: string }
export interface FoundCopy extends SavedCopy, CopyRef {}

// Only what there is. Nothing is fetched yet.
export async function listCopies(network: AsyncRunner, cwd: string, spec: string): Promise<Result<CopyRef[]>> {
  const under = `${SAVED_REFS}/${spec}/`, listed = await network.run(["git", "ls-remote", "origin", `${under}*`], { ...NETWORK, cwd });
  if (listed.code !== 0) return { ok: false, reason: gitFailureReason(listed.stderr) || `git ls-remote exit ${listed.code}` };
  return { ok: true, value: listed.stdout.split("\n").flatMap((line) => {
    const [sha = "", ref = ""] = line.split("\t"), [phase] = ref.slice(under.length).split("/");
    return ref.startsWith(under) && phase ? [{ phase, sha }] : [];
  }) };
}

const LARGE: typeof NETWORK = { ...NETWORK, timeoutMs: 60_000 };

// With everything that is in them, newest first.
export function readCopies(git: Git, refs: readonly CopyRef[]): Result<FoundCopy[]> {
  if (!refs.length) return { ok: true, value: [] };
  const fetched = git.run([...FETCH_COMMITS, "--stdin", "origin"], { ...LARGE, stdin: refs.map(({ sha }) => `${sha}\n`).join("") });
  if (fetched.code !== 0) return { ok: false, reason: gitFailureReason(fetched.stderr) || `git fetch exit ${fetched.code}` };
  const found = refs.flatMap((ref): FoundCopy[] => {
    const message = git.out(["log", "-1", "--format=%B", ref.sha]), said = message.ok ? readSavedCopy(message.value) : undefined;
    return said ? [{ ...said, ...ref }] : [];
  });
  return { ok: true, value: found.toSorted((a, b) => Date.parse(b.at) - Date.parse(a.at)) };
}
