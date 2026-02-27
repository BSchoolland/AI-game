/**
 * Pick a random element from the provided items.
 */
export function pickRandom<T>(...items: T[]): T {
  return items[Math.floor(Math.random() * items.length)];
}
