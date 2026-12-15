import { expect } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { claimRef } from "../claims/remote-payload";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { phaseDocPath } from "../plan/kinds";
import { RECORD_REF } from "../record/layout";
import { successFile } from "../runtime/codex/managed-entry-intent";
import { sessionDocPath } from "../sessions/session-doc";
import { claimPath } from "./claims-managed-fixture";
import { completedHandoffChecks } from "./completed-handoff";
import type { TestRepo } from "./git-repo";
import { handoffHost } from "./native-handoff";

type Host = Parameters<typeof handoffHost>[0];
const local = "docs/specs/alpha/";
const notePath = local + "in-flight/phase-1.md";
const phasePath = local + "phases/phase-1.md";
const progressPath = local + "progress.md";
const note = "Phase 1 is complete. Continue phase 2.\n";

export async function nativeUpdateChecks(repo: TestRepo, host: Host, joined: boolean, entry: string) {
  const { cwd, sessionId, root } = host;
  const { turns, invoke, prompt, message, question, answer, approve } = handoffHost(host);
  const own = { source: LOCAL_CODEX, id: sessionId };
  const remote = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
  const ref = claimRef("alpha", "1");
  const phase = () => JSON.parse(remote("show", RECORD_REF + ":" + phaseDocPath("alpha", "1")));
  const snapshot = () => repo.git("ls-remote", "origin");
  const claim = remote("rev-parse", ref);
  const main = remote("rev-parse", "main");
  const code = remote("rev-parse", "feat/alpha");
  const file = (path: string) => readFileSync(join(cwd, path), "utf8");
  const before = snapshot();
  const proof = readFileSync(successFile(entry), "utf8");
  const marker = readFileSync(entry + ".installed", "utf8");
  const held = file(claimPath);
  const registration = JSON.parse(remote("show", RECORD_REF + ":" + sessionDocPath(own)));
  const oldNote = joined ? phase().handoff : file(notePath);
  const oldPhase = file(phasePath);
  const oldProgress = file(progressPath);
  const task = joined ? "1.1" : "#1";
  const evidence = "2026-12-12 tests/checkout.ts";
  const check = { type: "skill", name: "spec-driven:spec-update", path: join(root, "skills/spec-update/SKILL.md") };
  const request = { type: "userMessage", id: "tick", content: [check, { type: "text", text: "alpha 1" }] };
  turns.pop();
  const active = { id: "update", status: "inProgress", items: [request] };
  turns.push(active);
  const update = (item = task) =>
    invoke("update", JSON.stringify({ action: "update", spec: "alpha", phase: "1", task: item, evidence }));
  // Both entry modes exercise the held receipt. The storage-specific refusals
  // below run once for each plan, on the direct execute path.
  const direct = !host.original;
  if (direct) {
    expect((await update(joined ? "2.1" : "#2")).ok).toBeFalse();
    expect(file(phasePath)).toBe(oldPhase);
    expect(file(progressPath)).toBe(oldProgress);
    expect(snapshot()).toBe(before);
  }
  const done = await update();
  if (!done.ok) throw Error(done.reason);
  expect(done.value).toMatchObject({ kind: "updated", task, plan: joined ? "joined" : "files" });
  expect(remote("rev-parse", ref)).toBe(claim);
  expect(file(claimPath)).toBe(held);
  expect(remote("rev-parse", "main")).toBe(main);
  expect(remote("rev-parse", "feat/alpha")).toBe(code);
  expect(readFileSync(successFile(entry), "utf8")).toBe(proof);
  expect(readFileSync(entry + ".installed", "utf8")).toBe(marker);
  expect(JSON.parse(remote("show", RECORD_REF + ":" + sessionDocPath(own)))).toMatchObject({
    ref: own, host: registration.host, who: registration.who, spec: "alpha", mode: "execute",
  });
  if (joined) {
    expect(phase().handoff).toEqual(oldNote);
    expect(phase().tasks).toEqual([expect.objectContaining({ id: "1.1", done: true,
      evidence: code + " on origin/feat/alpha · " + evidence, doneBySession: { ref: own, host: registration.host } })]);
    expect(file(phasePath)).toBe(oldPhase);
    expect(file(progressPath)).toBe(oldProgress);
    expect(existsSync(join(cwd, notePath))).toBeFalse();
  } else {
    expect(snapshot()).toBe(before);
    expect(file(notePath)).toBe(oldNote);
    expect(file(phasePath)).toContain("[x] Do the thing — " + evidence);
    expect(file(progressPath)).toBe(oldProgress.replace("[ ] Phase 1", "[x] Phase 1"));
    repo.commitAll("commit approved progress only");
  }
  const after = snapshot();
  if (direct) {
    expect((await update()).ok).toBeFalse();
    expect(snapshot()).toBe(after);
  }
  turns.at(-1)!.status = "completed";
  turns.push(prompt);
  if (direct && !joined) {
    const record = readFileSync(entry + ".ticks", "utf8");
    writeFileSync(entry + ".ticks", record.replace(evidence, "2026-12-12 other/file"));
    expect((await invoke("writeNativeHandoffNote", note)).ok).toBeFalse();
    writeFileSync(entry + ".ticks", record);
    const exact = file(phasePath);
    repo.write(phasePath, exact + "Unapproved prose.\n");
    expect((await invoke("writeNativeHandoffNote", note)).ok).toBeFalse();
    repo.write(phasePath, exact);
    expect(file(notePath)).toBe(oldNote);
  }
  if (!joined) {
    const edited = await invoke("writeNativeHandoffNote", note);
    if (!edited.ok) throw Error(edited.reason);
    repo.commitAll("commit handoff note separately");
  }
  const prepared = await invoke(joined ? "prepareNativeJoinedHandoff" : "prepareNativeHandoff", note);
  if (!prepared.ok) throw Error(prepared.reason);
  if (typeof prepared.value !== "string") throw Error("missing handoff question");
  question.text = prepared.value;
  if (!joined) for (const path of [phasePath, progressPath, notePath]) expect(question.text).toContain(path);
  expect(question.text).toContain(answer.text);
  expect(snapshot()).toBe(after);
  turns.pop();
  turns.push({ ...prompt, status: "completed", items: [message, question] }, approve);
  const finished = await invoke(joined ? "confirmNativeJoinedHandoff" : "confirmNativeHandoff", note);
  if (!finished.ok) throw Error(finished.reason);
  expect(finished.value).toMatchObject({ kind: "unopened", branch: "feat/alpha", opensAfter: ["2"] });
  expect(snapshot()).not.toContain(ref);
  expect(existsSync(join(cwd, claimPath))).toBeFalse();
  expect(remote("ls-tree", RECORD_REF, "--", sessionDocPath(own))).toBe("");
  if (joined) {
    expect(phase().tasks[0].id).toBe("1.1");
    expect(phase().tasks[0].done).toBeTrue();
    expect(phase().handoff.note).toBe(note);
  } else {
    expect(remote("show", "main:" + phasePath)).toContain("[x] Do the thing");
    expect(remote("show", "main:" + progressPath)).toContain("[x] Phase 1");
    expect(remote("show", "main:" + notePath)).toBe(note.trim());
    if (direct) await completedHandoffChecks(repo, host, "progress");
  }
}
