import { expect } from "bun:test";
import { existsSync, readFileSync, readdirSync, realpathSync, renameSync } from "node:fs";
import { join } from "node:path";
import { CLAIM_REFS, claimRef } from "../claims/remote-payload";
import { claimFile } from "../claims/store";
import type { Runner } from "../core/run";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { prBranch } from "../plan/docs/pr-doc";
import { phaseDocPath } from "../plan/kinds";
import { RECORD_REF } from "../record/layout";
import { listOutbox, outboxDir } from "../record/outbox";
import { legacyClaudeRef } from "../sessions/own";
import { sessionDocPath } from "../sessions/session-doc";
import type { TestRepo, WorkingCopy } from "./git-repo";
import { receiverTurns } from "./installed-claude-file-receiver";
import { seedParallel } from "./parallel-handoff";

const spec = "alpha";
const branch = prBranch(spec, "default");
const other = prBranch(spec, "B");

export function parallelPilot(repo: TestRepo, runner: Runner) {
  seedParallel(repo, runner, true, true);
  const peer = repo.clone("peer");
  peer.git("switch", "-q", "--track", "origin/" + other);
  return { peer, target: { branch } };
}

type Host = Pick<Parameters<typeof receiverTurns>[0], "turns" | "root"> & {
  pilot: WorkingCopy;
  peer: WorkingCopy;
  main: string;
  claude: string;
  codex: string;
  remote(...args: string[]): string;
  run(args: string[], deny?: boolean): Promise<Record<string, unknown>>;
};

export async function parallelProgress(host: Host) {
  const { pilot, peer, main, remote, run } = host;
  const first = legacyClaudeRef(host.claude);
  const second = { source: LOCAL_CODEX, id: host.codex };
  const a = claimRef(spec, "1"), b = claimRef(spec, "2");
  const refs = () => remote("show-ref");
  const sha = (ref: string) => remote("rev-parse", ref);
  const read = (path: string) => remote("show", RECORD_REF + ":" + path);
  const phase = (id: string) => JSON.parse(read(phaseDocPath(spec, id)));
  const session = (actor: typeof first) => JSON.parse(read(sessionDocPath(actor)));
  const claim = (ref: string) => JSON.parse(remote("log", "-1", "--format=%B", ref));
  const mirror = (copy: WorkingCopy, id: string) => claimFile(join(copy.dir, ".git/spec-board/claims"), spec, id);
  const floor = (copy: WorkingCopy) => readFileSync(join(copy.dir, ".git/spec-board/writer-floor.json"), "utf8");
  const contracts = [floor(pilot), floor(peer)];
  expect(JSON.parse(contracts[0]!).generation).not.toBe(JSON.parse(contracts[1]!).generation);
  const tickA = { id: "1.1", done: true, doneBySession: { ref: first }, evidence: main + " on origin/" + branch + " · src/alpha.ts" };
  const tickB = { id: "2.1", done: true, doneBySession: { ref: second }, evidence: main + " on origin/" + other + " · src/beta.ts" };
  const held = () => [sha(a), readFileSync(mirror(pilot, "1"), "utf8"), read(sessionDocPath(first)),
    read(phaseDocPath(spec, "1")), sha(branch), pilot.git("rev-parse", "HEAD")];
  const original = held();
  const before = refs();
  const priorBoard = sha(RECORD_REF);
  expect(phase("1").tasks[0]).toMatchObject(tickA);
  expect(claim(a)).toMatchObject({ ref: first, branch, workspace: realpathSync(pilot.dir) });
  expect(session(first)).toMatchObject({ ref: first, planVersion: 1 });
  const { select, reply } = receiverTurns({ ...host, note: "Continue B." }, "2");
  const request = ["resume", spec, "2"];
  const common = join(pilot.dir, ".git");
  const proofs = readdirSync(common).filter(name => name.startsWith("spec-driven-peer-"));
  expect(proofs).toHaveLength(1);
  const proof = join(common, proofs[0]!);
  renameSync(proof, proof + ".missing");
  try { await run(request, true); } finally { renameSync(proof + ".missing", proof); }
  expect(refs()).toBe(before);
  expect(existsSync(mirror(peer, "2"))).toBeFalse();
  const preview = await run(request);
  expect(preview.kind).toBe("orientation");
  expect(refs()).toBe(before);
  reply(preview, "Yes, resume");
  expect(await run(["reply", ...request])).toMatchObject({ kind: "working", plan: "joined" });
  expect(held()).toEqual(original);
  expect(claim(b)).toMatchObject({ ref: second, branch: other, workspace: realpathSync(peer.dir) });
  expect(session(second)).toMatchObject({ ref: second, planVersion: 1 });
  const reservation = sha(b);
  const mine = readFileSync(mirror(peer, "2"), "utf8");
  expect(JSON.parse(mine)).toMatchObject({ ref: second, originClaimSha: reservation });
  expect(existsSync(mirror(pilot, "2")) || existsSync(mirror(peer, "1"))).toBeFalse();

  select("update");
  const update = ["update", spec, "2", "--task", "2.1", "--evidence", "src/beta.ts"];
  const claimed = refs();
  await run(["update", spec, "2", "--task", "1.2", "--evidence", "src/alpha.ts"], true);
  expect(refs()).toBe(claimed);
  expect(await run(update)).toMatchObject({ kind: "updated", task: "2.1", evidence: tickB.evidence });
  expect(held()).toEqual(original);
  expect(phase("2").tasks[0]).toMatchObject(tickB);
  expect(readFileSync(mirror(peer, "2"), "utf8")).toBe(mine);
  expect(sha(b)).toBe(reservation);
  peer.write("src/codex.ts", "export const phase = 2;\n");
  peer.commitAll("parallel phase 2 work");
  const commit = peer.git("rev-parse", "HEAD");
  expect(sha(other)).not.toBe(commit);
  expect(sha(branch)).not.toBe(pilot.git("rev-parse", "HEAD"));
  const next = "Codex completed its parallel work.\n";
  select("handoff");
  const handoff = ["handoff", spec, "2", "--note", next];
  const prompt = await run(handoff);
  expect(prompt.finalAnswer).toContain(commit);
  expect(prompt.finalAnswer).toContain(JSON.stringify(next));
  reply(prompt, "Yes, publish and hand off");
  expect(await run(["reply", ...handoff])).toMatchObject({ kind: "closed", verdict: { kind: "unopened", branch: other } });
  expect(held()).toEqual(original);
  expect(sha(other)).toBe(commit);
  expect(sha(RECORD_REF)).not.toBe(priorBoard);
  expect(remote("for-each-ref", b)).toBe("");
  expect(existsSync(mirror(peer, "2"))).toBeFalse();
  expect(remote("ls-tree", RECORD_REF, "--", sessionDocPath(second))).toBe("");
  expect(phase("2").handoff).toMatchObject({ note: next, actor: { ref: second } });
  const retained = read(phaseDocPath(spec, "2"));
  return {
    stale() { expect(held()).toEqual(original); },
    closed(note: string) {
      expect([floor(pilot), floor(peer)]).toEqual(contracts);
      expect(read(phaseDocPath(spec, "2"))).toBe(retained);
      expect(phase("1").tasks[0]).toMatchObject(tickA);
      expect(phase("1").handoff).toMatchObject({ note, actor: { ref: first } });
      expect(sha(other)).toBe(commit);
      expect(sha(branch)).toBe(pilot.git("rev-parse", "HEAD"));
      expect(sha("main")).toBe(main);
      expect(remote("for-each-ref", CLAIM_REFS)).toBe("");
      expect(remote("ls-tree", RECORD_REF, "--", "sessions/")).toBe("");
      for (const copy of [pilot, peer]) {
        expect(copy.git("status", "--porcelain")).toBe("");
        for (const phase of ["1", "2"]) {
          expect(existsSync(mirror(copy, phase))).toBeFalse();
          expect(existsSync(join(copy.dir, "docs/specs/alpha/in-flight/phase-" + phase + ".md"))).toBeFalse();
        }
        expect(listOutbox(outboxDir(join(copy.dir, ".git")))).toBeEmpty();
      }
    },
  };
}
