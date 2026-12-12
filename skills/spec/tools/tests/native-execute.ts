import { expect } from "bun:test";
import { existsSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { claimRef } from "../claims/remote-payload";
import type { Result } from "../core/result";
import { successFile } from "../runtime/codex/managed-entry-intent";
import { claimPath } from "./claims-managed-fixture";
import type { TestRepo } from "./git-repo";
import { managedFeedbackChecks } from "./managed-feedback";
import { nativeHandoffChecks } from "./native-handoff";
import { nativeUpdateChecks } from "./native-update";

type Host = Parameters<typeof nativeHandoffChecks>[1];
interface Direct {
  joined: boolean;
  fresh: boolean;
  entry: string;
  request: { text: string };
  skill: { name: string; path: string };
  invoke(phase?: string): Promise<Result<unknown>>;
  steer(enabled: boolean): void;
}

export async function nativeExecuteChecks(repo: TestRepo, host: Host, step: Direct) {
  const { entry, fresh, joined, invoke, request, skill, steer } = step;
  const marker = entry + ".installed";
  const refs = () => repo.git("ls-remote", "origin");
  const before = refs();
  const plan = joined ? "joined" : "files";
  expect((await invoke("2")).ok).toBeFalse();
  if (fresh) {
    request.text = "resume alpha 1";
    expect((await invoke()).ok).toBeFalse();
    request.text = "execute alpha 1";
  } else if (joined) {
    const selected = { ...skill };
    skill.name = "spec-driven:spec-resume";
    skill.path = join(host.root, "skills/spec-resume/SKILL.md");
    expect((await invoke()).ok).toBeFalse();
    Object.assign(skill, selected);
  } else {
    steer(true);
    expect((await invoke()).ok).toBeFalse();
    expect(request.text).toBe("Wait");
    steer(false);
    request.text = "alpha 1";
    writeFileSync(marker, JSON.stringify({ schema: 1, stage: "orientation", turn: "old" }));
    expect((await invoke()).ok).toBeFalse();
    expect(readFileSync(marker, "utf8")).toContain("orientation");
    unlinkSync(marker);
  }
  expect(existsSync(entry)).toBeFalse();
  expect(existsSync(successFile(entry))).toBeFalse();
  expect(existsSync(join(host.cwd, claimPath))).toBeFalse();
  expect(refs()).toBe(before);
  const ready = await invoke();
  if (!ready.ok) throw Error(ready.reason);
  expect(ready.value).toEqual({ kind: "working", pack: expect.stringContaining("explicit request"), plan });
  const intent = JSON.parse(readFileSync(entry, "utf8"));
  expect(intent).toMatchObject({ stage: "claim", mode: "execute", execute: { plan }, own: { id: host.sessionId } });
  expect(intent.target.fresh).toBe(fresh ? true : undefined);
  expect(intent.resume).toBeUndefined();
  expect(intent.orientationTurn).toBeUndefined();
  expect(JSON.parse(readFileSync(marker, "utf8"))).toMatchObject({ stage: "ready", turn: host.current.id });
  const held = refs();
  expect(held).toContain(claimRef("alpha", "1"));
  expect((await invoke()).ok).toBeFalse();
  expect(refs()).toBe(held);
  if (!joined && !fresh) await managedFeedbackChecks(repo, host, entry);
  if (fresh) await nativeHandoffChecks(repo, host, true);
  else await nativeUpdateChecks(repo, host, joined, entry);
}
