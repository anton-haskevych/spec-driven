import { expect } from "bun:test";
import { readFileSync, realpathSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { pushClaim } from "../claims/remote";
import { gitAt } from "../core/git";
import { CLAIM_REFS } from "../claims/remote-payload";
import type { Runner } from "../core/run";
import { corrections, verifyChanges } from "./review-corrections";
import type { ClaudeFindingsInput, ReadFindingsInput } from "../runtime/claude/review-output";
import { findingsPickup } from "./claude-findings-pickup";
import { openCheckedClaudeReview } from "./checked-claude-review";
import { marker } from "./installed-file-proof-catalogs";
import type { ClaudePanel } from "../runtime/claude/review-panel";
import { openClaudeReviewReceipt, type ClaudeReceiptHost, type ClaudeReviewDelivery } from "../runtime/codex/managed-claude-receipt";
import { REVIEWERS } from "../runtime/codex/personas";
import type { RuntimeSession } from "../runtime/sessions";
import { legacyClaudeRef } from "../sessions/own";
import { claim } from "./factories";
import { holder } from "./claims-managed-fixture";
import { reviewCaller } from "./claude-review-witness-fixture";
import type { TestRepo, WorkingCopy } from "./git-repo";
import { approvedInvitation } from "./managed-claude-review-cases";
import { isolatedCatalogs } from "./managed-invocation-fixture";
import { dir } from "./planning-fixture";
import { createTree, type Tree } from "./tree";

async function receiptFixture(repo: TestRepo, pilot: WorkingCopy, runner: Runner, home: Tree) {
  const approved = await approvedInvitation(repo, pilot, runner);
  const { f: { transition }, sessions, deps, plan } = approved;
  const { reviewTurn, target: { cwd, spec } } = plan;
  const { codex } = isolatedCatalogs(transition.cwd);
  async function fixture(options: { previous?: boolean; start?: string; readCurrent?: ReadFindingsInput; publication?: Runner } = {}) {
    let now = deps.now();
    const host: ClaudeReceiptHost = { ...deps, codex, now: () => now };
    const caller = reviewCaller(home, cwd, spec, options.start);
    const { ref } = caller.delivery;
    const row: RuntimeSession = { ...sessions[0]!, ref, cwd };
    sessions.splice(1);
    if (options.previous) sessions.push({ ...row, cwd: home.root });
    const { readCurrent } = options;
    const root = realpathSync(repo.root);
    if (readCurrent) {
      expect((await openCheckedClaudeReview(root, transition, reviewTurn, host, readCurrent, options.publication)).ok).toBeFalse();
      writeFileSync(join(root, ".spec-driven-file-proof"), marker, { flag: "wx" });
    }
    const opened = readCurrent ? await openCheckedClaudeReview(root, transition, reviewTurn, host, readCurrent, options.publication)
      : await openClaudeReviewReceipt(transition, reviewTurn, host);
    if (!opened.ok) throw Error(opened.reason);
    const { attempt, invitation, receive } = opened.value;
    expect(invitation).toEqual(plan);
    now = "2026-12-11T22:00:03Z";
    sessions.splice(1, sessions.length, row);
    const captured = await caller.capture();
    if (!captured.ok) throw Error(captured.reason);
    const delivery = { attempt, invitation, kind: "fresh-root", ...caller.delivery } satisfies ClaudeReviewDelivery;
    const read = async () => ({ ok: true, value: structuredClone(delivery) } as const);
    const check = () => receive(read, captured.value);
    return { check, row, host, delivery, receive, witness: captured.value, read, caller };
  }

  return { ...approved, fixture, codex };
}

export async function claudeReviewReceipt(repo: TestRepo, pilot: WorkingCopy, runner: Runner) {
  const home = createTree("claude-review-receipt-");
  try {
    const { f, sessions, deps, plan, effects, saved, confirm, fixture, codex } = await receiptFixture(repo, pilot, runner, home);
    const { author, transition } = f;
    const { reviewTurn, target: { cwd, spec } } = plan;
    const good = await fixture();
    expect((await confirm()).ok).toBe(false);
    const { ref: reviewer, firstTurn, promptId } = good.delivery;
    const received = await good.check();
    if (!received.ok) throw Error(received.reason);
    expect(received.value).toEqual({ kind: "received", attempt: good.delivery.attempt, invitation: plan, reviewer, firstTurn, promptId });
    expect((await good.check()).ok).toBe(false);

    const { panel } = received;
    expect(panel.tasks).toHaveLength(4);
    const council = good.caller.turns.agents(panel.tasks);
    for (const finish of council.slice(1)) finish("Verify the phase boundary.");
    expect(await panel.readCouncil()).toMatchObject({ ok: false, reason: expect.stringContaining("council-1") });
    council[0]!("Keep the owner gate.");
    const checked = await panel.readCouncil();
    if (!checked.ok) throw Error(checked.reason);
    expect(checked.value[0]?.text).toBe("Keep the owner gate.");
    const specialists = checked.specialists({ phaseTable: "1 Discounts", graph: spec, ledgerPaths: [], playbooks: "", lessons: "" });
    expect(specialists.tasks.map(t => t.description)).toEqual([...REVIEWERS]);
    for (const task of specialists.tasks) {
      expect(task.prompt).toContain(plan.target.commit);
      expect(task.prompt).toContain(firstTurn);
      expect(task.prompt).toContain("Read-only.");
    }
    const replies = good.caller.turns.agents(specialists.tasks);
    const report = "No findings.\n\n## Overall assessment\n- verdict: sound";
    for (const finish of replies.slice(1)) finish(report);
    expect(await specialists.readPanel()).toMatchObject({ ok: false, reason: expect.stringContaining("principal-engineer") });
    replies[0]!(report.replace("sound", "fix-then-proceed"));
    const complete = await specialists.readPanel();
    if (!complete.ok) throw Error(complete.reason);
    expect(complete.value).toMatchObject({ kind: "read-only-panel", receipt: received.value, council: checked.value });
    expect(complete.value.specialists.map(s => s.verdict)).toEqual(["fix-then-proceed", "sound", "sound", "sound", "sound"]);
    expect((await complete.prepare()).ok).toBeFalse();
    const original = readFileSync(good.caller.file, "utf8");
    writeFileSync(good.caller.file, original.replaceAll("No findings.", "Replace the owner gate."));
    expect((await specialists.readPanel()).ok).toBe(false);
    writeFileSync(good.caller.file, original);
    good.delivery.promptId = crypto.randomUUID();
    expect((await specialists.readPanel()).ok).toBe(false);
    good.delivery.promptId = promptId;
    repo.write("pending.txt", "unrelated work");
    expect((await specialists.readPanel()).ok).toBe(false);
    const pending = join(cwd, "pending.txt");
    expect(readFileSync(pending, "utf8")).toBe("unrelated work");
    unlinkSync(pending);
    good.caller.turns.final("Done");
    expect((await specialists.readPanel()).ok).toBe(false);

    const absent = await fixture();
    expect((await absent.receive(async () => ({ ok: false, reason: "terminal acknowledgement only" }), absent.witness)).ok).toBe(false);
    const spoof = await fixture();
    spoof.delivery.firstTurn = crypto.randomUUID();
    expect((await spoof.check()).ok).toBe(false);
    const switched = await fixture();
    switched.delivery.invitation.target.commit = transition.head;
    expect((await switched.check()).ok).toBe(false);
    const prior = await fixture({ previous: true });
    expect((await prior.check()).ok).toBe(false);
    for (const start of ["Fri Dec 11 22:00:00 2026", "Fri Dec 11 22:00:04 2026"]) {
      expect((await (await fixture({ start })).check()).ok).toBe(false);
    }
    const child = await fixture();
    child.row.parent = plan.author;
    expect((await child.check()).ok).toBe(false);
    const occupied = await fixture();
    sessions.push({ ...occupied.row, ref: legacyClaudeRef(crypto.randomUUID()) });
    expect((await occupied.check()).ok).toBe(false);

    const stale = await fixture();
    stale.host.codex = { ...codex, request: async () => ({ ok: false, reason: "catalog unavailable" }) };
    expect((await stale.check()).ok).toBe(false);
    const revoked = await fixture();
    const reply = author.messages.get(reviewTurn)!;
    author.messages.set(reviewTurn, "Stop");
    expect((await revoked.check()).ok).toBe(false);
    author.messages.set(reviewTurn, reply);
    const replaced = await fixture();
    let reads = 0;
    expect((await replaced.receive(async () => {
      if (++reads === 2) {
        replaced.caller.session.status = "idle";
        replaced.caller.register();
      }
      return replaced.read();
    }, replaced.witness)).ok).toBe(false);
    expect(reads).toBe(2);

    const late = await fixture();
    let observations = 0;
    late.host.refreshSessions = async () => {
      if (++observations === 2) late.caller.turns.final("Finished");
      return deps.refreshSessions();
    };
    expect((await late.check()).ok).toBe(false);
    expect(observations).toBe(2);

    const moved = await fixture();
    repo.git("switch", "-q", "-c", "unapproved");
    expect((await moved.check()).ok).toBe(false);
    expect(repo.git("status", "--porcelain")).toBe("");
    expect(repo.git("rev-parse", "HEAD")).toBe(plan.target.commit);
    expect(f.tip()).toBe(plan.target.commit);
    expect(f.head()).toBe(transition.head);
    expect(readFileSync(f.receipt, "utf8")).toBe(saved);
    expect(effects).toEqual([]);
  } finally { home.cleanup(); }
}

function findings(panel: ClaudePanel) {
  const text = [
    "---", "date: 2026-12-12", "slug: discounts", "spec-phase-at-review: 1 Discounts",
    "agents: [" + REVIEWERS.join(", ") + "]", "---", "# Discount review", "", "## Summary",
    "Keep both discounts and the announcement gate.", "",
    ...panel.specialists.map(s => ["- Specialist", s.role, s.agent, s.verdict, s.path].join(" | ")),
    "", "## Forks put to the user", "- none", "", "## Findings",
    "The principal engineer recommends testing zero totals. Phase 2 still requires owner approval.", "",
  ].join("\n");
  return { path: "reviews/2026-12-12-discounts.md", text };
}

export async function claudeLocalFindings(repo: TestRepo, pilot: WorkingCopy, runner: Runner,
  scenario: "approved" | "rethink" | "answered rethink" | "late drift" | "publish" | "lost ack") {
  const home = createTree(join(relative(tmpdir(), repo.root), "claude-findings-"));
  const prior = "reviews/2026-12-11-discounts.md";
  repo.write(dir + "/" + prior, "Earlier findings.\n");
  repo.write(".claude/agents/integration-architect.md", "Check both discounts.");
  repo.write(".codex/agents/integration-architect.toml", 'developer_instructions = "Other host"');
  try {
    const { f, fixture, plan, deps, effects, saved } = await receiptFixture(repo, pilot, runner, home);
    const { author, transition } = f;
    const { reviewTurn, target: { cwd, spec, commit } } = plan;
    const path = dir + "/reviews/2026-12-12-discounts.md";
    const writes: string[][] = [];
    const guard = deps.runner;
    deps.runner = { run(argv, options) {
      if (argv[0] !== "git" || !["add", "commit"].includes(argv[1]!)) return guard.run(argv, options);
      if (options?.cwd !== cwd || argv.at(-1) !== path) throw Error("unexpected write");
      writes.push([...argv]);
      const result = runner.run(argv, options);
      if (scenario === "late drift" && argv[1] === "commit") author.messages.set(reviewTurn, "Stop.");
      return result;
    } };
    let input: ClaudeFindingsInput | undefined = undefined;
    const pushes: string[][] = [];
    const publication: Runner = { run(argv, options) {
      const result = runner.run(argv, options);
      if (argv[1] !== "push") return result;
      pushes.push([...argv]);
      return scenario === "lost ack" ? { code: 1, stderr: "lost acknowledgement", stdout: "" } : result;
    } };
    const publishing = scenario === "publish" || scenario === "lost ack";
    const active = await fixture({
      publication: publishing ? publication : undefined,
      async readCurrent() {
        return input ? { ok: true, value: structuredClone(input) } : { ok: false, reason: "Request pending" };
      },
    });
    const received = await active.check();
    if (!received.ok) throw Error(received.reason);
    const { panel } = received;
    for (const finish of active.caller.turns.agents(panel.tasks)) finish("Preserve both discounts.");
    const checked = await panel.readCouncil();
    if (!checked.ok) throw Error(checked.reason);
    const group = checked.specialists({ phaseTable: "1 Discounts", graph: spec, ledgerPaths: [], playbooks: "", lessons: "" });
    const reports = active.caller.turns.agents(group.tasks);
    for (const finish of reports.slice(1)) finish("## Overall assessment\n- verdict: sound");
    expect((await group.readPanel()).ok).toBeFalse();
    reports[0]!("Test zero totals.\n\n## Overall assessment\n- verdict: " + (scenario.endsWith("rethink") ? "rethink" : "fix-then-proceed"));
    const complete = await group.readPanel();
    if (!complete.ok) throw Error(complete.reason);
    const evidence = complete.value;
    const edits = corrections(repo, scenario === "answered rethink" ? "Round up" : undefined, "phases/phase-1-price.md");
    const artifact = { ...findings(evidence), edits };
    expect(artifact.text).toContain(".claude/agents/integration-architect.md");
    const { prepare } = complete;
    expect((await prepare()).ok).toBeFalse();
    const { turns, file } = active.caller;
    const fork = scenario === "answered rethink";
    const questions = fork ? ["principal-engineer — Round up or round down?", "Who checks totals?", "Move phase two?"] : [];
    const scope = { questions };
    let { firstTurn: turnId, promptId } = active.caller.delivery;
    if (fork) {
      turns.final(questions.join("\n"));
      promptId = crypto.randomUUID();
      turnId = turns.user("Round up\nYou decide\nLeave it open", { promptId, turnPromptId: promptId });
      artifact.text = artifact.text.replace("- none", [
        "- answered | principal-engineer — Round up or round down? | Round up",
        "- delegated | Who checks totals? | You decide",
        "- deferred | Move phase two? | Leave it open",
      ].join("\n"));
    }
    const final = JSON.stringify({ ...scope, artifact });
    turns.final(final);
    expect((await prepare()).ok).toBeFalse();
    input = { ref: received.value.reviewer, turn: turnId, promptId, text: final };
    if (scenario === "rethink") {
      expect((await prepare()).ok).toBeFalse();
      expect(writes).toEqual([]);
      expect(repo.git("rev-parse", "HEAD")).toBe(commit);
      expect(f.tip()).toBe(commit);
      return;
    }
    const { text } = artifact;
    const original = readFileSync(file, "utf8");
    async function invalid(candidate: string) {
      writeFileSync(file, original.replace(JSON.stringify(final), () => JSON.stringify(candidate)));
      if (!input) throw Error("Missing independent request");
      input.text = candidate;
      expect((await prepare()).ok).toBeFalse();
    }
    for (const wrong of [
      text.replace(fork ? "rethink" : "fix-then-proceed", "sound"), text.replace(evidence.specialists[0]!.agent, evidence.council[0]!.agent),
      text.replace(".claude/agents", ".codex/agents"), text.replace(fork ? "Round up" : "- none", "- answered | Publish? | yes"),
    ]) await invalid(JSON.stringify({ ...scope, artifact: { ...artifact, text: wrong } }));
    await invalid(JSON.stringify({ ...scope, artifact: { path: prior, text: text.replace("2026-12-12", "2026-12-11") } }));
    await invalid(JSON.stringify({ ...scope, questions: ["Remove the owner gate?"], artifact }));
    await invalid(JSON.stringify({ ...scope, panel: "0".repeat(64), artifact }));
    writeFileSync(file, original);
    expect((await prepare()).ok).toBeFalse();
    input.text = final;
    if (fork) {
      for (const answer of ["yes", "answered | Drop it", "answered | Keep it | More"]) {
        writeFileSync(file, original.replace("Round up\\nYou decide", answer + "\\nYou decide"));
        expect((await prepare()).ok).toBeFalse();
      }
      writeFileSync(file, original);
    }
    const pending = await prepare();
    if (!pending.ok) throw Error(pending.reason);
    const { commit: save, preparePublication } = pending.value;
    expect((await preparePublication()).ok).toBeFalse();
    const request = author.messages.get(reviewTurn)!;
    const design = author.decisions[1]!;
    author.messages.set(design.turn, "Use only one discount.");
    expect((await save()).ok).toBeFalse();
    author.messages.set(design.turn, design.userText);
    input.promptId = crypto.randomUUID();
    expect((await save()).ok).toBeFalse();
    input.promptId = promptId;
    const flag = join(repo.root, ".spec-driven-file-proof");
    writeFileSync(flag, "withdrawn");
    expect((await save()).ok).toBeFalse();
    writeFileSync(flag, marker);
    writeFileSync(file, original.replace("Keep both discounts", "Changed draft"));
    expect((await save()).ok).toBeFalse();
    writeFileSync(active.caller.file, original.replaceAll("Test zero totals.", "Drop the gate."));
    expect((await save()).ok).toBeFalse();
    writeFileSync(active.caller.file, original);
    repo.write("local.txt", "pending");
    expect((await save()).ok).toBeFalse();
    expect(readFileSync(join(cwd, "local.txt"), "utf8")).toBe("pending");
    unlinkSync(join(cwd, "local.txt"));
    expect(writes).toEqual([]);
    expect(repo.git("rev-parse", "HEAD")).toBe(commit);
    const result = await save();
    const head = repo.git("rev-parse", "HEAD");
    if (scenario === "late drift") expect(result).toMatchObject({ ok: false, reason: expect.stringContaining("uncertain") });
    else expect(result).toEqual({ ok: true, value: head });
    expect(repo.git("rev-list", "--parents", "-1", "HEAD")).toBe(head + " " + commit);
    verifyChanges(repo, commit, artifact);
    expect(readFileSync(join(cwd, path), "utf8")).toBe(text);
    expect(repo.git("show", "HEAD:" + dir + "/" + prior)).toBe("Earlier findings.");
    expect((await save()).ok).toBeFalse();
    expect(writes.map(row => row[1])).toEqual(["add", "commit"]);
    expect(repo.git("status", "--porcelain")).toBe("");
    expect(f.tip()).toBe(commit);
    expect(f.head()).toBe(transition.head);
    expect(readFileSync(f.receipt, "utf8")).toBe(saved);
    if (publishing) {
      const { remote } = f;
      const refs = () => remote("show-ref");
      for (const ref of ["refs/heads/feat/other", "refs/pull/1/head"])
        remote("update-ref", ref, commit);
      expect(pushClaim(gitAt(cwd, runner), { holder, claim: claim({ spec: "other" }) }, { kind: "absent" }).kind).toBe("pushed");
      const before = refs();
      const proposal = await preparePublication();
      if (!proposal.ok) throw Error(proposal.reason);
      const { send, receive, publishedAt } = proposal.value;
      expect((await preparePublication()).ok).toBeFalse();
      expect((await receive()).ok).toBeFalse();
      if (scenario === "publish") {
        author.messages.set(reviewTurn, "Stop.");
        expect((await send()).ok).toBeFalse();
        author.messages.set(reviewTurn, request);
        writeFileSync(file, original.replaceAll("Test zero totals.", "Skip testing."));
        expect((await send()).ok).toBeFalse();
        writeFileSync(file, original);
        input.promptId = crypto.randomUUID();
        expect((await send()).ok).toBeFalse();
        input.promptId = promptId;
        // Git can report a clean tree while source or output differs from its blob.
        for (const document of [path, dir + "/progress.md"]) {
          const bytes = readFileSync(join(cwd, document), "utf8");
          repo.write(".git/info/attributes", document + " text\n");
          repo.write(document, bytes.replaceAll("\n", "\r\n"));
          repo.git("add", "--", document);
          expect(repo.git("status", "--porcelain")).toBe("");
          expect((await send()).ok).toBeFalse();
          repo.write(document, bytes);
          repo.git("add", "--", document);
        }
        const substitute = repo.git("commit-tree", head + "^{tree}", "-p", commit, "-m", "same bytes");
        repo.git("update-ref", "HEAD", substitute, head);
        expect((await send()).ok).toBeFalse();
        repo.git("update-ref", "HEAD", head, substitute);
        const claim = CLAIM_REFS + "/" + spec + "/1";
        remote("update-ref", claim, commit);
        expect((await send()).ok).toBeFalse();
        expect(remote("rev-parse", claim)).toBe(commit);
        remote("update-ref", "-d", claim, commit);
        writeFileSync(flag, "withdrawn");
        expect((await send()).ok).toBeFalse();
        writeFileSync(flag, marker);
      }
      expect(pushes).toHaveLength(0);
      expect(refs()).toBe(before);
      const sent = await send();
      if (scenario === "lost ack") expect(sent).toMatchObject({ ok: false, reason: expect.stringContaining("uncertain") });
      else expect(sent).toEqual({ ok: true, value: publishedAt });
      const after = before.replace(commit + " refs/heads/main", publishedAt + " refs/heads/main");
      expect(refs()).toBe(after);
      expect(remote("diff", "--raw", "--no-abbrev", commit, publishedAt)).toBe(repo.git("diff", "--raw", "--no-abbrev", commit, head));
      expect(remote("rev-parse", publishedAt + "^{tree}")).toBe(repo.git("rev-parse", head + "^{tree}"));
      expect(remote("show", publishedAt + ":" + path)).toBe(text.trim());
      expect(publishedAt).not.toBe(head);
      if (scenario === "lost ack") {
        author.messages.set(reviewTurn, "revoked");
        expect((await receive()).ok).toBeFalse();
        author.messages.set(reviewTurn, request);
        remote("update-ref", "refs/heads/main", commit, publishedAt);
        expect((await receive()).ok).toBeFalse();
        expect((await send()).ok).toBeFalse();
        expect(refs()).toBe(before);
        remote("update-ref", "refs/heads/main", publishedAt, commit);
      }
      expect((await send()).ok).toBeFalse();
      const receipt = await receive();
      if (!receipt.ok) throw Error(receipt.reason);
      expect(receipt.value).toEqual({ kind: "findings", author: plan.author, reviewer: received.value.reviewer,
        spec, head: commit, reviewedAt: head, publishedAt, destination: "refs/heads/main", artifact });
      expect(pushes).toHaveLength(1);
      expect(pushes[0]).toContain("--force-with-lease=refs/heads/main:" + commit);
      expect(pushes[0]?.slice(-2)).toEqual([realpathSync(repo.origin), publishedAt + ":refs/heads/main"]);
      expect(refs()).toBe(after);
      expect(repo.git("symbolic-ref", "HEAD")).toBe("refs/heads/main");
      expect(repo.git("status", "--porcelain")).toBe("");
      expect(repo.git("rev-parse", "HEAD")).toBe(head);
      expect(f.head()).toBe(transition.head);
      expect(readFileSync(f.receipt, "utf8")).toBe(saved);
      if (scenario === "publish") {
        await findingsPickup(repo, runner, receipt.assign, f.host.assets, publishedAt, path, text);
        expect(repo.git("rev-parse", "HEAD")).toBe(head);
        expect(f.head()).toBe(transition.head);
        expect(readFileSync(f.receipt, "utf8")).toBe(saved);
      }
    } else expect((await preparePublication()).ok).toBeFalse();
    expect(effects).toEqual([]);
  } finally { home.cleanup(); }
}
