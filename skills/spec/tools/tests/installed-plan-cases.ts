import { expect } from "bun:test";
import { existsSync, readFileSync, renameSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gitAt } from "../core/git";
import type { Runner } from "../core/run";
import { LOCAL_CODEX } from "../hooks/codex-scope";
import { manualReadLine } from "../plan/banner";
import { validateRecordDoc } from "../plan/kinds";
import { RECORD_REF } from "../record/layout";
import { gitRecordPort } from "../record/ref";
import { writeRecord } from "../record/write";
import type { runPlanApply } from "../runtime/codex/plan-apply";
import { sessionDocPath } from "../sessions/session-doc";
import { nativeThread } from "./codex-fixture";
import type { TestRepo } from "./git-repo";
import type { withBoardPilot } from "./installed-board-pilot";
import { joinedDocs, phaseDoc } from "./record-factories";

type Host = Parameters<Parameters<typeof withBoardPilot>[2]>[0];

export async function installedPlan(repo: TestRepo, host: Host, input: { draft: string; race: boolean; runner: Runner }) {
  const { draft, race, runner } = input;
  const { codex, args, bin, pilot, cwd, env, sessionId, replies } = host;
  const remote = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
  const refs = () => remote("show-ref");
  const initial = refs();
  const head = pilot.git("rev-parse", "HEAD");
  const folder = "docs/specs/beta/";
  const progress = join(cwd, folder, "progress.md");
  const prose = join(cwd, folder, "phases/phase-1-schema.md");
  const file = join(cwd, "draft.json");
  for (const path of ["CLAUDE.md", "phases/phase-1-schema.md", "phases/phase-2-api.md"])
    pilot.write(folder + path, readFileSync(join(repo.dir, folder, path), "utf8"));
  pilot.write("draft.json", draft);
  const script = join(codex, "skills/spec/tools/tests/installed-plan-apply.ts");
  const skill = { type: "skill", name: "spec-driven:spec", path: join(codex, "skills/spec/SKILL.md") };
  const message = { type: "text", text: "create beta" };
  const turns = [{ id: "create", status: "inProgress", items: [
    { type: "userMessage", id: "input", content: [skill, message] },
  ] as object[] }];
  replies["thread/read"] = { thread: { ...nativeThread(sessionId, cwd).thread, turns, threadSource: null,
    ephemeral: false, status: { type: "active", activeFlags: [] } } };
  replies["thread/turns/list"] = ({ limit }: { limit: number }) => ({
    data: turns.toReversed().slice(0, limit).map(({ id, status }) => ({ id, status })), nextCursor: null,
  });
  async function invoke(confirm: boolean, denied = false, author = env.GIT_AUTHOR_NAME) {
    const argv = confirm ? ["reply", "plan"] : ["plan", "apply", "beta", "--file", "draft.json"];
    const proc = Bun.spawn([process.execPath, script, ...args, ...argv], {
      cwd, stdout: "pipe", stderr: "pipe", timeout: 90_000, env: { ...env, CODEX_THREAD_ID: sessionId, GIT_AUTHOR_NAME: author },
    });
    const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
    expect(code, out + err).toBe(denied ? 1 : 0);
    const result: Awaited<ReturnType<typeof runPlanApply>> = JSON.parse(out);
    expect(result.ok).toBe(!denied);
    return result;
  }
  if (!race) {
    writeFileSync(progress, "Keep this file");
    const refused = await invoke(false, true);
    expect(refused).toMatchObject({ reason: expect.stringContaining("progress.md") });
    expect(readFileSync(progress, "utf8")).toBe("Keep this file");
    unlinkSync(progress);
    renameSync(prose, prose + ".other");
    symlinkSync(prose + ".other", prose);
    await invoke(false, true);
    unlinkSync(prose);
    renameSync(prose + ".other", prose);
    message.text = "create another";
    await invoke(false, true);
    message.text = "create beta";
  }
  const preview = await invoke(false);
  if (!preview.ok || preview.value.kind !== "question") throw Error("missing plan question");
  const text = preview.value.finalAnswer;
  expect(text).toContain(head);
  expect(text).toContain("meta.json");
  expect(text).toContain("specs/beta/spec.json");
  expect(text).toContain("specs/beta/prs/A.json");
  expect(text).toContain("cards/");
  expect(text).toContain("1.1");
  expect(text).toContain(manualReadLine("beta"));
  expect(refs()).toBe(initial);
  expect(existsSync(progress)).toBeFalse();
  const ask = { type: "agentMessage", id: "question", phase: "final_answer", text };
  const response = { type: "text", text: "Yes, create this board plan" };
  turns[0]!.status = "completed";
  turns[0]!.items.push(ask);
  turns.push({ id: "approve", status: "inProgress", items: [{ type: "userMessage", id: "reply", content: [response] }] });
  if (race) {
    const git = Bun.which("git");
    if (!git) throw Error("missing git");
    writeFileSync(join(bin, "git"), '#!/bin/sh\nif [ "$1" = push ]; then echo "Do not overwrite" > "' + progress
      + '"; fi\nexec "' + git + '" "$@"\n', { mode: 0o755 });
  } else {
    response.text = "Yes, but wait";
    await invoke(true, true);
    response.text = "Yes, create this board plan";
    ask.text = text.replace("Schema", "Replacement");
    await invoke(true, true);
    ask.text = text;
    writeFileSync(file, draft + "\n");
    await invoke(true, true);
    writeFileSync(file, draft);
    const original = readFileSync(prose, "utf8");
    writeFileSync(prose, original + "change\n");
    await invoke(true, true);
    writeFileSync(prose, original);
    await invoke(true, true, "Another author");
    const port = gitRecordPort(gitAt(repo.dir, runner));
    if (!port) throw Error("no fixture board");
    const peer = await writeRecord(port, () => ({ ops: Object.entries(joinedDocs("other", [phaseDoc()]))
      .map(([path, doc]) => ({ op: "create", path, doc })) }), { validate: validateRecordDoc });
    if (peer.kind !== "landed") throw Error(peer.kind);
    await invoke(true, true);
    expect(remote("rev-parse", RECORD_REF)).toBe(peer.tip);
    remote("update-ref", "-d", RECORD_REF, peer.tip);
    expect(refs()).toBe(initial);
    expect(existsSync(progress)).toBeFalse();
  }
  const result = await invoke(true);
  if (!result.ok || result.value.kind !== "applied") throw Error("no applied result");
  const { sha, ended } = result.value;
  const actor = sessionDocPath({ source: LOCAL_CODEX, id: sessionId });
  expect(JSON.parse(remote("show", sha + ":" + actor))).toMatchObject({ ref: { source: LOCAL_CODEX, id: sessionId }, spec: "beta" });
  expect(JSON.parse(remote("show", RECORD_REF + ":specs/beta/spec.json"))).toMatchObject({ phases: ["1", "2"], planVersion: 1, joinedFrom: head });
  expect(JSON.parse(remote("show", RECORD_REF + ":specs/beta/phases/2.json"))).toMatchObject({ needs: ["1"], tasks: [{ id: "2.1", text: "Route", done: false }] });
  if (race) {
    expect(result.value.progress).toBe("pending");
    expect(result.value.line).toContain("Do not repeat");
    expect(readFileSync(progress, "utf8")).toBe("Do not overwrite\n");
    expect(remote("rev-parse", RECORD_REF)).toBe(sha);
  } else {
    expect(ended).toBe(remote("rev-parse", RECORD_REF));
    expect(remote("diff", "--name-status", sha, RECORD_REF)).toBe("D\t" + actor);
    expect(result.value.progress).toBe("created");
    expect(readFileSync(progress, "utf8")).toContain(manualReadLine("beta"));
    const after = refs();
    await invoke(true, true);
    unlinkSync(progress);
    turns.splice(1);
    turns[0]!.id = "again";
    turns[0]!.status = "inProgress";
    turns[0]!.items.pop();
    const repeated = await invoke(false, true);
    expect(repeated).toMatchObject({ reason: expect.stringContaining("already has a board plan") });
    expect(existsSync(progress)).toBeFalse();
    expect(refs()).toBe(after);
  }
  expect(remote("rev-parse", "main")).toBe(head);
  expect(pilot.git("rev-parse", "HEAD")).toBe(head);
  expect(readFileSync(file, "utf8")).toBe(draft);
}
