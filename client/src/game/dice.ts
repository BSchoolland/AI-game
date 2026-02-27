export interface Roll2d6Result {
  die1: number;
  die2: number;
  total: number;
}

/** Roll two six-sided dice. */
export function roll2d6(): Roll2d6Result {
  const die1 = Math.floor(Math.random() * 6) + 1;
  const die2 = Math.floor(Math.random() * 6) + 1;
  return { die1, die2, total: die1 + die2 };
}
