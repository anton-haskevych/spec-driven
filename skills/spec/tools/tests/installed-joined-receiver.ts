import { expect } from "bun:test";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { claimRef } from "../claims/remote-payload";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { phaseDocPath } from "../plan/kinds";
import { RECORD_REF } from "../record/layout";
import { sessionDocPath } from "../sessions/session-doc";
import { legacyClaudeRef } from "../sessions/own";
import { claimPath } from "./claims-managed-fixture";
import type { WorkingCopy } from "./git-repo";
import { receiverTurns } from "./installed-claude-file-receiver";
import { rejectFeature } from "./installed-file-rejection";
import { joinedRejectionLost, pendingNote } from "./installed-joined-recovery";

type Host = Parameters<typeof receiverTurns>[0] & {
  pilot: WorkingCopy;
  cwd: string;
  fresh: string;
  branch: string;
  main: string;
  run(args: string[], denied?: boolean): Promise<Record<string, unknown>>;
  remote(...args: string[]): string;
  loss?: { sends(): string[]; confirm(args: string[]): Promise<Record<string, unknown>> };
  feature?: { sends(): string[]; file: string };
  reject?: { sends(): string[]; origin: string };
  published?: true | "mixed";
} & ({ sender: string; receive(): Promise<string> } | { sender?: never; receive?: never });

export async function joinedReceiver(host: Host) {
  const { pilot, cwd, remote, main, branch, note, fresh } = host;
  const { select, reply } = receiverTurns(host);
  const actor = { source: LOCAL_CODEX, id: fresh };
  const target = ["alpha", "1"];
  const claim = claimRef("alpha", "1");
  const mirror = join(cwd, claimPath);
  const refs = () => remote("show-ref");
  const head = () => pilot.git("rev-parse", "HEAD");
  const phase = () => JSON.parse(remote("show", RECORD_REF + ":" + phaseDocPath("alpha", "1")));
  const run = (args: string[], deny = false) => host.run(["--joined", ...args], deny);
  const released = () => {
    expect(remote("for-each-ref", claim)).toBe("");
    expect(remote("ls-tree", RECORD_REF, "--", "sessions/")).toBe("");
    expect(remote("rev-parse", "main")).toBe(main);
    expect(remote("rev-parse", branch)).toBe(head());
    expect(existsSync(mirror)).toBeFalse();
    expect(existsSync(join(cwd, "docs/specs/alpha/in-flight/phase-1.md"))).toBeFalse();
    expect(pilot.git("status", "--porcelain")).toBe("");
  };

  released();
  const first = head();
  const claude = host.sender ? { note, actor: { ref: legacyClaudeRef(host.sender) } } : { note };
  expect(phase()).toMatchObject({ handoff: claude });
  const before = refs();
  const resume = ["resume", ...target];
  // Successful roundtrips cover each pre-publication refusal in both directions,
  // including fully published and mixed work. Fault cases diverge at the real send.
  const fault = host.loss ?? host.feature ?? host.reject;
  if (!fault) await host.run(resume, true);
  const read = await run(resume);
  expect(read.kind).toBe("orientation");
  expect(refs()).toBe(before);
  reply(read, "Yes, resume");
  expect(await run(["reply", ...resume])).toMatchObject({ kind: "working", plan: "joined" });
  const lease = remote("rev-parse", claim);
  const claimed = readFileSync(mirror, "utf8");
  expect(JSON.parse(claimed)).toMatchObject({ ref: actor, originClaimSha: lease });
  expect(JSON.parse(remote("show", RECORD_REF + ":" + sessionDocPath(actor)))).toMatchObject({ ref: actor, spec: "alpha" });

  select("update");
  const evidence = host.published ? "src/codex.ts" : "src/alpha.ts";
  const update = ["update", ...target, "--task", "1.1", "--evidence", evidence];
  const work = () => {
    pilot.write("src/codex.ts", "export const continued = true;\n");
    pilot.commitAll("continue joined work");
  };
  if (host.published) {
    work();
    if (!fault) {
      const old = refs();
      await run(update, true);
      expect(refs()).toBe(old);
    }
    pilot.git("push", "-q", "origin", branch);
  }
  const source = head();
  if (!fault) {
    const initial = refs();
    if (host.published) {
      const ref = "refs/heads/" + branch;
      remote("update-ref", ref, first, source);
      await run(update, true);
      expect(remote("rev-parse", claim)).toBe(lease);
      expect(readFileSync(mirror, "utf8")).toBe(claimed);
      remote("update-ref", ref, source, first);
      expect(refs()).toBe(initial);
    }
    await run(["reply", ...update.slice(0, -1), "src/other.ts"], true);
    expect(refs()).toBe(initial);
  }
  expect(await run(update)).toMatchObject({ kind: "updated", plan: "joined", task: "1.1" });
  const task = { id: "1.1", done: true, doneBySession: { ref: actor }, evidence: source + " on origin/" + branch + " · " + evidence };
  const tasks = [task, { id: "1.2", done: false }, ...(host.sender ? [] : [{ id: "1.3", done: false }])];
  expect(phase()).toMatchObject({ tasks, handoff: claude });
  expect(remote("rev-parse", claim)).toBe(lease);
  expect(readFileSync(mirror, "utf8")).toBe(claimed);

  if (!host.published) work();
  if (host.published === "mixed") {
    pilot.write("src/followup.ts", "Codex local work\n");
    pilot.commitAll("follow up after recording task evidence");
    pilot.write("tests/followup.ts", "Codex verification\n");
    pilot.commitAll("verify local follow-up");
  }
  select("handoff");
  const next = "Codex continued the joined work.\n";
  const handoff = ["handoff", ...target, "--note", next];
  const updated = refs();
  if (!fault) await run(["handoff", ...target, "--save-note", next], true);
  const publication = await run(handoff);
  expect(publication).toMatchObject({ kind: "publication", plan: "joined" });
  for (const text of [head(), first, JSON.stringify(next)]) expect(publication.finalAnswer).toContain(text);
  if (host.published === "mixed") {
    for (const part of [source, pilot.git("rev-parse", "HEAD^"), "src/followup.ts", "tests/followup.ts"])
      expect(publication.finalAnswer).toContain(part);
    expect(publication.finalAnswer).not.toContain("src/codex.ts");
    expect(publication.finalAnswer).not.toContain("No feature commits will be sent.");
  } else if (host.published) expect(publication.finalAnswer).toContain("No feature commits will be sent.");
  reply(publication, "Yes, publish and hand off");
  if (host.published && !fault) {
    const ref = "refs/heads/" + branch;
    remote("update-ref", ref, first, source);
    await run(["reply", ...handoff], true);
    expect(remote("rev-parse", ref)).toBe(first);
    remote("update-ref", ref, source, first);
    expect(refs()).toBe(updated);
  }
  if (!fault) await run(["reply", ...handoff.slice(0, -1), "Other note.\n"], true);
  expect(refs()).toBe(updated);
  const check = fault && pendingNote({ cwd, branch, remote, sends: fault.sends }, actor, next);
  let landed: string | undefined;
  if (host.reject && check) {
    const allow = rejectFeature(host.reject.origin);
    const confirm = ["reply", ...handoff];
    expect(await run(confirm, true)).toMatchObject({ status: "reconcile" });
    allow();
    const work = head();
    landed = check.pending(work);
    expect(readFileSync(join(host.reject.origin, "attempts"), "utf8")).toBe(source + " " + work + " refs/heads/" + branch + "\n");
    expect(phase()).toMatchObject({ tasks, handoff: { note: next, actor: { ref: actor } } });
    await run(confirm, true);
    expect(check.pending(work)).toBe(landed);
    const originalReply = host.turns.at(-1)!.items;
    select("handoff");
    if (joinedRejectionLost(host.reject.origin)) {
      expect(readdirSync(join(cwd, ".git")).some(name => name.startsWith("spec-driven-handoff-rejected-"))).toBeFalse();
      expect(await run(handoff, true)).toMatchObject({ status: "reconcile" });
      expect(await run(confirm, true)).toMatchObject({ status: "reconcile" });
      expect(check.pending(work)).toBe(landed);
      expect(head()).toBe(work);
      expect(phase()).toMatchObject({ tasks, handoff: { note: next, actor: { ref: actor } } });
      return { note: next, task, head: work, source };
    }
    await run([...handoff.slice(0, -1), "Other note.\n"], true);
    const approval = originalReply.shift();
    await run(handoff, true);
    originalReply.unshift(approval);
    const retry = await run(handoff);
    expect(retry).toMatchObject({ kind: "publication", plan: "joined" });
    for (const part of ["rejected", "without resending", JSON.stringify(next), landed, first, work, main])
      expect(retry.finalAnswer).toContain(part);
    expect(retry.finalAnswer).not.toContain("Yes, publish and hand off");
    if (host.published === "mixed") {
      for (const token of [source, pilot.git("rev-parse", "HEAD^"), "src/followup.ts", "tests/followup.ts", "Send only these new commits."])
        expect(retry.finalAnswer).toContain(token);
      expect(retry.finalAnswer).not.toContain("src/codex.ts");
    }
    reply(retry, "Yes, retry the feature push");
    const active = host.turns.at(-1)!.items;
    const accepted = active.shift();
    active.push({ type: "userMessage", id: "wrong", content: [{ type: "text", text: "Yes, publish and hand off" }] });
    await run(confirm, true);
    active[0] = accepted;
    if (host.published === "mixed") {
      const ref = "refs/heads/" + branch;
      remote("update-ref", ref, first, source);
      await run(confirm, true);
      expect(remote("rev-parse", ref)).toBe(first);
      remote("update-ref", ref, source, first);
      expect(check.pending(work)).toBe(landed);
    }
    const changed = remote("commit-tree", landed + "^{tree}", "-p", landed, "-m", "later board revision");
    remote("update-ref", RECORD_REF, changed, landed);
    await run(confirm, true);
    expect(remote("rev-parse", RECORD_REF)).toBe(changed);
    remote("update-ref", RECORD_REF, landed, changed);
    expect(check.pending(work)).toBe(landed);
  }
  if (host.loss && check) {
    expect(await host.loss.confirm(handoff)).toMatchObject({ status: "pending-note" });
    landed = check.pending();
    await run(["reply", ...handoff], true);
    select("handoff");
    await run([...handoff.slice(0, -1), "Other note.\n"], true);
    const recovery = await run(handoff);
    expect(recovery.finalAnswer).toContain("without resending it at " + landed);
    expect(recovery.finalAnswer).toContain(JSON.stringify(next));
    reply(recovery, "Yes, reconcile and hand off");
    expect(check.pending()).toBe(landed);
  }
  const closed = await run([...(host.feature ? ["--lose-feature-reply"] : []), "reply", ...handoff]);
  expect(closed).toMatchObject({ kind: "closed", verdict: { kind: "unopened", branch } });
  if (check && host.feature) {
    landed = check.accepted(host.feature.file, head());
    expect(closed.accepted).toMatchObject({ branch, head: head(), board: landed, note: phaseDocPath("alpha", "1") });
  }
  if (check && landed) check.completed(landed, !!host.reject);
  if (host.reject && host.published === "mixed") {
    const attemptsFile = join(host.reject.origin, "attempts");
    const ref = "refs/heads/" + branch;
    expect(readFileSync(attemptsFile, "utf8")).toBe((source + " " + head() + " " + ref + "\n").repeat(2));
    const before = refs();
    await run(["reply", ...handoff], true);
    expect(refs()).toBe(before);
    const attempts = host.reject.sends().filter(line => line.includes("--atomic"));
    expect(attempts).toHaveLength(2);
    expect(attempts[0]).toBe(attempts[1]);
    expect(attempts[0]).toContain("--force-with-lease=" + ref + ":" + source);
    expect(attempts[0]).toEndWith("origin " + head() + ":" + ref);
  }
  released();
  expect(phase()).toMatchObject({ tasks, handoff: { note: next, actor: { ref: actor } } });
  expect(remote("show", branch + ":src/alpha.ts")).toBe(host.sender ? "Claude work" : "Published starting work");
  expect(remote("show", branch + ":src/codex.ts")).toContain("continued");
  if (!host.receive) return { note: next, task, head: head(), source };
  const finished = refs();
  const pack = await host.receive();
  expect(pack).toContain(next.trim());
  expect(pack).toContain("Check the continuation");
  expect(refs()).toBe(finished);
  released();
}
