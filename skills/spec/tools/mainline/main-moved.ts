// Main as this computer last heard of it. Undefined: it never did.
export type HeardMain = () => string | undefined;

// For a write that read main from origin and may run again. Rounds tell the hub, so it is usually behind what was just read:
// what it had `before` is old news. Call this right before main is read.
export function watchMain(heard: HeardMain): (read: string) => boolean {
  const before = heard();
  return (read) => {
    const tip = heard();
    return tip !== undefined && tip !== before && tip !== read;
  };
}
