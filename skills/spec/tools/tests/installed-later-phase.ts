import { expect } from "bun:test";
import { existsSync, readFileSync, realpathSync, renameSync } from "node:fs";
import { join } from "node:path";
import { claimRef } from "../claims/remote-payload";
import { claimFile } from "../claims/store";
import { sessionCommand } from "../commands/session";
import { gitAt, type Git } from "../core/git";
import type { Runner } from "../core/run";
import { preparePublication, sendPublication } from "../publish/managed-handoff";
import { withWorkspaceLease } from "../workspaces/coordination";
import { fullCommit } from "../core/commit";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { SETTINGS_FILE } from "../playbook/settings";
import { RECORD_REF } from "../record/layout";
import type { runCoordinationRequest } from "../runtime/codex/coordination-request";
import { sessionDocPath } from "../sessions/session-doc";
import type { TestRepo, WorkingCopy } from "./git-repo";
import { traceJoinedPushes } from "./installed-joined-recovery";

const spec = "alpha";
const branch = "feat/alpha";
const folder = "docs/specs/alpha/";
const first = folder + "in-flight/phase-1.md";
const second = folder + "in-flight/phase-2.md";
const progress = folder + "progress.md";
const phase = folder + "phases/phase-1.md";
const note = "Phase one is complete. Keep its evidence.\n";
const initial = "Continue the phase two review.\n";

export function laterPhasePilot(repo: TestRepo, untouched = false, newPredecessorNote = false) {
  repo.write(SETTINGS_FILE, "---\ndocs: main\nboard:\n  record: on\n---\n");
  repo.write(folder + "CLAUDE.md", "---\nowner: spec-tests\n---\n");
  repo.write(progress, "- [ ] Phase 1 — First (phases/phase-1.md)\n- [ ] Phase 2 — Second (phases/phase-2.md)\n");
  repo.write(phase, "# First\n\n## Deliverables\n- [ ] Verify the work\n");
  repo.write(folder + "phases/phase-2.md", "---\nneeds: [1]\n---\n# Second\n\n## Deliverables\n- [ ] Continue review\n");
  if (!newPredecessorNote) repo.write(first, "Phase one is in progress.\n");
  if (!untouched) repo.write(second, initial);
  repo.commitAll("publish the two dependent phases");
  repo.git("push", "-q", "origin", "main");
  repo.git("switch", "-q", "-c", branch);
  repo.write("src/one.ts", "export const first = true;\n");
  repo.commitAll("phase one work");
  repo.git("push", "-q", "origin", branch);
  const pilot = repo.clone("pilot");
  pilot.git("switch", "-q", "--track", "origin/" + branch);
  return { pilot, branch, qa: realpathSync(repo.root) };
}

export function publishPredecessor(pilot: WorkingCopy, git: Git, note: string, ambiguous = false) {
  pilot.write(phase, pilot.git("show", "HEAD:" + phase).replace("[ ] Verify the work", "[x] Verify the work — src/one.ts") + "\n");
  pilot.write(progress, pilot.git("show", "HEAD:" + progress).replace("[ ] Phase 1", "[x] Phase 1") + "\n");
  pilot.commitAll("complete phase one");
  pilot.write(first, note);
  if (ambiguous) pilot.write("src/unapproved.ts", "mixed work\n");
  pilot.commitAll("phase 1 note");
  const start = pilot.git("rev-parse", "HEAD");
  const publish = preparePublication(git, { defaultBranch: "main", spec: "alpha", specDir: folder,
    board: true, docs: "main", handoffFiles: [phase, progress, first] });
  if (!publish.ok || !publish.value.publish) throw Error("missing publication");
  const main = publish.value.publish;
  expect(sendPublication(git, { branch, defaultBranch: "main" }, start, publish.value).ok).toBeTrue();
  return { start, main };
}

async function seedReleasedPredecessor({ pilot, runner, cwd }: Host) {
  const own = { source: LOCAL_CODEX, id: crypto.randomUUID() };
  const result = await withWorkspaceLease(cwd, runner, async verifyLease => {
    const deps = { runner, now: () => new Date(), env: { CODEX_THREAD_ID: own.id },
      boardSession: { own, sources: [own.source], verifyLease } };
    expect(await sessionCommand(cwd, ["register", "execute", spec], deps)).toContain("registered");
    publishPredecessor(pilot, gitAt(cwd, runner), note);
    expect(await sessionCommand(cwd, ["end"], deps)).toContain("removed");
    return { ok: true, value: true } as const;
  });
  if (!result.ok) throw Error(result.reason);
}

type Value = Extract<Awaited<ReturnType<typeof runCoordinationRequest>>, { ok: true }>["value"];
interface Host {
  runner: Runner;
  pilot: WorkingCopy;
  bin: string;
  qa: string;
  cwd: string;
  nextSession(): string;
  receiveInClaude?(): Promise<void>;
  remote(...args: string[]): string;
  invoke(args: string[], expected?: number): Promise<Value | undefined>;
  turn(text: string, skill?: string): void;
  reply(question: string, answer: string): void;
}

export async function consecutiveFilePhases(host: Host, untouched = false) {
  const { pilot, bin, qa, cwd, remote, invoke, turn, reply } = host;
  const log = join(qa, "sends");
  traceJoinedPushes(bin, log, cwd, join(qa, "origin.git"));
  const sends = () => readFileSync(log, "utf8").trimEnd().split("\n");
  const refs = () => remote("show-ref");
  const sha = (ref: string) => remote("rev-parse", ref);
  const head = () => pilot.git("rev-parse", "HEAD");
  const claim = (id: string) => claimRef(spec, id);
  const mirror = (id: string) => claimFile(join(cwd, ".git/spec-board/claims"), spec, id);
  const firstMain = sha("main");
  const held = (id: string) => expect(existsSync(mirror(id))).toBeTrue();
  const clear = () => {
    for (const id of ["1", "2"]) {
      expect(existsSync(mirror(id))).toBeFalse();
      expect(remote("for-each-ref", claim(id))).toBe("");
    }
    expect(remote("ls-tree", RECORD_REF, "--", "sessions/")).toBe("");
  };
  async function publish(id: string, path: string, body: string) {
    const before = refs();
    const args = ["handoff", spec, id];
    const lease = sha(claim(id));
    turn(args.join(" "), "spec");
    expect((await invoke([...args, "--save-note", body]))?.kind).toBe("note-saved");
    if (untouched && id === "2") {
      expect(pilot.git("status", "--porcelain")).toContain("?? " + path);
      pilot.git("add", "--", path);
    }
    pilot.git("commit", "-qm", "phase " + id + " note", "--only", "--", path);
    const proposal = await invoke(args);
    if (proposal?.kind !== "publication") throw Error("missing handoff approval");
    expect(proposal.finalAnswer).toContain(JSON.stringify(body));
    expect(proposal.finalAnswer).toContain(head());
    expect(refs()).toBe(before);
    reply(proposal.finalAnswer, "Yes, publish and hand off");
    expect(await invoke(["reply", ...args])).toMatchObject({ kind: "closed", verdict: { kind: "unopened", branch } });
    expect(sends().at(-2)).toContain("--force-with-lease=" + claim(id) + ":" + lease);
    expect(sha(branch)).toBe(head());
    expect(sha("main:" + path)).toBe(sha(branch + ":" + path));
    expect(remote("show", "main:" + path)).toBe(body.trim());
    clear();
  }
  if (host.receiveInClaude) {
    await seedReleasedPredecessor(host);
    clear();
  } else {
    turn("execute alpha 1", "spec");
    expect(await invoke(["execute", spec, "1"])).toMatchObject({ kind: "working", plan: "files" });
    held("1");
    const update = ["update", spec, "1", "--task", "#1", "--evidence", "src/one.ts"];
    turn("update alpha 1", "spec");
    expect((await invoke(update))?.kind).toBe("updated");
    pilot.git("commit", "-qm", "complete phase one", "--only", "--", phase, progress);
    await publish("1", first, note);
  }
  const main = sha("main");
  const code = head();
  expect(sha("main^1")).toBe(firstMain);
  expect(remote("diff", "--name-only", firstMain, main).split("\n").sort()).toEqual([phase, progress, first].sort());
  expect(remote("show", main + ":" + progress)).toContain("[x] Phase 1");
  if (untouched) expect(remote("ls-tree", main, "--", second)).toBe("");
  else expect(sha("main:" + second)).toBe(sha(firstMain + ":" + second));
  expect(remote("merge-base", main, code)).not.toBe(main);
  if (host.receiveInClaude) {
    await host.receiveInClaude();
    expect(head()).toBe(code);
    expect(pilot.git("status", "--porcelain")).toBe("");
    return;
  }

  const actor = { source: LOCAL_CODEX, id: host.nextSession() };
  const resume = ["resume", spec, "2"];
  const resumeReply = ["reply", ...resume];
  async function orient(answer: string) {
    const before = refs();
    const prior = head();
    turn("resume alpha 2", "spec");
    const read = await invoke(resume);
    if (read?.kind !== "orientation") throw Error("expected next phase orientation");
    expect(read.commentary).toContain(untouched ? "Continue review" : initial.trim());
    if (untouched) {
      expect(read.commentary).toContain("First start");
      expect(read.finalAnswer).toContain("phase 2");
      expect(read.finalAnswer).toContain(main);
      expect(existsSync(join(cwd, second))).toBeFalse();
    }
    expect(read.finalAnswer).toContain(answer === "Yes, sync" ? answer : "start shared execution");
    expect(head()).toBe(prior);
    expect(refs()).toBe(before);
    clear();
    reply(read.finalAnswer, answer);
  }
  const count = sends().length;
  if (untouched) {
    const prior = refs();
    turn("execute alpha 2", "spec");
    await invoke(["execute", spec, "2"], 1);
    expect(refs()).toBe(prior);
    clear();
  }
  await orient("Yes, sync");
  const scratch = "unrelated-review.md";
  const local = "User review stays local.\n";
  pilot.write(scratch, local);
  const before = refs();
  await invoke(resumeReply, 1);
  expect(readFileSync(join(cwd, scratch), "utf8")).toBe(local);
  expect(refs()).toBe(before);
  expect(head()).toBe(code);
  expect(sends()).toHaveLength(count);
  clear();
  renameSync(join(cwd, scratch), join(qa, scratch));
  await orient("Yes, sync");
  const result = await invoke(resumeReply);
  const synced = head();
  expect(result).toMatchObject({ kind: "reorient", head: synced });
  expect(synced).toBe(sha(branch));
  expect(remote("show", "-s", "--format=%P", synced)).toBe(code + " " + main);
  expect(sha(synced + "^{tree}")).toBe(sha(code + "^{tree}"));
  expect(sha("main")).toBe(main);
  const sync = sends().slice(count);
  expect(sync).toHaveLength(3);
  const temporary = sync[0]!.split(" ").at(-1)!.split(":")[0]!;
  expect(fullCommit(temporary)).toBeTrue();
  expect(JSON.parse(remote("log", "-1", "--format=%B", temporary))).toMatchObject({ ref: actor, phase: "2", branch, workspace: cwd });
  expect(sync[1]).toContain("--force-with-lease=refs/heads/" + branch + ":" + code);
  expect(sync[2]).toContain("--force-with-lease=" + claim("2") + ":" + temporary);
  clear();
  await invoke(resumeReply, 1);
  clear();
  await orient(untouched ? "Yes, start" : "Yes, resume");
  expect(await invoke(resumeReply)).toMatchObject({ kind: "working", plan: "files" });
  const lease = sha(claim("2"));
  expect(lease).not.toBe(temporary);
  expect(JSON.parse(readFileSync(mirror("2"), "utf8"))).toMatchObject({ ref: actor, phase: "2", originClaimSha: lease });
  expect(JSON.parse(remote("show", RECORD_REF + ":" + sessionDocPath(actor)))).toMatchObject({ ref: actor, branch });
  pilot.write("src/two.ts", "export const second = true;\n");
  pilot.commitAll("phase two work");
  await publish("2", second, "Review phase two changes.\n");
  expect(sha("main^1")).toBe(main);
  expect(remote("diff", "--name-only", main, "main")).toBe(second);
  expect(sha("main:" + first)).toBe(sha(main + ":" + first));
  expect(sha(branch + ":" + first)).toBe(sha(main + ":" + first));
  expect(remote("merge-base", branch, main)).toBe(main);
  expect(remote("ls-tree", "main", "--", "src/")).toBe("");
  expect(remote("show", branch + ":src/one.ts")).toContain("first");
  expect(remote("show", branch + ":src/two.ts")).toContain("second");
  renameSync(join(qa, scratch), join(cwd, scratch));
  expect(readFileSync(join(cwd, scratch), "utf8")).toBe(local);
  expect(pilot.git("status", "--porcelain")).toBe("?? " + scratch);
}
