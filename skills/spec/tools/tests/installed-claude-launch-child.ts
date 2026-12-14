import { withClaudeLaunch, type DisposableAdapter } from "./installed-claude-launch";

const invitations: Parameters<DisposableAdapter>[0][] = [];
const args = process.argv.slice(2);
const result = await withClaudeLaunch(args.slice(0, 5), args.slice(5), process.env.NO_DISPOSABLE_ADAPTER ? {
  sha256: "a".repeat(64),
  send() { throw Error("Unexpected placement"); },
} : request => {
  invitations.push(request);
  return "unknown";
});
console.log(JSON.stringify({ result, invitations }));
