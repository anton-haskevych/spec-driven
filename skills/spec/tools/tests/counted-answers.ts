import { join } from "node:path";
import { gitCommand } from "../core/git-process";
import type { RunResult } from "../core/run";
import { fakeHistory } from "./fake-history";
import type { FakeRecord } from "./fake-record";
import { MERGED_AT, ROOT, type MergedWork } from "./merged-work";
import { STUB_ORIGIN } from "./stub-runner";

// What Git, the board's ref and GitHub answer about merged work. Every question is counted.

const said = (stdout: string): RunResult => ({ code: 0, stdout, stderr: "" });

type Counts = Record<string, number>;
const count = (counts: Counts, what: string) => { counts[what] = (counts[what] ?? 0) + 1; };

export function madeUpGit(root: string, works: readonly MergedWork[]) {
  const asked: Counts = {}, files = new Map(works.flatMap((work) => work.files));
  const history = fakeHistory(new Map<string, readonly string[]>([[ROOT, []], ...works.flatMap(({ parents }) => parents)]), undefined, files), { parents, refs } = history;
  const origin = "refs/remotes/origin/main", main = () => refs.get(origin)!;
  const land = (merge: string) => { parents.set(merge, [main()]); refs.set(origin, merge); };
  const merges = (these: readonly MergedWork[]) => { for (const { merge } of these) land(merge); };
  refs.set(origin, ROOT);
  merges(works.filter(({ onMain }) => onMain));
  const late = works.filter(({ onMain }) => !onMain);
  for (const { merge } of late) parents.set(merge, [main()]);
  const state: { fails?: string; diesAfter?: number; hangsOn?: string; took?: (isHung: boolean) => void } = {};
  const isAbout = (kind: string, argv: readonly string[]) => works.some(({ spec, work, head, merge }) => spec.startsWith(`${kind}-`) && argv.some((word) => [work, head, merge].some((commit) => word.startsWith(commit))));
  const fetched = (ref: string) => {
    for (const { head, work, number } of works) if (`refs/pull/${number}/head` === ref) { parents.set(work, [ROOT]); parents.set(head, [work]); }
    return said("");
  };
  return {
    asked, main, state, clone: history.clone,
    arrive(kind: string) { for (const { head, work } of works.filter(({ spec }) => spec.startsWith(`${kind}-`))) { parents.set(work, [ROOT]); parents.set(head, [work]); } },
    moves() { merges(late.splice(0)); return main(); },
    goesBack(to: number) {
      const before = [...history.reach([main()])];
      refs.set(origin, before[to % before.length]!);
      return main();
    },
    gets(commit: string) { land(commit); return commit; },
    answer(argv: readonly string[]) {
      const words = gitCommand(argv), [command = ""] = words;
      // Git's own files answer it, without a process (core/git-process.ts).
      if (words.includes("--git-common-dir")) return said(join(root, ".git"));
      if (state.diesAfter !== undefined && state.diesAfter-- === 0) throw Error("killed");
      count(asked, command);
      const isHung = state.hangsOn !== undefined && isAbout(state.hangsOn, words);
      state.took?.(isHung);
      if (isHung || command === state.fails) return { code: 124, stdout: "", stderr: "timed out after 20000 ms" };
      const known = history.answer(argv);
      if (known) return known;
      if (command === "fetch") return fetched(words.at(-1)!);
      if (command === "ls-remote" && words.includes("--symref")) return said(`ref: refs/heads/main\tHEAD\n${main()}\tHEAD\n`);
      if (command === "remote") return said(STUB_ORIGIN);
      return words.includes("--show-prefix") ? said("") : undefined;
    },
  };
}

// Each of these is at least one process of the real port.
export function countedRecord(port: FakeRecord) {
  const asked: Counts = {};
  const { fetchTip, blobIdsByPath, readBlob, readBlobs } = port;
  Object.assign(port, {
    fetchTip: () => (count(asked, "fetchTip"), fetchTip()),
    blobIdsByPath: (tip: string) => (count(asked, "blobIdsByPath"), blobIdsByPath(tip)),
    readBlob: (version: string) => (count(asked, "readBlob"), readBlob(version)),
    readBlobs: (versions: readonly string[]) => (count(asked, "readBlobs"), readBlobs(versions)),
  });
  return { asked, port };
}

// It merged every PR. No workflow ran for any of them, until told otherwise.
export function madeUpGitHub(works: readonly MergedWork[]) {
  const asked: Counts = {};
  const state: { isSilent?: boolean; release?: "pending" | "success"; duringNext?: () => void } = {};
  const runsOf = (sha: string) => state.release === undefined ? { total_count: 0, workflow_runs: [] } : { total_count: 1, workflow_runs: [{
    id: 1, workflow_id: 2, name: "Publish", head_sha: sha, head_branch: "main", run_started_at: MERGED_AT, ...(state.release === "success" ? { status: "completed", conclusion: "success" } : { status: "in_progress", conclusion: null }),
  }] };
  return {
    asked, state,
    answer(argv: readonly string[]) {
      const happens = state.duringNext;
      delete state.duringNext;
      happens?.();
      const path = argv.find((word) => word.startsWith("repos/"))?.slice("repos/o/r/".length) ?? "";
      const [, number, part] = /^pulls\/(\d+)(\/files)?/.exec(path) ?? [], work = works.find((each) => each.number === Number(number));
      count(asked, work ? "pulls" : "runs");
      if (state.isSilent) return { code: 1, stdout: "", stderr: "timed out" };
      if (path.startsWith("actions/runs?")) return said(JSON.stringify([runsOf(/head_sha=(\w+)/.exec(path)![1]!)]));
      if (!work) return undefined;
      const { head, merge } = work, files = work.files[0]![1];
      return said(JSON.stringify(part ? [files.map((filename) => ({ filename, status: "modified" }))]
        : { number: work.number, merged: true, merge_commit_sha: merge, base: { ref: "main" }, head: { sha: head }, merged_at: MERGED_AT, changed_files: files.length }));
    },
  };
}
