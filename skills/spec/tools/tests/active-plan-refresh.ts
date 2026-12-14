import { expect } from "bun:test";
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { phaseDocPath, specDocPath } from "../plan/kinds";
import { RECORD_REF } from "../record/layout";
import type { prepareActiveClaudePlan, confirmActiveClaudePlan } from "../runtime/claude/active-plan";
import type { SessionRef } from "../runtime/sessions";
import { sessionDocPath } from "../sessions/session-doc";
import type { nativeTurns } from "./claude-handoff-authority-fixture";
import type { TestRepo } from "./git-repo";
import { SPEC } from "./join-fixtures";

type Result = Awaited<ReturnType<typeof prepareActiveClaudePlan | typeof confirmActiveClaudePlan>>;
interface Host {
  own: SessionRef;
  turns: ReturnType<typeof nativeTurns>;
  invoke(step: string, turn: string, command: "edit" | "join"): Promise<Result>;
}

export async function activePlanRefresh(repo: TestRepo, { turns, invoke, own }: Host) {
  const remote = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
  const progress = "docs/specs/" + SPEC + "/progress.md";
  const file = join(repo.dir, progress);
  const local = readFileSync(file, "utf8");
  const head = repo.git("rev-parse", "HEAD");
  const preview = async (command: "edit" | "join") => {
    turns.user((command === "edit" ? "update " : "join ") + SPEC);
    const result = await invoke("question", "", command);
    if (!result.ok || typeof result.value !== "string") throw Error(result.ok ? "missing question" : result.reason);
    if (command === "edit") {
      expect(result.value).toContain(progress);
      expect(result.value).toContain(remote("rev-parse", "main"));
      expect(result.value).toContain("Local files stay unchanged");
    }
    turns.final(result.value);
    return turns.user(command === "edit" ? "Yes, update this plan" : "Yes, join this spec");
  };
  const joined = await invoke("approve", await preview("join"), "join");
  if (!joined.ok) throw Error(joined.reason);
  const board = remote("rev-parse", RECORD_REF);
  const banner = remote("rev-parse", "main");
  expect(remote("rev-parse", banner + "^")).toBe(head);
  expect(remote("show", banner + ":" + progress)).toContain("On the board since");
  expect(readFileSync(file, "utf8")).toBe(local);
  turns.final("Joined.");
  repo.write("src/local.ts", "staged work\n");
  repo.git("add", "src/local.ts");
  repo.write("src/local.ts", "unstaged work\n");
  const status = repo.git("status", "--porcelain");
  expect(status).toBe("AM src/local.ts");
  const proof = join(repo.dir, ".git/spec-driven-claude-join-" + board + ".json");
  renameSync(proof, proof + ".missing");
  turns.user("update " + SPEC);
  expect((await invoke("question", "", "edit")).ok).toBeFalse();
  renameSync(proof + ".missing", proof);
  turns.final("Missing evidence.");

  const old = await preview("edit");
  const moved = remote("commit-tree", banner + "^{tree}", "-p", banner, "-m", "new main");
  remote("update-ref", "refs/heads/main", moved, banner);
  expect((await invoke("approve", old, "edit")).ok).toBeFalse();
  expect(remote("rev-parse", RECORD_REF)).toBe(board);
  expect(remote("rev-parse", "main")).toBe(moved);
  remote("update-ref", "refs/heads/main", banner, moved);
  turns.final("Main changed.");

  const dirty = await preview("edit");
  expect((await invoke("dirty", dirty, "edit")).ok).toBeFalse();
  expect(readFileSync(file, "utf8")).toBe("Local progress in flight.\n");
  expect(remote("rev-parse", RECORD_REF)).toBe(board);
  writeFileSync(file, local);
  turns.final("Preserved local progress.");

  const stale = await preview("edit");
  const newer = remote("commit-tree", board + "^{tree}", "-p", board, "-m", "new board revision");
  remote("update-ref", RECORD_REF, newer, board);
  expect((await invoke("approve", stale, "edit")).ok).toBeFalse();
  expect(remote("rev-parse", RECORD_REF)).toBe(newer);
  turns.final("Refresh the question.");
  const turn = await preview("edit");
  const updated = await invoke("approve", turn, "edit");
  if (!updated.ok) throw Error(updated.reason);
  const landed = remote("rev-parse", RECORD_REF);
  expect(updated).toMatchObject({ value: { kind: "landed", sha: landed }, attemptedBy: { ref: own } });
  expect(remote("rev-parse", landed + "^")).toBe(newer);
  expect(JSON.parse(remote("show", landed + ":" + specDocPath(SPEC)))).toMatchObject({ planVersion: 2 });
  expect(JSON.parse(remote("show", landed + ":" + sessionDocPath(own)))).toMatchObject({ ref: own, planVersion: 2 });
  expect(remote("show", landed + ":" + phaseDocPath(SPEC, "2"))).toContain("Approved wording");
  expect((await invoke("approve", turn, "edit")).ok).toBeFalse();
  expect(remote("rev-parse", RECORD_REF)).toBe(landed);
  expect(remote("rev-parse", "main")).toBe(banner);
  expect(repo.git("rev-parse", "HEAD")).toBe(head);
  expect(readFileSync(file, "utf8")).toBe(local);
  expect(repo.git("status", "--porcelain")).toBe(status);
  expect(repo.git("show", ":src/local.ts")).toBe("staged work");
  expect(readFileSync(join(repo.dir, "src/local.ts"), "utf8")).toBe("unstaged work\n");
}
