import { runInteractiveController } from "./interactive-controller-run";

export { runInteractiveController };

if (import.meta.main) {
  const result = await runInteractiveController(process.argv.slice(2));
  console.log(JSON.stringify(result));
  if (!result.ok) process.exitCode = 1;
}
