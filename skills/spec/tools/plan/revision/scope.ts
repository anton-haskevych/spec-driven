import { SPEC_NAME } from "../../launch/title";

export function extraSpecs(args: readonly string[]) {
  if (args.length % 2 || args.some((word, i) => i % 2 ? !SPEC_NAME.test(word) : word !== "--also")) return;
  return args.filter((_, i) => i % 2);
}

export function revisionScope(mode: string, words: readonly string[], args: readonly string[]) {
  const [command, action, spec, flag, file] = args;
  if (command !== "plan" || spec !== words[0] || !["update", "review"].includes(mode)) return false;
  const extra = extraSpecs(words.slice(1));
  if (!extra || (extra.length && mode !== "update")) return false;
  if (action === "show") return true;
  if (action !== "revise" || flag !== "--file" || !file) return false;
  const supplied = extraSpecs(args.slice(5, args.at(-1) === "--apply" ? -1 : undefined));
  return supplied?.length === extra.length && supplied.every((name, i) => name === extra[i]);
}
