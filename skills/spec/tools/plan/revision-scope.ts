import { SPEC_NAME } from "../launch/title";

export function revisionOptions(extra: readonly string[]) {
  const apply = extra.at(-1) === "--apply";
  const args = apply ? extra.slice(0, -1) : extra;
  const valid = args.length % 2 === 0 && args.every((word, i) => i % 2 ? SPEC_NAME.test(word) : word === "--also");
  return { apply, also: valid ? args.filter((_, i) => i % 2) : undefined };
}
