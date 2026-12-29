export function preferredGroups(value: unknown, phases: readonly string[], problems: string[]): string[][] | undefined {
  if (value === undefined) return;
  if (!Array.isArray(value) || !value.every(group => Array.isArray(group) && group.length && group.every(id => phases.includes(id)))) {
    problems.push("Expected preferredOrder groups with known phase ids");
    return;
  }
  const ids = value.flat();
  if (new Set(ids).size !== ids.length) problems.push("Duplicate preferred phase");
  return value;
}
