export function inCheckout<T extends { command: string }>(projectDir: string, launch: T): T & { projectDir: string; shellLine: string } {
  return { ...launch, projectDir, shellLine: `cd ${shellQuote(projectDir)} && ${launch.command}` };
}

export function shellQuote(text: string): string {
  return `'${text.replaceAll("'", `'\\''`)}'`;
}
