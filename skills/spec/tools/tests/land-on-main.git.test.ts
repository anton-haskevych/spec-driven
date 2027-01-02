import { nothingHeard } from "./upkeep-project";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { cardDoc, sourceDoc } from "./record-factories";
import { validateRecordDoc } from "../plan/kinds";
import { writeRecord } from "../record/write";
import { boardUpkeep } from "../plan/board-upkeep";
import { gitRecordPort } from "../record/ref";
import { RECORD_REF } from "../record/layout";
import { blobVersion } from "../record/document";
import { gitHistory } from "../record/git-history";
import { chmodSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { gitAt } from "../core/git";
import { landOnMain, type MainEditPlan } from "../core/land-on-main";
import type { Runner } from "../core/run";
import { isolatedAsyncRunner, isolatedRunner, repoWithOrigin, type TestRepo } from "./git-repo";
import type { CommittedDocs } from "../core/spec-docs";

const NOTE = "docs/specs/a/notes.md";

describe("landOnMain (real git)", () => {
  let repo: TestRepo;

  beforeEach(() => {
    repo = repoWithOrigin("spec-land-on-main-");
    repo.write(NOTE, "one\n");
    repo.commitAll("notes");
    repo.git("push", "-q", "origin", "main");
  });

  afterEach(() => repo.cleanup());

  const upstream = (...args: string[]) => repo.git("--git-dir", repo.origin, ...args);
  const record = (path: string) => JSON.parse(upstream("show", RECORD_REF + ":" + path));
  const backlog = "docs/specs/_backlog/";
  const original = "---\r\ntitle: Build: results\r\n---\r\n  Run 12345678901\r\n";
  function publish(files: Record<string, string>) {
    for (const [path, text] of Object.entries(files)) repo.write(path, text);
    repo.commitAll("publish backlog");
    repo.git("push", "-q", "origin", "main");
  }

  function upkeep(runner: Runner = isolatedRunner, project = "") {
    const git = gitAt(join(repo.dir, project), runner);
    return boardUpkeep({ git, port: gitRecordPort(git)!, branch: "main", asyncRunner: isolatedAsyncRunner,
      now: () => new Date("2026-12-26T14:00:00Z"), authorized: () => true, ...nothingHeard });
  }

  test("upkeep retries the archive and removal together without taking a competing path or touching the checkout", async () => {
    const root = "nested/" + backlog;
    const file = root + "café[1].md";
    const closed = root + "_closed/café[1]";
    const late = root + "late.md", archiveDir = root + "_closed/";
    publish({ [file]: original, [closed + ".md"]: "first", [late]: original,
      [root + "x.md"]: original, [root + "x-2.md"]: original, [archiveDir + "x.md"]: "occupied" });
    const other = repo.clone("other");
    repo.write(file, "staged");
    repo.git("add", file);
    repo.write(file, "working");
    const index = repo.git("write-tree"), head = repo.git("rev-parse", "HEAD");
    let competitor: string | undefined;
    const racing: Runner = { run(argv, options) {
      if (!competitor && argv[1] === "push" && argv.at(-1)?.endsWith(":refs/heads/main")) {
        other.write(closed + "-2.md", "second");
        other.write(late, original.replace("901", "902"));
        other.commitAll("competing archive");
        other.git("push", "-q", "origin", "main");
        competitor = other.git("rev-parse", "HEAD");
      }
      return isolatedRunner.run(argv, options);
    } };
    const report = await upkeep(racing, "nested");
    expect(report.problem).toBeUndefined();
    expect(competitor).toBeDefined();
    expect(upstream("rev-parse", "main:" + late)).toBe(blobVersion(original.replace("901", "902")));
    expect(upstream("show", "main:" + archiveDir + "x-2.md")).toContain("resolution: card c3");
    expect(upstream("show", "main:" + archiveDir + "x-3.md")).toContain("resolution: card c4");
    expect(upstream("rev-parse", "main^")).toBe(competitor!);
    expect(upstream("ls-tree", "main", "--", file)).toBe("");
    expect(upstream("show", "main:" + closed + ".md")).toBe("first");
    expect(upstream("show", "main:" + closed + "-2.md")).toBe("second");
    const archive = original.replace("---\r\n  Run", "resolution: card c1\r\n---\r\n  Run");
    expect(upstream("rev-parse", "main:" + closed + "-3.md")).toBe(blobVersion(archive));
    expect(record("sources/c1/a.json")).toMatchObject({ ref: backlog + "café[1].md", quote: "  Run [number]" });
    expect(repo.git("write-tree")).toBe(index);
    expect(repo.git("rev-parse", "HEAD")).toBe(head);
    expect(readFileSync(join(repo.dir, file), "utf8")).toBe("working");
    const before = upstream("rev-parse", "main", RECORD_REF);
    await upkeep(isolatedRunner, "nested");
    expect(upstream("rev-parse", "main", RECORD_REF)).toBe(before);
  }, 60000);

  test("only matching legacy creation fields authorize an archive after later card edits", async () => {
    const body = "---\ntitle: Invoices\ndue: 2026-12-31\ntags: [billing]\n---\nLeave two copies.\n";
    const files = { [backlog + "old.md"]: body, [backlog + "changed.md"]: body.replace("31", "30"),
      [backlog + "uncertain.md"]: body };
    publish(files);
    const port = gitRecordPort(gitAt(repo.dir, isolatedRunner))!;
    for (const [index, ref] of Object.keys(files).entries()) {
      const id = "c" + (index + 1);
      const card = cardDoc({ id, title: "Invoices", commitment: "idea", tags: ["billing"], due: "2026-12-31" });
      const source = sourceDoc({ card: id, app: "backlog", ref, quote: "Leave two copies.", occurredAt: card.createdAt });
      const added = await writeRecord(port, () => ({ ops: [
        { op: "create", path: "cards/0/" + id + ".json", doc: card },
        { op: "create", path: "sources/" + id + "/a.json", doc: source },
      ], message: index === 2 ? "restored snapshot" : "record: card add " + id }), { validate: validateRecordDoc });
      expect(added.kind).toBe("landed");
    }
    await writeRecord(port, () => ({ ops: [
      { op: "update", path: "cards/0/c1.json", patch: { title: "Renamed", status: "done", closed: { by: "Pat", at: "2026-12-26", why: "Sent" } } },
      { op: "update", path: "cards/0/c2.json", patch: { due: "2026-12-30" } },
    ] }), { validate: validateRecordDoc });
    const tip = upstream("rev-parse", RECORD_REF);
    const report = await upkeep();
    expect(report.problem).toBeUndefined();
    expect(upstream("ls-tree", "main", "--", backlog + "old.md")).toBe("");
    expect(upstream("show", "main:" + backlog + "_closed/old.md")).toContain("resolution: card c1");
    expect(upstream("rev-parse", RECORD_REF)).toBe(tip);
    expect(record("cards/0/c1.json")).toMatchObject({ title: "Renamed", status: "done" });
    expect(report.archives).toMatchObject([{ spec: "changed.md", reason: expect.stringContaining("changed") },
      { spec: "uncertain.md", reason: expect.stringContaining("prove") }]);
    for (const file of ["changed.md", "uncertain.md"])
      expect(upstream("rev-parse", "main:" + backlog + file)).toBe(blobVersion(files[backlog + file]!));
  }, 60000);

  test("lost replies and protected main recover once and leave a changed number open", async () => {
    const file = backlog + "build.md", changed = backlog + "more.md";
    publish({ [file]: original, [changed]: original });
    const first = upstream("rev-parse", "main");
    const loseReply = (ref: string): Runner => ({ run(argv, options) {
      const result = isolatedRunner.run(argv, options);
      if (argv[1] === "push" && argv.at(-1)?.endsWith(":" + ref) && !result.code)
        return { code: 1, stdout: "", stderr: "lost response" };
      return result;
    } });
    const lost = await upkeep(loseReply(RECORD_REF));
    expect(lost.problem).toContain("lost response");
    expect(upstream("rev-parse", "main")).toBe(first);
    const tip = upstream("rev-parse", RECORD_REF);
    const git = gitAt(repo.dir, isolatedRunner);
    const history = gitHistory(git, gitRecordPort(git)!);
    expect(history.commits(undefined, tip)).toMatchObject({ ok: true, value: [{ imported: ["c1", "c2"] }] });
    const protectedMain: Runner = { run(argv, options) {
      if (argv[1] === "push" && argv.at(-1)?.endsWith(":refs/heads/main"))
        return { code: 1, stdout: "!\tHEAD:refs/heads/main\t[remote rejected] (protected)\n", stderr: "" };
      return isolatedRunner.run(argv, options);
    } };
    const blocked = await upkeep(protectedMain);
    expect(blocked.problem).toContain("protected");
    expect(blocked.imported).toEqual(["c1", "c2"]);
    expect(blocked.archives).toHaveLength(2);
    expect(upstream("rev-parse", "main")).toBe(first);
    const newer = original.replace("901", "902");
    publish({ [changed]: newer });
    const recovered = await upkeep(loseReply("refs/heads/main"));
    expect(recovered.archives).toMatchObject([{ spec: "more.md", reason: expect.stringContaining("changed") }]);
    const main = upstream("rev-parse", "main");
    await upkeep();
    expect(upstream("rev-parse", "main")).toBe(main);
    expect(upstream("rev-parse", RECORD_REF)).toBe(tip);
    expect(upstream("show", "main:" + backlog + "_closed/build.md")).toContain("resolution: card c1");
    expect(upstream("rev-parse", "main:" + changed)).toBe(blobVersion(newer));
    expect(upstream("ls-tree", "main", "--", file, backlog + "_closed/more.md")).toBe("");
  }, 60000);

  const onOrigin = () => repo.git("--git-dir", repo.origin, "show", `main:${NOTE}`);
  const appendLine = (line: string) => (docs: CommittedDocs): MainEditPlan<string> => {
    const file = NOTE, text = docs.read(NOTE) ?? "";
    return text.includes(line) ? { kind: "unchanged", reason: `${line} already there` } : { kind: "write", file, text: `${text}${line}\n`, message: `add ${line}`, landed: line };
  };
  const land = (plan: (docs: CommittedDocs) => MainEditPlan<string>, runner: Runner = isolatedRunner) => landOnMain(gitAt(repo.dir, runner), "main", plan);

  test("the plan reads the fetched tip, and the commit lands there without touching the checkout", async () => {
    const other = repo.clone("other");
    other.write(NOTE, "one\ntwo\n");
    other.commitAll("two");
    other.git("push", "-q", "origin", "main");
    const head = repo.git("rev-parse", "HEAD");

    const outcome = await land(appendLine("three"));
    expect(outcome).toMatchObject({ kind: "landed", landed: "three" });
    expect(onOrigin()).toBe("one\ntwo\nthree");
    expect(repo.git("rev-parse", "HEAD")).toBe(head);
    expect(repo.git("status", "--porcelain")).toBe("");
  });

  test("an unchanged plan commits nothing and says why", async () => {
    const before = repo.git("--git-dir", repo.origin, "rev-parse", "main");
    expect(await land(appendLine("one"))).toEqual({ kind: "unchanged", reason: "one already there" });
    expect(repo.git("--git-dir", repo.origin, "rev-parse", "main")).toBe(before);
  });

  test("a push that loses the race re-plans on the new tip", async () => {
    const other = repo.clone("other");
    let raced = false;
    const racing: Runner = {
      run(argv, options) {
        if (!raced && argv[1] === "push") {
          raced = true;
          other.write(NOTE, "one\nraced\n");
          other.commitAll("raced");
          other.git("push", "-q", "origin", "main");
        }
        return isolatedRunner.run(argv, options);
      },
    };
    expect(await land(appendLine("mine"), racing)).toMatchObject({ kind: "landed" });
    expect(onOrigin()).toBe("one\nraced\nmine");
  });

  test("the push skips pre-push hooks, never prompts and has a time limit", async () => {
    repo.write(".git/hooks/pre-push", "#!/bin/sh\nexit 1\n");
    chmodSync(join(repo.dir, ".git/hooks/pre-push"), 0o755);
    const seen: { argv: readonly string[]; prompt?: string; timeoutMs?: number }[] = [];
    const recording: Runner = {
      run(argv, options) {
        if (argv[1] === "push" || argv[1] === "fetch") seen.push({ argv, prompt: options?.env?.GIT_TERMINAL_PROMPT, timeoutMs: options?.timeoutMs });
        return isolatedRunner.run(argv, options);
      },
    };
    expect(await land(appendLine("hooked"), recording)).toMatchObject({ kind: "landed" });
    expect(onOrigin()).toBe("one\nhooked");
    expect(seen.map((call) => call.argv[1])).toEqual(["fetch", "push"]);
    for (const call of seen) expect(call).toMatchObject({ prompt: "0", timeoutMs: 10_000 });
    expect(seen[1]?.argv).toContain("--no-verify");
  });

  test("an unreachable origin fails with git's reason and writes nothing", async () => {
    repo.git("remote", "set-url", "origin", join(repo.dir, "no-such-origin"));
    const outcome = await land(appendLine("lost"));
    expect(outcome.kind).toBe("failed");
    expect(outcome.kind === "failed" && outcome.reason).toStartWith("can't read origin/main:");
  });

  test("one plan can write several files in one commit", async () => {
    const outcome = await land(() => ({
      kind: "write",
      files: [
        { file: NOTE, text: "one\nboth\n" },
        { file: "docs/specs/a/second.md", text: "second\n" },
      ],
      message: "both files",
      landed: "both",
    }));
    expect(outcome).toMatchObject({ kind: "landed", landed: "both" });
    expect(onOrigin()).toBe("one\nboth");
    expect(repo.git("--git-dir", repo.origin, "show", "main:docs/specs/a/second.md")).toBe("second");
    expect(repo.git("--git-dir", repo.origin, "log", "--format=%s", "-1", "main")).toBe("both files");
  });
});
