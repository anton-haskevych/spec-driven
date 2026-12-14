import { expect, test } from "bun:test";
import { pickupOffer } from "../runtime/pickup-offer";
import { own } from "./installed-writer-fixture";
import { createTree } from "./tree";

test("an identical-looking offer cannot change plans or choose twice across an interruption", () => {
  const tree = createTree("pickup-");
  try {
    const offer = (plan: string) => pickupOffer(tree.root, own.codex, "original", [plan, "same question"]);
    expect(offer("a").current()).toBeFalse();
    expect(offer("a").show()).toBeTrue();
    expect(offer("b").current()).toBeFalse();
    expect(offer("b").select("4")).toBeUndefined();
    expect(offer("a").select("3")?.()).toBeTrue();
    expect(offer("a").select("4")).toBeUndefined();
    expect(offer("a").show()).toBeFalse();
    expect(offer("a").select("3")?.()).toBeTrue();
  } finally { tree.cleanup(); }
});
