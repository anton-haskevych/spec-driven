import { hubFolder } from "./hub-fixture";

// Once started, a newer plugin has been used on this computer, and the version under test may only read.
export function newerPlugin() {
  const before = process.env.SPEC_HUB;
  const home = hubFolder();
  return {
    root: home.root,
    start() {
      home.open();
      home.raw((db) => db.run("UPDATE meta SET value = '99' WHERE key = 'min_writer'"));
      process.env.SPEC_HUB = home.root;
    },
    [Symbol.dispose]() {
      if (before === undefined) delete process.env.SPEC_HUB;
      else process.env.SPEC_HUB = before;
      home[Symbol.dispose]();
    },
  };
}
