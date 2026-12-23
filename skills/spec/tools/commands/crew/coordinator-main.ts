import { runCoordinator, tickOnce } from "./background-ticks";

// The coordinator's process, and one tick of a crew in a process of its own.
const [, , mode, ...given] = Bun.argv;
if (mode === "--coordinate" && given[0]) {
  await runCoordinator(JSON.parse(given[0]));
  // A crew it still watched has nobody to report to.
  process.exit();
} else if (mode === "--tick" && given[0] && given[1]) {
  console.log(await tickOnce(given[0], given[1]));
}
