import { witnessClaudeDelivery } from "./interactive-witness";

const deadline = setTimeout(() => process.exit(1), 15_000);
const result = await witnessClaudeDelivery(await Bun.stdin.text());
clearTimeout(deadline);
await Bun.write(Bun.stdout, JSON.stringify(result) + "\n");
process.exit(result.ok ? 0 : 1);
