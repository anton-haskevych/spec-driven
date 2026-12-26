import { expect, test } from "bun:test";
import { gitAt } from "../core/git";
import { coverageDelivery } from "../cards/delivery";
import { publishedSpecs, recheckPublished } from "../sync/published-specs";
import { close, computer } from "./coverage-computer";
import { withCommits } from "./committed-tree";
import { docOf } from "./fake-record";
import { publishedBranch, stubRunner } from "./stub-runner";
import { withSettings } from "./tree";

const old = "a".repeat(40), latest = "b".repeat(40);
function main(mac: ReturnType<typeof computer>, initial?: string) {
  const { runner, write } = withCommits(stubRunner([
    ...publishedBranch("main", latest),
    [["git", "rev-parse", "--show-prefix"], {}],
    [["git", "cat-file", "-e"], {}],
    [["git", "log"], {}],
  ]));
  for (const tip of [old, latest]) withSettings({ write: (path, text) => write(tip, path, text) });
  const path = "app/docs/specs/prep/CLAUDE.md";
  if (initial) write(old, path, `---\nstatus: ${initial}\n---`);
  write(latest, path, "---\nstatus: active\n---\n# Started");
  const publish = (tip: string) => mac.home.raw(db => db.run("UPDATE synced SET main_name = 'main', main_tip = ?", [tip]));
  publish(old);
  const git = gitAt(mac.tree.root, runner);
  mac.ports.complete = coverageDelivery(publishedSpecs(git, mac.ports));
  mac.ports.recheck = recheckPublished(git, mac.ports, mac.record, Date.now);
  return () => publish(latest);
}

test("main alone wakes a queued close after publication in a nested project", async () => {
  using mac = computer(["prep"]);
  const publish = main(mac);
  mac.save(close);
  expect((await mac.send()).kind).toBe("blocked");
  const before = mac.record.tip;
  publish();
  expect((await mac.send()).kind).toBe("sent");
  expect(mac.record.commits.get(mac.record.tip!)?.parent).toBe(before);
  expect(docOf(mac.record, "cards/0/c2.json")).toMatchObject({ title: "Started" });
});

test("a file reopen between the terminal check and the close push cannot miss both repairs", async () => {
  using mac = computer(["prep"]);
  const publish = main(mac, "done");
  mac.save(close);
  mac.record.racerBeforeNextPush = publish;
  await mac.send();
  expect(docOf(mac.record, "cards/0/c1.json")).toMatchObject({ status: "done" });
  expect(docOf(mac.record, "cards/0/c2.json")).toMatchObject({ coveredBy: ["prep"] });
});
