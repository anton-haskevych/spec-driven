import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Loaded before every test file: no test may open the hub in the home folder of whoever runs it.
const home = mkdtempSync(join(tmpdir(), "spec-hub-home-"));
process.env.SPEC_HUB = home;
process.on("exit", () => rmSync(home, { recursive: true, force: true }));
