import { expect, test } from "bun:test";
import { isInsideDesktop, openInDesktop } from "../runtime/codex/desktop";

const DESKTOP = "56008 com.openai.codex", ITERM = "74914 com.googlecode.iterm2";

function mac({ fronts = [] as string[], ps = "", code = 0 }) {
  const ran: string[][] = [];
  return { ran, runner: { async run(argv: readonly string[]) {
    ran.push([...argv]);
    const stdout = argv[0] === "ps" ? ps : argv[0] === "osascript" ? argv.length > 5 ? "true" : fronts.shift() ?? "" : "";
    return { code: argv[0] === "open" ? code : 0, stdout, stderr: "" };
  } } };
}

test("a command belongs to Desktop when one of its parents ships in the app", async () => {
  const chain = (server: string) => `  1     0 /sbin/launchd\n  500   1 ${server}\n  510 500 /bin/zsh\n 520 510 bun\n 600 1 /Applications/ChatGPT.app/Contents/MacOS/ChatGPT\n`;
  expect(await isInsideDesktop(mac({ ps: chain("/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex") }).runner, 520)).toBeTrue();
  expect(await isInsideDesktop(mac({ ps: chain("/Users/a/.codex/packages/current/bin/codex") }).runner, 520)).toBeFalse();
  // A sandbox forbids to list them.
  expect(await isInsideDesktop(mac({}).runner, 520)).toBeFalse();
});

test.each([
  ["Desktop took it", [ITERM, DESKTOP], ["74914"]],
  ["the person went on somewhere else meanwhile", [ITERM, "9 com.apple.finder"], []],
  ["Desktop was in front already", [DESKTOP, DESKTOP], []],
  ["nobody can tell who was in front", ["", DESKTOP], []],
])("the focus goes back only when we took it: %s", async (_, fronts, expected) => {
  const { ran, runner } = mac({ fronts: [...fronts] });
  const opened = await openInDesktop(runner, "codex://threads/t1");
  expect(opened.ok).toBeTrue();
  await opened.giveBack();
  expect(ran.filter((argv) => argv[0] === "osascript").flatMap((argv) => argv.slice(5))).toEqual(expected);
});

test("a link that can't be opened says so", async () => {
  expect((await openInDesktop(mac({ code: 1 }).runner, "codex://threads/t1")).ok).toBeFalse();
});
