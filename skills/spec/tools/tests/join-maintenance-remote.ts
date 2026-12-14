import { expect } from "bun:test";
import { readFileSync, renameSync } from "node:fs";
import { join } from "node:path";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { ON_BOARD } from "../phases/template";
import { manualReadLine } from "../plan/banner";
import { RECORD_REF } from "../record/layout";
import type { runCoordinationRequest } from "../runtime/codex/coordination-request";
import type { TestRepo } from "./git-repo";
import { pointer, SPEC } from "./join-fixtures";

interface Session {
  message(text: string, skill?: string): void;
  question(args: string[], answer: string, actual?: string): Promise<string>;
  invoke(...args: string[]): ReturnType<typeof runCoordinationRequest>;
}

export async function tidyChecks(repo: TestRepo, { invoke, message }: Session) {
  const remote = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
  const refs = () => remote("show-ref");
  const before = refs();
  const main = remote("rev-parse", "main");
  const tip = remote("rev-parse", RECORD_REF);
  const proof = join(repo.dir, ".git/spec-driven-codex-join-" + tip + ".json");
  const head = repo.git("rev-parse", "HEAD");
  const dir = "docs/specs/" + SPEC + "/";
  const file = dir + pointer("2");
  const read = () => readFileSync(join(repo.dir, file), "utf8");
  const original = read();
  const args = ["join", SPEC, "--tidy"];
  const request = () => message(args.join(" "), "spec");
  message("join " + SPEC, "spec");
  expect((await invoke(...args)).ok).toBeFalse();
  request();
  renameSync(proof, proof + ".moved");
  expect((await invoke(...args)).ok).toBeFalse();
  renameSync(proof + ".moved", proof);
  repo.write(file, original + "hold this local change\n");
  expect((await invoke("reply", "board")).ok).toBeFalse();
  expect(refs()).toBe(before);
  expect(await invoke(...args)).toMatchObject({ ok: true, value: { kind: "tidied", files: ["progress.md", pointer("1")],
    held: [{ pointer: pointer("2"), holders: ["tree work"] }] } });
  expect(remote("rev-parse", "main^")).toBe(main);
  expect(remote("show", "main:" + dir + "progress.md")).toContain(manualReadLine(SPEC));
  expect(remote("show", "main:" + file)).toContain("Alpha");
  expect(read()).toBe(original + "hold this local change\n");
  const published = refs();
  expect((await invoke(...args)).ok).toBeFalse();
  request();
  expect(await invoke(...args)).toMatchObject({ ok: true, value: { kind: "held" } });
  expect(refs()).toBe(published);
  repo.write(file, original);
  request();
  expect(await invoke(...args)).toMatchObject({ ok: true, value: { kind: "tidied", files: [pointer("2")], held: [] } });
  expect(remote("show", "main:" + file)).toContain(ON_BOARD);
  expect(remote("rev-parse", RECORD_REF)).toBe(tip);
  expect(repo.git("rev-parse", "HEAD")).toBe(head);
  expect(read()).toBe(original);
  expect(repo.git("status", "--porcelain")).toBe("");
}

export async function treeChecks(repo: TestRepo, { invoke, message }: Session) {
  const remote = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
  const refs = () => remote("show-ref");
  const before = refs();
  const main = remote("rev-parse", "main");
  const tip = remote("rev-parse", RECORD_REF);
  const head = repo.git("rev-parse", "HEAD");
  const file = "docs/specs/" + SPEC + "/" + pointer("2");
  const read = () => readFileSync(join(repo.dir, file), "utf8");
  const prior = read();
  const args = ["join", SPEC, "--from-tree"];
  const request = () => message(args.join(" "), "spec");
  message("join " + SPEC, "spec");
  expect((await invoke(...args)).ok).toBeFalse();
  request();
  expect((await invoke("reply", "tidy")).ok).toBeFalse();
  repo.write(file, prior + "Uncommitted edit\n");
  expect((await invoke(...args)).ok).toBeFalse();
  expect(read()).toBe(prior + "Uncommitted edit\n");
  repo.write(file, prior);
  const branch = "refs/heads/feat/" + SPEC;
  const moved = remote("commit-tree", head + "^{tree}", "-p", head, "-m", "moved feature tip");
  remote("update-ref", branch, moved, head);
  expect((await invoke(...args)).ok).toBeFalse();
  expect(remote("rev-parse", branch)).toBe(moved);
  remote("update-ref", branch, head, moved);
  expect(refs()).toBe(before);
  expect(await invoke(...args)).toMatchObject({ ok: true, value: { kind: "recorded", ticked: ["2.2"], registration: "ended" } });
  expect(remote("rev-parse", RECORD_REF + "^^")).toBe(tip);
  expect(remote("ls-tree", RECORD_REF, "--", "sessions/")).toBe("");
  const phase = JSON.parse(remote("show", RECORD_REF + ":specs/" + SPEC + "/phases/2.json"));
  expect(phase.tasks).toMatchObject([{ id: "2.1", done: false }, { id: "2.2", done: true, evidence: head,
    doneBySession: { ref: { source: LOCAL_CODEX, id: "namesake" } } }]);
  const after = refs();
  expect((await invoke(...args)).ok).toBeFalse();
  request();
  expect(await invoke(...args)).toMatchObject({ ok: true, value: { kind: "unchanged" } });
  expect(refs()).toBe(after);
  expect(remote("rev-parse", "main")).toBe(main);
  expect(repo.git("rev-parse", "HEAD")).toBe(head);
  expect(read()).toBe(prior);
  expect(repo.git("status", "--porcelain")).toBe("");
}
