
export function publicationToken(owner: string, publish: string, evidence: string) {
  const digest = Bun.CryptoHasher.hash("sha256", JSON.stringify([owner, publish, evidence]), "hex");
  return [owner, publish, digest].join(":");
}

