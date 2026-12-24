// What a hook adds to the session's context, the same on both hosts. Nothing to say prints nothing.
export function contextOutput(event: string, parts: readonly (string | undefined)[]): string | undefined {
  const said = parts.filter((part) => part !== undefined);
  return said.length ? JSON.stringify({ hookSpecificOutput: { hookEventName: event, additionalContext: said.join("\n\n") } }) : undefined;
}
