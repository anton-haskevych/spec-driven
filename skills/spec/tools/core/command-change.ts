import { AsyncLocalStorage } from "node:async_hooks";

// Nested commands share the outer dispatch. Concurrent commands cannot claim one another's writes.
const command = new AsyncLocalStorage<{ changed: boolean }>();

export function projectChanged() {
  const current = command.getStore();
  if (current) current.changed = true;
}

export async function afterChange<T>(act: () => Promise<T>, start: () => void): Promise<T> {
  if (command.getStore()) return act();
  const current = { changed: false };
  const result = await command.run(current, act);
  if (current.changed) start();
  return result;
}
