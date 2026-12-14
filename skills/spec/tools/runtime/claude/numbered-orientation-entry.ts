export {};

const deadline = setTimeout(() => process.exit(1), 30_000);
const result = await import("./numbered-orientation").then(async ({ numberedOrientation }) =>
  numberedOrientation(await Bun.stdin.text())).catch(() => ({
    ok: false, status: "pending", reason: "Stage A unavailable. Stop and verify the installed package. Do not relaunch or claim.",
  }));
clearTimeout(deadline);
await Bun.write(Bun.stdout, JSON.stringify(result) + "\n");
process.exit(result.ok ? 0 : 1);
