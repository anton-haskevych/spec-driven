import { FETCH_COMMITS, networkGit } from "../core/remote-git";
import { gitFailureReason, type Git } from "../core/git";
import { NETWORK } from "../core/remote-push";
import type { Result } from "../core/result";
import type { AsyncRunner } from "../core/run";
import { readSavedCopy, SAVED_REFS, type SavedCopy } from "../sessions/saved-copy";

// Copies of unsaved work. Whoever takes or restores one asks the remote. Whoever shows them goes by what a round listed.

export interface CopyRef { phase: string; sha: string }
export interface FoundCopy extends SavedCopy, CopyRef {}

// Only what there is. Nothing is fetched yet.
export async function listCopies(network: AsyncRunner, cwd: string, spec: string): Promise<Result<CopyRef[]>> {
  const under = `${SAVED_REFS}/${spec}/`, listed = await network.run(["git", "ls-remote", "origin", `${under}*`], { ...NETWORK, cwd });
  if (listed.code !== 0) return { ok: false, reason: gitFailureReason(listed.stderr) || `git ls-remote exit ${listed.code}` };
  return { ok: true, value: copiesIn(listed.stdout.split("\n").map((line) => line.split("\t")).map(([sha = "", ref = ""]) => [ref, sha]), spec) };
}

export function copiesIn(refs: Iterable<readonly [ref: string, sha: string]>, spec: string): CopyRef[] {
  const under = `${SAVED_REFS}/${spec}/`;
  return [...refs].flatMap(([ref, sha]) => {
    const [phase] = ref.slice(under.length).split("/");
    return ref.startsWith(under) && phase ? [{ phase, sha }] : [];
  });
}

const LARGE: typeof NETWORK = { ...NETWORK, timeoutMs: 60_000 };

// With everything that is in them, newest first.
export function readCopies(git: Git, refs: readonly CopyRef[]): Result<FoundCopy[]> {
  if (!refs.length) return { ok: true, value: [] };
  const fetched = networkGit(git).run([...FETCH_COMMITS, "--stdin", "origin"], { ...LARGE, stdin: refs.map(({ sha }) => `${sha}\n`).join("") });
  if (fetched.code !== 0) return { ok: false, reason: gitFailureReason(fetched.stderr) || `git fetch exit ${fetched.code}` };
  return { ok: true, value: copiesHere(git, refs) };
}

// Of commits that are in this clone.
export function copiesHere(git: Git, refs: readonly CopyRef[]): FoundCopy[] {
  const found = refs.flatMap((ref): FoundCopy[] => {
    const message = git.out(["log", "-1", "--format=%B", ref.sha]), said = message.ok ? readSavedCopy(message.value) : undefined;
    return said ? [{ ...said, ...ref }] : [];
  });
  return found.toSorted((a, b) => Date.parse(b.at) - Date.parse(a.at));
}
