import { claudeHeldStatus } from "./held-status";

const deadline = setTimeout(() => process.exit(1), 35_000);
const result = await claudeHeldStatus(await Bun.stdin.text());
clearTimeout(deadline);
await Bun.write(Bun.stdout, JSON.stringify(result) + "\n");
process.exit(result.ok ? 0 : 1);
