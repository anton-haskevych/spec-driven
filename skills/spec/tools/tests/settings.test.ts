import { afterEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { committedDocs } from "../core/spec-docs";
import { stubRunner } from "./stub-runner";
import { DEFAULT_SETTINGS, describeSettings, loadSettings, parseSettings, publishedSettings, SETTINGS_FILE } from "../playbook/settings";
import { settingsReport } from "../playbook/settings-report";
import { createTree, type Tree } from "./tree";

const CRM = `---
docs: main
pr:
  draft: false
  merge: squash
checks:
  external: ["Vercel*"]
  required: [Build, Type check]
  infra-signatures: ["Stripe sandbox unavailable:"]
gates:
  after-merge-main: merge-main
  bootstrap: bootstrap
  per-commit: quick
  ci-triage: ci-triage
---

Why: CRM drafts run no CI.
`;

describe("parseSettings", () => {
  test("reads every key", () => {
    expect(parseSettings(CRM)).toEqual({
      settings: {
        docs: "main",
        pr: { draft: false, merge: "squash" },
        checks: { external: ["Vercel*"], required: ["Build", "Type check"], infraSignatures: ["Stripe sandbox unavailable:"] },
        gates: { afterMergeMain: "merge-main", bootstrap: "bootstrap", perCommit: "quick", ciTriage: "ci-triage" },
        crew: DEFAULT_SETTINGS.crew,
        board: { record: false, people: [] },
      },
      problems: [],
    });
  });

  test("missing keys take the defaults", () => {
    expect(parseSettings("---\npr: {}\n---\n")).toEqual({ settings: DEFAULT_SETTINGS, problems: [] });
    expect(DEFAULT_SETTINGS).toEqual({ docs: "branch", pr: { draft: true }, checks: { external: [], required: [], infraSignatures: [] }, gates: {}, crew: { workers: 3, babysitters: 2, selfApprove: [] }, board: { record: false, people: [] } });
  });

  test("wrong types and unknown keys become problems and fall back to defaults", () => {
    const text = "---\ndocs: trunk\npr:\n  draft: no-thanks\n  merge: fast\n  label: x\nnudge-at: -5\ncolor: blue\ngates: merge-main\n---\n";
    const { settings, problems } = parseSettings(text);
    expect(settings).toEqual(DEFAULT_SETTINGS);
    expect(problems.toSorted()).toEqual([
      'docs must be main or branch, not "trunk"',
      "pr.draft must be true or false",
      'pr.merge must be squash, merge or rebase, not "fast"',
      "pr has an unknown key: label",
      "gates must be a map, e.g. gates: { after-merge-main: <value> }",
      "unknown key: nudge-at",
      "unknown key: color",
    ].toSorted());
  });

  test("a required check written without brackets still counts, and is reported", () => {
    const { settings, problems } = parseSettings("---\nchecks:\n  required: Detect Changes\n---\n");
    expect(settings.checks.required).toEqual(["Detect Changes"]);
    expect(problems).toEqual(['checks.required must be a list of strings, e.g. checks.required: ["Build"]']);
  });

  test("infra signatures drop blank and * entries, which would match every log or nothing", () => {
    const { settings, problems } = parseSettings('---\nchecks:\n  infra-signatures: ["Stripe sandbox unavailable:", " ", "Stripe*"]\n---\n');
    expect(settings.checks.infraSignatures).toEqual(["Stripe sandbox unavailable:"]);
    expect(problems).toEqual(['checks.infra-signatures takes plain text a log line contains, not blank or a * pattern: " ", "Stripe*"']);
  });

  test("a file without frontmatter is a problem, not a crash", () => {
    expect(parseSettings("just prose\n").problems).toEqual(["settings.md has no frontmatter; put the settings between --- lines"]);
    expect(parseSettings("---\n: [\n---\n").problems[0]).toStartWith("frontmatter is not valid YAML");
  });
});

describe("loadSettings", () => {
  let tree: Tree;
  afterEach(() => tree.cleanup());

  test("a nested project with PR settings and an existing file plan gets the board at origin", () => {
    tree = createTree();
    tree.write(".git/config", "");
    const files = new Map([
      ["app/" + SETTINGS_FILE, "---\npr: { draft: false }\n---\n"],
      ["app/docs/specs/old/CLAUDE.md", "# Old"],
      ["app/docs/specs/old/progress.md", "- [ ] Work"],
    ]);
    for (const [path, text] of files) tree.write(path, text);
    const git = stubRunner([[["git", "remote", "get-url", "origin"], { stdout: "/origin" }]]);
    const local = loadSettings(join(tree.root, "app"), {
      run: (argv, options) => options?.cwd === tree.root ? git.run(argv) : { code: 1, stdout: "", stderr: "outside root" },
    });
    const published = publishedSettings(committedDocs("main", files, "app/"));
    const expected = { docs: "main", pr: { draft: false }, board: { record: true } };
    expect([local, published.settings]).toMatchObject([expected, expected]);
    expect(published.problems).toEqual([]);
  });

  test.each([
    [undefined, true, "main", false],
    ["board: { people: [Pat] }", true, "main", false],
    ["board: { record: on }", true, "main", false],
    ["docs: main\nboard: { record: on }", true, "main", false],
    ["board: { record: off }", false, "branch", false],
    ["docs: main\nboard: { record: off }", false, "main", false],
    ["docs: branch", false, "branch", false],
    ["docs: branch\nboard: { record: on }", false, "branch", false],
    ["board: { record: maybe }", false, "branch", true],
    ["board: { recrod: off }", false, "branch", true],
    ["board: wrong", false, "branch", true],
    ["docs: trunk\nboard: { record: on }", false, "branch", true],
    ["board: [", false, "branch", true],
  ] as const)("linked checkout and published file plans agree for %s", (body, record, docs, invalid) => {
    tree = createTree();
    tree.write(".git", "gitdir: /common/worktrees/linked\n");
    const files = new Map([["docs/specs/old/CLAUDE.md", "# Old"], ["docs/specs/old/progress.md", "- [ ] Open"]]);
    if (body) files.set(SETTINGS_FILE, "---\n" + body + "\n---\n");
    for (const [path, text] of files) tree.write(path, text);
    const runner = stubRunner([[["git", "remote", "get-url", "origin"], { stdout: "/origin" }]]);
    const { file, ...local } = loadSettings(tree.root, runner);
    const published = publishedSettings(committedDocs("main", files));
    expect(file).toBe(body ? join(tree.root, SETTINGS_FILE) : undefined);
    expect(local).toMatchObject({ docs, board: { record } });
    expect(published.settings).toEqual(local);
    expect(published.problems.length > 0).toBe(invalid);
  });

  test("without origin even explicit on cannot select the board", () => {
    tree = createTree();
    tree.write(".git/config", "");
    const runner = stubRunner([]);
    expect(loadSettings(tree.root, runner)).toEqual(DEFAULT_SETTINGS);
    tree.write(SETTINGS_FILE, "---\nboard: { record: on }\n---\n");
    expect(loadSettings(tree.root, runner)).toMatchObject({ docs: "branch", board: { record: false } });
  });

  test("returns the defaults without a file and the file's values with one", () => {
    tree = createTree();
    expect(loadSettings(tree.root)).toEqual(DEFAULT_SETTINGS);
    const file = tree.write(SETTINGS_FILE, CRM);
    expect(loadSettings(tree.root)).toMatchObject({ file, docs: "main" });
    expect(file).toBe(join(tree.root, "docs/specs/_playbook/settings.md"));
  });
});

describe("describeSettings", () => {
  test("one line, unset parts left out", () => {
    expect(describeSettings(parseSettings(CRM).settings)).toBe(
      "docs on main · PRs ready · merge squash · external checks Vercel* · required checks Build, Type check · 1 infra signature · each commit: gate quick · after merging main: gate merge-main · fresh worktree: gate bootstrap · CI triage: gate ci-triage",
    );
    expect(describeSettings(DEFAULT_SETTINGS)).toBe("docs on branch · PRs draft · merge: ask the user");
  });
});

describe("settingsReport", () => {
  let tree: Tree;
  afterEach(() => tree.cleanup());

  test("names where the values come from", () => {
    tree = createTree();
    expect(settingsReport(tree.root)).toBe(
      "Settings: plugin defaults (no docs/specs/_playbook/settings.md): docs on branch · PRs draft · merge: ask the user",
    );
    tree.write(SETTINGS_FILE, "---\npr:\n  draft: false\n---\n");
    expect(settingsReport(tree.root)).toBe("Settings (docs/specs/_playbook/settings.md): docs on branch · PRs ready · merge: ask the user");
  });
});

describe("deploy setting", () => {
  const INFRA = "---\ndeploy:\n  paths: [\"infra/**\", \"cdk/**\"]\n  gate: crm-prod\n---\n";

  test("names the infra paths and the gate that proves a deploy", () => {
    expect(parseSettings(INFRA)).toEqual({ settings: { ...DEFAULT_SETTINGS, deploy: { paths: ["infra/**", "cdk/**"], gate: "crm-prod" } }, problems: [] });
    expect(describeSettings(parseSettings(INFRA).settings)).toBe("docs on branch · PRs draft · merge: ask the user · deploy: gate crm-prod for 2 paths");
  });

  test("paths alone require a manual release, while a gate still needs paths", () => {
    const manual = parseSettings("---\ndeploy:\n  paths: [\"infra/**\"]\n---\n");
    expect(manual).toEqual({ settings: { ...DEFAULT_SETTINGS, deploy: { paths: ["infra/**"] } }, problems: [] });
    expect(describeSettings(manual.settings)).toContain("deploy: manual for 1 path");
    expect(parseSettings("---\ndeploy:\n  gate: crm-prod\n  when: always\n---\n").problems).toEqual(["deploy has an unknown key: when", "deploy needs paths"]);
    expect(parseSettings("---\ndeploy:\n  paths: [' ']\n---\n").problems).not.toBeEmpty();
  });
});

describe("standing go: pr.ship and crew", () => {
  const STANDING = "---\npr:\n  ship: hold-for-review\ncrew:\n  workers: 4\n  babysitters: 1\n  self-approve: [design]\n---\n";

  test("a default ship mode and the crew's caps and self-approvable gate kinds", () => {
    expect(parseSettings(STANDING)).toEqual({
      settings: { ...DEFAULT_SETTINGS, pr: { draft: true, ship: "hold-for-review" }, crew: { workers: 4, babysitters: 1, selfApprove: ["design"] } },
      problems: [],
    });
    expect(describeSettings(parseSettings(STANDING).settings)).toBe(
      "docs on branch · PRs draft · merge: ask the user · ship hold-for-review · crew 4 workers, 1 babysitters · self-approve gates design",
    );
  });

  test("default caps stay off the line", () => {
    const text = "---\ncrew:\n  self-approve: [design, outward]\n---\n";
    expect(describeSettings(parseSettings(text).settings)).toBe("docs on branch · PRs draft · merge: ask the user · self-approve gates design, outward");
  });

  test("wrong values are problems and fall back to the defaults; an unknown gate kind is left to the doctor", () => {
    const text = "---\npr:\n  ship: later\ncrew:\n  workers: -1\n  babysitters: two\n  self-approve: [design, deploy]\n  approve-all: true\n---\n";
    const { settings, problems } = parseSettings(text);
    expect(settings).toEqual({ ...DEFAULT_SETTINGS, crew: { ...DEFAULT_SETTINGS.crew, selfApprove: ["design"] } });
    expect(problems.toSorted()).toEqual([
      'pr.ship must be auto or hold-for-review, not "later"',
      "crew.workers must be a whole number, 0 or more",
      "crew.babysitters must be a whole number, 0 or more",
      "crew has an unknown key: approve-all",
    ].toSorted());
    expect(parseSettings("---\ncrew:\n  self-approve: design\n---\n").problems).toEqual(['crew.self-approve must be a list of strings, e.g. crew.self-approve: ["Vercel*"]']);
  });
});

describe("board.record", () => {
  test("the settings line names an enabled board", () => {
    expect(DEFAULT_SETTINGS.board.record).toBe(false);
    const on = parseSettings("---\ndocs: main\nboard:\n  record: on\n---\n");
    expect(on).toEqual({ settings: { ...DEFAULT_SETTINGS, docs: "main", board: { record: true, people: [] } }, problems: [] });
    expect(describeSettings(on.settings)).toBe("docs on main · PRs draft · merge: ask the user · board record on");
    expect(parseSettings("---\nboard: { record: off }\n---\n").settings.board.record).toBe(false);
  });

  test("a wrong value or key is a problem and leaves the board off", () => {
    expect(parseSettings("---\nboard: { record: yes, owners: [Anton] }\n---\n")).toEqual({
      settings: DEFAULT_SETTINGS,
      problems: ["board has an unknown key: owners", 'board.record must be on or off, not "yes"'],
    });
  });

  test("board.people names who a card can be assigned to, and the line lists them", () => {
    const parsed = parseSettings("---\ndocs: main\nboard: { record: on, people: [Anton, Taras] }\n---\n");
    expect(parsed).toEqual({ settings: { ...DEFAULT_SETTINGS, docs: "main", board: { record: true, people: ["Anton", "Taras"] } }, problems: [] });
    expect(describeSettings(parsed.settings)).toBe("docs on main · PRs draft · merge: ask the user · board record on · people Anton, Taras");
    expect(parseSettings("---\nboard: { people: Anton }\n---\n").problems).toEqual(['board.people must be a list of strings, e.g. board.people: ["Vercel*"]']);
  });
});
