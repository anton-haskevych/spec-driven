export const MACHINE_WORKERS = 6;

export function machineFree(busy: number): number {
  return Math.max(0, MACHINE_WORKERS - busy);
}
