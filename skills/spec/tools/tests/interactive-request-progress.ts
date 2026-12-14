import { expect } from "bun:test";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { claimRef } from "../claims/remote-payload";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import type { runManagedRequest } from "../runtime/codex/managed-request";
import type { TestRepo, WorkingCopy } from "./git-repo";
import { claimDocument } from "./runtime-claim-factories";

interface Turn { id: string; status: string; items: unknown[] }
interface Thread { id: string; status: { type: string }; turns: Turn[] }
type Invoke = (argv: string[], approved?: true) => ReturnType<typeof runManagedRequest>;

export async function receiverProgress(repo: TestRepo, linked: WorkingCopy, launcher: Thread, receiver: Thread,
  skill: { type: string; path: string; name: string }, invoke: Invoke, pause: "idle" | "notLoaded" | undefined, unload: () => void) {
  function start(mode: string) {
    receiver.turns.at(-1)!.status = "completed";
    const text = { type: "text", text: mode + " alpha 1" };
    receiver.turns.push({ id: mode, status: "inProgress", items: [{ id: mode + "-input", type: "userMessage", content: [skill, text] }] });
  }
  function reply(question: string, answer: string) {
    const turn = receiver.turns.at(-1)!;
    turn.status = "completed";
    turn.items.push({ id: turn.id + "-question", type: "agentMessage", phase: "final_answer", text: question });
    receiver.turns.push({ id: turn.id + "-reply", status: "inProgress",
      items: [{ id: turn.id + "-answer", type: "userMessage", content: [{ type: "text", text: answer }] }] });
  }

  const local = join(repo.dir, ".git/spec-board/claims/alpha#1.json");
  const refs = () => repo.git("ls-remote", "--refs", "origin");
  const held = refs();
  const claim = readFileSync(local, "utf8");
  expect(held).toContain(claimRef("alpha", "1"));
  const protectedClaim = () => {
    expect(refs()).toBe(held);
    expect(readFileSync(local, "utf8")).toBe(claim);
  };
  if (!pause) {
    const update = ["update", "alpha", "1", "--task", "#1", "--evidence", "2026-12-12 test run"];
    start("update");
    const first = receiver.turns[0]!;
    first.id = "wrong-origin";
    expect((await invoke(update)).ok).toBeFalse();
    first.id = "first";
    const task = await invoke(update);
    if (!task.ok) throw Error(task.reason);
    expect(task.value.kind).toBe("updated");
    protectedClaim();
    linked.commitAll("approved receiver task");
  }

  const approval = launcher.turns.at(-1)!;
  approval.status = "completed";
  approval.items.push({ type: "agentMessage", id: "confirmed", phase: "final_answer", text: "Launch observed." });
  launcher.status = { type: "idle" };
  start("handoff");
  const handoff = ["handoff", "alpha", "1"];
  const note = pause ? "No implementation. Supply design and technical references before resuming.\n"
    : "Phase 1 done. Continue with phase 2.\n";
  const write = [...handoff, "--save-note", note];
  const refused = async () => {
    expect((await invoke(write)).ok).toBeFalse();
    expect(linked.git("status", "--porcelain")).toBe("");
    protectedClaim();
  };
  if (pause === "notLoaded") {
    unload();
    await refused();
    launcher.status = { type: pause };
    approval.status = "interrupted";
    await refused();
    approval.status = "completed";
    linked.write("untracked", "preserve me");
    expect((await invoke(write)).ok).toBeFalse();
    expect(linked.git("status", "--porcelain")).toBe("?? untracked");
    protectedClaim();
    rmSync(join(linked.dir, "untracked"));
  }
  approval.items.push({ type: "userMessage", id: "steer", content: [{ type: "text", text: "wait" }] });
  await refused();
  approval.items.pop();
  launcher.turns.push({ id: "resumed", status: "inProgress", items: [] });
  launcher.status = { type: pause === "notLoaded" ? pause : "active" };
  await refused();
  launcher.turns.pop();
  launcher.status = { type: pause ?? "idle" };
  const peerClaim = ".git/spec-board/claims/peer#1.json";
  repo.write(peerClaim, JSON.stringify(claimDocument({ spec: "peer", workspace: repo.dir,
    ref: { source: LOCAL_CODEX, id: launcher.id } }).record));
  await refused();
  rmSync(join(repo.dir, peerClaim));
  const written = await invoke(write);
  if (!written.ok) throw Error(written.reason);
  expect(written.value.kind).toBe("note-saved");
  const file = join(linked.dir, "docs/specs/alpha/in-flight/phase-1.md");
  expect(readFileSync(file, "utf8")).toBe(note);
  if (pause === "notLoaded") {
    expect((await invoke([...handoff, "--save-note", "Replacement\n"])).ok).toBeFalse();
    expect(readFileSync(file, "utf8")).toBe(note);
    protectedClaim();
  }
  linked.commitAll("approved receiver note");
  const publish = await invoke(handoff);
  if (!publish.ok) throw Error(publish.reason);
  if (publish.value.kind !== "publication") throw Error("missing publication question");
  protectedClaim();
  expect(publish.value.finalAnswer).toContain(JSON.stringify(note));
  if (pause === "notLoaded") {
    reply(publish.value.finalAnswer, "Yes, launch");
    expect((await invoke(["reply", ...handoff])).ok).toBeFalse();
    protectedClaim();
    expect(readFileSync(file, "utf8")).toBe(note);
    receiver.turns.pop();
    receiver.turns.at(-1)!.items.pop();
  }
  reply(publish.value.finalAnswer, "Yes, publish and hand off");
  const closed = await invoke(["reply", ...handoff], true);
  if (!closed.ok) throw Error(closed.reason);
  expect(closed.value.kind).toBe("closed");
  expect(refs()).not.toContain(claimRef("alpha", "1"));
  expect(existsSync(local)).toBeFalse();
  expect(repo.git("--git-dir", repo.origin, "show", "main:docs/specs/alpha/in-flight/phase-1.md")).toBe(note.trim());
}
