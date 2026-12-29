import { expect } from "bun:test";
import { join } from "node:path";
import { writeFileSync } from "node:fs";
import { planCommand } from "../commands/plan";
import type { Runner } from "../core/run";
import { RECORD_LAYOUT, RECORD_REF, RECORD_TRACKING_REF } from "../record/layout";
import { serializeDoc } from "../record/document";
import type { FileChange } from "../core/land-on-ref";
import type { RecordPort } from "../record/ref";

interface WorkingCopy {
  dir: string;
  git(...args: string[]): string;
}
interface TestRepo extends WorkingCopy {
  root: string;
  origin: string;
  write(path: string, text: string): void;
  commitAll(message: string): void;
}
import { joinedDocs, phaseDoc } from "./record-factories";
import { joinedFiles, withSettings } from "./tree";

interface Review {
  repo: TestRepo;
  peer: WorkingCopy;
  runner: Runner;
  refresh(dir: string, now: Date): Promise<unknown>;
  land(changes: readonly FileChange[]): string;
}

export async function reviewInPlace({ repo, peer, runner, refresh, land }: Review) {
  const phases = [phaseDoc()];
  withSettings(repo);
  joinedFiles(repo, phases);
  repo.commitAll("guidance");
  repo.git("push", "-q", "origin", "main");
  const main = repo.git("rev-parse", "HEAD");
  repo.write("private.txt", "unrelated");
  repo.commitAll("local work");
  const local = repo.git("rev-parse", "HEAD");
  const initial = land(Object.entries(joinedDocs("alpha", phases, { layout: RECORD_LAYOUT })).map(([path, doc]) => ({ path, text: serializeDoc(doc) })));
  await refresh(peer.dir, new Date());
  const file = join(repo.root, "revision.json");
  const args = ["revise", "alpha", "--file", file];
  const draft = { planVersion: 1, changes: [{ changeTask: { phase: "1", action: "add", texts: ["Review once"] } }] };
  writeFileSync(file, JSON.stringify(draft));
  const calls: string[][] = [];
  let advanced: string | undefined;
  const observed: Runner = { run(argv, options) {
    calls.push([...argv]);
    const result = runner.run(argv, options);
    if (!advanced && argv[1] === "ls-remote" && argv.includes(RECORD_REF))
      advanced = land([{ path: "peer.json", text: serializeDoc({ kept: true }) }]);
    return result;
  } };
  const deps = { runner: observed, asyncRunner: { run: async (...params: Parameters<Runner["run"]>) => observed.run(...params) }, now: () => new Date(), env: {} };
  const preview = await planCommand(repo.dir, args, deps);
  expect(preview).toContain("Review once");
  const network = () => calls.filter(([, verb]) => verb && ["clone", "fetch", "ls-remote", "push"].includes(verb));
  expect(network()).toEqual([]);
  expect(repo.git("for-each-ref", RECORD_TRACKING_REF)).toBe("");
  expect(runner.run(["git", "cat-file", "-e", initial], { cwd: repo.dir }).code).not.toBe(0);
  writeFileSync(file, preview);
  expect(await planCommand(repo.dir, [...args, "--apply"], deps)).toContain("confirmed");
  expect(advanced).toBeDefined();
  expect(repo.git("--git-dir", repo.origin, "rev-parse", RECORD_REF + "^")).toBe(advanced!);
  expect(repo.git("--git-dir", repo.origin, "show", RECORD_REF + ":peer.json")).toContain("kept");
  expect(repo.git("--git-dir", repo.origin, "show", RECORD_REF + ":specs/alpha/phases/1.json").match(/Review once/g)).toHaveLength(1);
  expect(repo.git("rev-parse", "HEAD")).toBe(local);
  expect(repo.git("--git-dir", repo.origin, "rev-parse", "main")).toBe(main);
  const pushes = network().filter(argv => argv[1] === "push");
  const publications = pushes.filter(args => args.includes("--atomic"));
  const leases = publications.map(args => args.find(arg => arg.startsWith("--force-with-lease=" + RECORD_REF + ":")));
  expect(leases).toEqual([initial, advanced].map(tip => "--force-with-lease=" + RECORD_REF + ":" + tip));
  expect(pushes.filter(args => !args.includes("--atomic")).map(args => args.slice(args.indexOf("origin") + 1)))
    .toEqual([[expect.stringMatching(/^:refs\/spec-claims\//)]]);
  expect(network().some(argv => argv[1] === "clone")).toBeFalse();
  expect(calls.filter(argv => argv[1] === "fetch").map(argv => argv.at(-1))).toEqual([initial, advanced!]);
}

export function changedDestination(repo: TestRepo, peer: WorkingCopy, port: RecordPort) {
  const tip = port.fetchTip();
  if (tip.kind !== "at") throw Error(tip.kind);
  peer.git("fetch", "-q", "origin", tip.sha + ":" + RECORD_REF);
  const commit = port.commit(tip, [{ path: "wrong.json", text: "{}" }], "must stay here");
  if (!commit.ok) throw Error(commit.reason);
  repo.git("remote", "set-url", "--push", "origin", peer.dir);
  try {
    expect(port.push(commit.value, tip).kind).not.toBe("pushed");
    expect(peer.git("rev-parse", RECORD_REF)).toBe(tip.sha);
    expect(repo.git("--git-dir", repo.origin, "rev-parse", RECORD_REF)).toBe(tip.sha);
  } finally {
    repo.git("config", "--unset-all", "remote.origin.pushurl");
    peer.git("update-ref", "-d", RECORD_REF);
  }
}
