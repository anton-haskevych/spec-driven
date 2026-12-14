import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { cardCommand } from "../commands/card";
import { contextPack } from "../commands/context";
import { contextDeps } from "./context-fixture";
import { joinedRepo } from "./joined-repo";
import { INTENT_PLANNERS } from "../plan/intents";
import { isolatedRunner, repoWithOrigin, type TestRepo, type WorkingCopy } from "./git-repo";
import { viewOf } from "./fake-record";
import { cardDoc } from "./record-factories";
import { managedCardsRemote } from "./managed-cards-remote";
import { pairedCards } from "./paired-cards-remote";
import { installedCardSource } from "./installed-codex-card-cases";
import { installedClaudeCard } from "./installed-claude-card-cases";
import { withSettings } from "./tree";

const NOW = new Date("2026-11-13T10:00:00+00:00");
const REAL_GIT_MS = 60_000;
const QUOTE = ["--quote", "I like having the Upcoming Events, now it doesn't show", "--app", "imessage", "--person", "Chasity", "--at", "2026-11-11", "--ref", "msg 4821"];

describe("card add, source, update, list and check (real git)", () => {
  let repo: TestRepo;
  let a: WorkingCopy;
  let b: WorkingCopy;
  const deps = { runner: isolatedRunner, env: { CLAUDE_CODE_SESSION_ID: "s1" }, now: () => NOW };
  const card = (tree: WorkingCopy, ...args: string[]) => Promise.resolve(cardCommand(tree.dir, args, deps));

  beforeAll(() => {
    repo = repoWithOrigin("spec-card-");
    repo.write("docs/specs/_playbook/settings.md", "---\ndocs: main\nboard:\n  record: on\n  people: [Anton, Taras Korpach]\n---\n");
    repo.commitAll("settings");
    repo.git("push", "-q", "origin", "main");
    a = repo.clone("a");
    b = repo.clone("b");
  });
  afterAll(() => repo.cleanup());

  test("the first card starts the record, with its origin quote", async () => {
    expect(await card(a, "add", "Featured row keeps events visible", ...QUOTE, "--priority", "P1", "--tag", "Academy Ballroom", "--tag", "Schedule", "--assignee", "taras")).toBe(
      "card: c1 added (asked · p1 · tags: Academy Ballroom, Schedule)",
    );
    expect(await card(a, "list", "--tag", "schedule")).toBe(
      "c1 · p1 · asked · open — Featured row keeps events visible · Academy Ballroom, Schedule · Taras Korpach · nothing covers it\n" +
        "  “I like having the Upcoming Events, now it doesn't show” — Chasity, imessage, 2026-11-11\n" +
        "card: 1 open card",
    );
  }, REAL_GIT_MS);

  test("two clones adding at once get different numbers", async () => {
    const lines = await Promise.all([card(a, "add", "One", ...QUOTE), card(b, "add", "Two", ...QUOTE)]);
    expect(lines.map((line) => line.split(" ")[1]).toSorted()).toEqual(["c2", "c3"]);
  }, REAL_GIT_MS);

  test("a source is added under its card; a second origin is refused", async () => {
    expect(await card(b, "source", "c1", "--quote", "still missing", "--app", "gmail", "--at", "2026-11-12")).toBe("card: c1 · source b added (mention, gmail)");
    expect(await card(b, "source", "c1", "--role", "origin", "--quote", "again", "--app", "gmail")).toBe(
      "card source: refused, nothing written. c1 already has its origin (a); add this one as a mention",
    );
  }, REAL_GIT_MS);

  test("an update lands; one read at an older version is refused", async () => {
    expect(await card(b, "update", "c1", "--priority", "p0", "--due", "2026-11-20")).toBe("card: c1 updated (priority p0 · due 2026-11-20)");
    expect(await card(a, "update", "c1", "--note", "Spec soon", "--if-version", "0".repeat(40))).toStartWith("card update: refused, nothing written. cards/0/c1.json changed");
  }, REAL_GIT_MS);

  test("the rules are checked before anything is written", async () => {
    expect(await card(a, "add", "Call Anna", ...QUOTE, "--note", "anna@example.com")).toBe(
      "card add: refused, nothing written. cards/0/c4.json: note holds an email; never put contact details on the board",
    );
    expect(await card(a, "add", "Who", ...QUOTE, "--assignee", "Bob")).toBe("card add: refused, nothing written. Bob is not in board.people (Anton, Taras Korpach)");
    expect(await card(a, "add", "No words", "--app", "imessage")).toStartWith("card add: refused, nothing written. A card's words come with it");
    expect(await card(a, "update", "c1", "--status", "done")).toStartWith('card update: refused, nothing written. --status (close and drop end a card) must be open or doing, not "done"');
    expect(await card(a, "check")).toBe("card check: clean");
  }, REAL_GIT_MS);

  test("tags keep the board's spelling, carry details, and group the list", async () => {
    expect(await card(b, "tag", "c3", "academy ballroom")).toBe("card: c3 tags Academy Ballroom");
    expect(await card(b, "tag", "Academy Ballroom", "--kind", "customer", "--priority", "p0")).toBe("tag: Academy Ballroom · customer · p0");
    expect(await card(b, "tag", "Academy Ballroom", "--kind", "studio")).toBe('card tag: refused, nothing written. --kind must be customer, area or other, not "studio"');
    const heads = (await card(a, "list")).split("\n").filter((line) => !line.startsWith(" "));
    expect(heads).toEqual(["Academy Ballroom · customer · p0", "Schedule", "No tag", "card: 3 open cards"]);
  }, REAL_GIT_MS);

  test("a card ends with why: closed with evidence or dropped with a reason, and leaves the open list", async () => {
    expect(await card(a, "close", "c1", "merged #12; Chasity told on Nov 13")).toBe('card: c1 done — "merged #12; Chasity told on Nov 13"');
    expect(await card(b, "drop", "c2", "same ask as c1")).toBe('card: c2 dropped — "same ask as c1"');
    expect(await card(a, "close", "c2", "shipped")).toMatch(/^card close: refused, nothing written\. c2 was dropped .+: "same ask as c1"$/);
    expect(await card(a, "close", "c3")).toStartWith("usage: card add");
    expect((await card(a, "list")).split("\n").at(-1)).toBe("card: 1 open card");
  }, REAL_GIT_MS);

  test("a backlog file becomes an idea card once; prep's card covers the spec it starts", async () => {
    a.write("docs/specs/_backlog/organizer-accounts.md", "---\ntitle: Organizer accounts\ntags: [directory]\npriority: p2\ncreated: 2026-09-23T19:00:00-07:00\n---\nOrganizers manage their own listing.\n");
    a.write("docs/specs/directory/CLAUDE.md", "---\nstatus: prep\n---\n# Directory\n");
    expect(await card(a, "import", "organizer-accounts", "--cover", "directory")).toBe("card: c4 added (idea · p2 · tags: directory)");
    expect(await card(a, "import", "organizer-accounts.md")).toBe("card import: refused, nothing written. docs/specs/_backlog/organizer-accounts.md is already card c4");
    expect(await card(a, "import", "missing")).toBe("card import: refused, nothing written. No backlog file docs/specs/_backlog/missing.md in this checkout.");
    expect(await card(a, "add", "Lost", ...QUOTE, "--cover", "nowhere")).toBe("card add: refused, nothing written. no spec named nowhere");
    expect(await card(a, "list", "--tag", "directory")).toBe(
      "c4 · p2 · idea · open — Organizer accounts · directory · covered by directory\n  “Organizers manage their own listing.” — backlog, 2026-09-23\ncard: 1 open card",
    );
  }, REAL_GIT_MS);
});

describe.each(["prep", "create"] as const)("installed Claude planning card source in %s (real git)", mode => {
  let repo: TestRepo;
  beforeAll(() => {
    repo = repoWithOrigin("installed-claude-source-");
    withSettings(repo, { people: ["spec-tests"] });
    repo.write("docs/specs/alpha/seed.md", "Keep both events.\n");
    repo.commitAll("planning seed");
    repo.git("push", "-q", "origin", "main");
  });
  afterAll(() => repo?.cleanup());
  test("preserves the registered planning actor and Codex sees the verbatim source",
    () => installedClaudeCard(repo, isolatedRunner, mode), 240_000);
});

describe("installed Codex card source (real git)", () => {
  let repo: TestRepo;
  beforeAll(() => { repo = joinedRepo("installed-source-"); });
  afterAll(() => repo?.cleanup());
  test("adds exactly one user-supplied quote and retains an offline source for its original editor",
    () => installedCardSource(repo, isolatedRunner), 240_000);
});

describe("private paired card edits (real git)", () => {
  let repo: TestRepo;
  beforeAll(() => {
    repo = repoWithOrigin("spec-paired-card-");
    withSettings(repo, { people: ["Alex Lane"] });
    repo.commitAll("board settings");
    repo.git("push", "-q", "origin", "main");
  });
  afterAll(() => repo.cleanup());
  test("paired edits and immutable sources retain original approval and attribution across replay",
    () => pairedCards(repo, isolatedRunner), 150_000);
});

describe("private card import and source replay (real git)", () => {
  let repo: TestRepo;
  beforeAll(() => {
    repo = repoWithOrigin("spec-managed-card-");
    withSettings(repo);
    repo.commitAll("board settings");
    repo.git("push", "-q", "origin", "main");
  });
  afterAll(() => repo.cleanup());
  test("same native IDs keep their own quotes across replay and lost responses", () => managedCardsRemote(repo, isolatedRunner), REAL_GIT_MS);
});

describe("the card intent", () => {
  test("a queued card edit is laid over the record and replayed by the same plan", () => {
    const plan = INTENT_PLANNERS.card?.({ action: "update", id: "c9", fields: { priority: "p0" } });
    const view = viewOf({ "cards/0/c9.json": cardDoc({ id: "c9" }) });
    expect(typeof plan === "function" ? plan(view) : plan).toMatchObject({ ops: [{ op: "update", path: "cards/0/c9.json", patch: { priority: "p0" } }] });
    const unreadable = INTENT_PLANNERS.card?.({ action: "burn" });
    expect(typeof unreadable === "function" ? unreadable(view) : unreadable).toEqual({ refused: "this queued change can't be read; drop it" });
  });
});

describe("card cover on a joined spec, and the pack that shows it (real git)", () => {
  let repo: TestRepo;
  let tree: WorkingCopy;
  const deps = { runner: isolatedRunner, env: { CLAUDE_CODE_SESSION_ID: "s1" }, now: () => NOW };
  const card = (...args: string[]) => Promise.resolve(cardCommand(tree.dir, args, deps));

  beforeAll(() => {
    repo = joinedRepo("spec-card-cover-");
    tree = repo.clone("pr-a");
  });
  afterAll(() => repo.cleanup());

  test("a cover names phases the spec has; the spec's pack lists the card with its origin quote", async () => {
    expect(await card("add", "Featured row keeps events visible", ...QUOTE, "--priority", "p0")).toBe("card: c1 added (asked · p0)");
    expect(await card("cover", "c1", "alpha#9")).toBe("card cover: refused, nothing written. alpha has no phase 9 (phases: 2, 3)");
    expect(await card("cover", "c1", "nope")).toBe("card cover: refused, nothing written. no spec named nope");
    expect(await card("cover", "c1", "alpha#2")).toBe("card: c1 covered by alpha#2");
    const pack = await contextPack(tree.dir, { mode: "execute", name: "alpha" }, contextDeps({ runner: isolatedRunner, now: () => NOW }));
    expect(pack).toContain("Card c1 (p0 · asked) covers phase 2: Featured row keeps events visible\n  “I like having the Upcoming Events, now it doesn't show” — Chasity, imessage, 2026-11-11");
  }, REAL_GIT_MS);
});
