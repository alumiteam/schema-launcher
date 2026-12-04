export function randomMinecraftSeed(): string {
  const words = crypto.getRandomValues(new Uint32Array(2));
  return BigInt.asIntN(
    64,
    (BigInt(words[0]) << 32n) | BigInt(words[1])
  ).toString();
}
