import { AsyncLocalStorage } from "node:async_hooks";

const controller = new AsyncLocalStorage<string>();

export function withControllerWrite<T>(token: string, write: () => Promise<T>) {
  return controller.run(token, write);
}

export function controllerHold() {
  const owner = controller.getStore();
  return owner && "Unconfirmed crew decision from " + owner + ". Reconcile published work before applying it.";
}
