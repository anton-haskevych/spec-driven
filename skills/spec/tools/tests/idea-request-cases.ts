import { expect } from "bun:test";
import { existsSync, readFileSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { loadBacklog, parseBacklogItem } from "../backlog/items";
import { RECORD_REF } from "../record/layout";
import type { Pickup } from "../runtime/codex/pickup-state";
import { ideaPaths } from "../runtime/codex/planning-entry-local";
import { nativeThread } from "./codex-fixture";
import type { TestRepo, WorkingCopy } from "./git-repo";
import { own, quote, slug } from "./planning-fixture";
import { livePackage } from "./planning-live-cases";

type Turn = { id: string; status: "inProgress" | "completed"; items: Record<string, unknown>[] };

function ideaSession(repo: TestRepo, pilot: WorkingCopy) {
  const { cwd, root, home, original, revision, socketPath, skill, plugin, catalog, serve, runScript } = livePackage(repo, pilot);
  const alias = { ...skill, name: "spec-driven:spec-idea", path: join(root, "skills/spec-idea/SKILL.md") };
  const thread = { ...nativeThread(own, cwd).thread, status: { type: "active", activeFlags: Array<string>() } };
  const turns: Turn[] = [];
  function next(text: string, selected?: typeof skill) {
    const prior = turns.at(-1);
    if (prior) prior.status = "completed";
    const id = "turn-" + turns.length;
    const content = [{ type: "text", text }, ...(selected ? [{ type: "skill", name: selected.name, path: selected.path }] : [])];
    const turn: Turn = { id, status: "inProgress", items: [{ type: "userMessage", id: "user-" + id, content }] };
    turns.push(turn);
    return turn;
  }
  let atDiscovery = () => {};
  const native = serve(socketPath, join(home, ".codex"), (method, params) => {
    if (method === "thread/loaded/list") {
      atDiscovery();
      return { data: [own], nextCursor: null };
    }
    if (method === "plugin/installed") return { marketplaces: [{ name: "isolated", plugins: [plugin] }], marketplaceLoadErrors: [] };
    if (method === "skills/list") return { data: [{ cwd, skills: [skill, alias], errors: [] }] };
    if (params.threadId !== own) return;
    if (method === "thread/read") return { thread: { ...thread, turns: params.includeTurns ? turns : [] } };
    if (method === "thread/turns/list") return { data: turns.toReversed().slice(0, Number(params.limit)), nextCursor: null };
  });
  const entry = join(root, "skills/spec/tools");
  const args = (selected: typeof skill, text: string) => ["--skill", selected.path, "--request", text,
    "--revision", revision, "--legacy-project", original, "--idea-slug", slug];
  const invoke = (argv: string[], env?: Record<string, string>) =>
    runScript(join(entry, "tests/idea-request-child.ts"), [cwd, root, revision, original, ...argv], {}, env);
  const head = () => pilot.git("rev-parse", "HEAD");
  function answer(turn: Turn, question: string, reply: string) {
    const final = { type: "agentMessage", id: "final-" + turn.id, phase: "final_answer", text: question };
    turn.items.push(final);
    next(reply);
    return final;
  }
  return { root, cwd, native, catalog, entry, runScript, skill, alias, thread, plugin, home, original, revision,
    next, args, invoke, answer, turns, head, onDiscovery(fn: () => void) { atDiscovery = fn; } };
}

export async function ideaRequests(repo: TestRepo, pilot: WorkingCopy) {
  const { cwd, native, catalog, entry, runScript, skill, alias, thread, plugin, home, original, revision,
    next, args, invoke, answer, turns, head, onDiscovery } = ideaSession(repo, pilot);
  const start = head();
  const { open } = ideaPaths(slug);
  const text = "idea " + quote;
  const capture = [...args(skill, text), "--", "capture", "Cart totals"];
  try {
    const ask = next(text, skill);
    const ordinary = await runScript(join(entry, "codex.ts"), args(skill, text), {});
    expect(ordinary.code).toBe(1);
    expect(ordinary.out).toContain("local planning disabled pending installed acceptance");
    expect(native.methods.size).toBe(0);
    for (const copy of [pilot, repo]) {
      expect((await invoke(capture)).code).toBe(1);
      copy.git("remote", "remove", "origin");
    }
    expect(native.methods.size).toBe(0);
    expect((await invoke(capture, { CODEX_THREAD_ID: "wrong-author" })).code).toBe(1);
    thread.cwd = original;
    expect((await invoke(capture)).code).toBe(1);
    thread.cwd = cwd;
    plugin.enabled = false;
    expect((await invoke(capture)).code).toBe(1);
    plugin.enabled = true;
    for (const bad of [text.trimEnd().replace("  ", " "), "idea another request"]) {
      expect((await invoke([...args(skill, bad), "--", "capture", "Cart totals"])).code).toBe(1);
    }
    for (const bad of [capture.map(arg => arg === revision ? "sha256:" + "0".repeat(64) : arg),
      capture.map(arg => arg === original ? cwd : arg), [...capture, "--confirmed"], ["reply", ...capture]]) {
      expect((await invoke(bad)).code).toBe(1);
    }
    onDiscovery(() => pilot.git("remote", "add", "origin", repo.origin));
    expect((await invoke(capture)).code).toBe(1);
    onDiscovery(() => {});
    pilot.git("remote", "remove", "origin");
    thread.status.activeFlags.push("waitingOnUserInput");
    expect((await invoke(capture)).code).toBe(1);
    thread.status.activeFlags.pop();
    expect(head()).toBe(start);
    const saved = await invoke(capture);
    expect(turns).toHaveLength(1);
    const message = ask.items[0]!;
    const originalId = message.id;
    message.id = "another-receipt";
    expect((await invoke(capture)).code).toBe(1);
    message.id = originalId;
    expect((await invoke([...capture.slice(0, -1), "Changed title"])).code).toBe(1);
    expect(saved.code, saved.error).toBe(0);
    expect(saved.out).toContain(head());
    expect(saved.out).toContain("Publication pending");
    expect(pilot.git("rev-parse", "HEAD^")).toBe(start);
    const first = pilot.git("show", "HEAD:" + open);
    expect(first).toBe('---\ntitle: "Cart totals"\n---\n' + quote);
    expect(pilot.git("diff", "--name-only", start)).toBe(open);
    const initial = head();
    // Even at exactly the original HEAD, the spent receipt cannot be replayed.
    pilot.git("switch", "-q", "-c", "saved");
    pilot.git("branch", "-f", "main", start);
    pilot.git("switch", "-q", "main");
    expect((await invoke(capture)).code).toBe(1);
    expect(head()).toBe(start);
    pilot.git("switch", "-q", "saved");

    const detail = "Also show  the original amount!";
    const overlap = next(detail, alias);
    const append = [...args(alias, detail), "--", "append"];
    expect((await invoke([...args(alias, detail), "--", "capture", "Different"])).code).toBe(1);
    const more = await invoke(append);
    expect(more.code, more.error).toBe(0);
    expect(more.out).toContain("Append");
    expect(more.out).toContain(open);
    answer(overlap, more.out, "Add it to this idea");
    const appended = await invoke(["reply", ...append]);
    expect(appended.code, appended.error).toBe(0);
    expect(pilot.git("rev-parse", "HEAD^")).toBe(initial);
    expect(pilot.git("show", "HEAD:" + open)).toBe(first + "\n" + detail);
    expect(pilot.git("diff", "--name-only", initial)).toBe(open);

    const late = "Show taxes too";
    const pending = next(late, alias);
    const changed = [...args(alias, late), "--", "append"];
    answer(pending, (await invoke(changed)).out, "Add it to this idea");
    pilot.commitAll("Move the branch after the prompt");
    const moved = head();
    expect((await invoke(["reply", ...changed])).code).toBe(1);
    expect(head()).toBe(moved);
    expect(repo.git("rev-parse", "HEAD")).toBe(start);
    expect(repo.git("--git-dir", repo.origin, "rev-parse", "HEAD")).toBe(start);
    for (const copy of [repo, pilot]) {
      expect(copy.git("status", "--porcelain")).toBe("");
      expect(existsSync(join(copy.dir, ".git/spec-board"))).toBeFalse();
    }
    expect(native.methods).toEqual(new Set(["thread/loaded/list", "thread/read", "thread/turns/list", "plugin/installed", "skills/list"]));
    expect(catalog.methods.size).toBe(0);
  } finally {
    native.stop();
    catalog.stop();
  }
}

export async function endIdea(repo: TestRepo, pilot: WorkingCopy, action: "close" | "drop") {
  for (const copy of [repo, pilot]) copy.git("remote", "remove", "origin");
  const { open, closed } = ideaPaths(slug);
  const sibling = ideaPaths("other-totals");
  const before = "---\ntitle: Cart totals\npriority: p1\ntags: [shop]\n---\n" + quote;
  pilot.write(open, before);
  pilot.write(sibling.open, before);
  pilot.write(ideaPaths("earlier").closed, before.replace("priority:", "resolution: fixed\npriority:"));
  pilot.commitAll("Keep distinct ideas with identical wording");
  const { cwd, next, args, invoke, answer, head, native, catalog, skill, alias, original, revision, root, onDiscovery } =
    ideaSession(repo, pilot);
  const start = head();
  const source = repo.git("rev-parse", "HEAD");
  const reason = action === "close" ? 'fixed in a3f9c21: keep  both #42' : 'duplicate: "coupons" #42';
  const selected = action === "close" ? skill : alias;
  const text = (selected === skill ? "idea " : "") + action + " " + slug + " " + reason;
  const request = [...args(selected, text), "--", action];
  const reply = ["reply", ...request];
  try {
    const ask = next(text, selected);
    const question = await invoke(request);
    expect(question.code, question.error).toBe(0);
    expect(question.out).toContain(open);
    expect(question.out).toContain(closed);
    expect(question.out).toContain(reason);
    expect(question.out).toContain(action === "close" ? "Close" : "Drop");
    expect(head()).toBe(start);
    expect(pilot.git("status", "--porcelain")).toBe("");
    const final = answer(ask, question.out, action === "drop" ? "Drop this idea" : "Close this idea");
    for (const bad of [reply.map(arg => arg === slug ? "other-totals" : arg),
      [...reply.slice(0, -1), action === "close" ? "drop" : "close"],
      reply.map(arg => arg === text ? text + " changed" : arg)]) {
      expect((await invoke(bad)).code).toBe(1);
    }
    final.text = question.out.replace(reason, "something else");
    expect((await invoke(reply)).code).toBe(1);
    final.text = question.out;
    onDiscovery(() => repo.git("update-ref", RECORD_REF, source));
    expect((await invoke(reply)).code).toBe(1);
    expect(repo.git("rev-parse", RECORD_REF)).toBe(source);
    onDiscovery(() => {});
    repo.git("update-ref", "-d", RECORD_REF);
    const pending = JSON.stringify({ schema: 2, mode: "review", outgoing: own, spec: "other-totals", cwd,
      original, head: start, root, revision } satisfies Pickup);
    const receipt = ".git/spec-driven-pickup.json";
    pilot.write(receipt, pending);
    expect((await invoke(reply)).code).toBe(1);
    expect(readFileSync(join(cwd, receipt), "utf8")).toBe(pending);
    unlinkSync(join(cwd, receipt));
    expect(head()).toBe(start);
    expect(pilot.git("status", "--porcelain")).toBe("");
    const saved = await invoke(reply);
    expect(saved.code, saved.error).toBe(0);
    expect(saved.out).toContain(head());
    expect(saved.out).toContain("Publication pending");
    expect(pilot.git("rev-parse", "HEAD^")).toBe(start);
    expect(pilot.git("diff", "--no-renames", "--name-only", start, "HEAD").split("\n").sort()).toEqual([open, closed].sort());
    expect(loadBacklog(cwd).map(item => item.slug)).toEqual(["other-totals"]);
    expect(existsSync(join(cwd, open))).toBeFalse();
    const archived = readFileSync(join(cwd, closed), "utf8");
    expect(archived.replace(/^resolution: .*\n/m, "")).toBe(before);
    expect(parseBacklogItem(closed, slug, archived)?.resolution).toBe(action === "close" ? reason : "dropped — " + reason);
    const end = head();
    expect((await invoke(reply)).code).toBe(1);
    expect(head()).toBe(end);
    expect(repo.git("rev-parse", "HEAD")).toBe(source);
    expect(repo.git("--git-dir", repo.origin, "rev-parse", "HEAD")).toBe(source);
    expect(pilot.git("status", "--porcelain")).toBe("");
    expect(existsSync(join(cwd, ".git/spec-board"))).toBeFalse();
    expect(catalog.methods.size).toBe(0);
  } finally {
    native.stop();
    catalog.stop();
  }
}
