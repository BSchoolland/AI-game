/** Roll a single d20. */
export function rollD20(): number {
  return Math.floor(Math.random() * 20) + 1;
}

export interface ParsedDice {
  count: number;
  sides: number;
  modifier: number;
}

/** Parse dice notation like "2d6+3" or "1d8" or "1d4-1". */
export function parseDice(notation: string): ParsedDice {
  const match = notation.match(/^(\d+)d(\d+)([+-]\d+)?$/);
  if (!match) return { count: 1, sides: 4, modifier: 0 };
  return {
    count: parseInt(match[1]),
    sides: parseInt(match[2]),
    modifier: match[3] ? parseInt(match[3]) : 0,
  };
}

export interface DiceResult {
  total: number;
  rolls: number[];
  modifier: number;
}

/** Roll dice from notation and return detailed result. */
export function rollDice(notation: string): DiceResult {
  const parsed = parseDice(notation);
  const rolls: number[] = [];
  for (let i = 0; i < parsed.count; i++) {
    rolls.push(Math.floor(Math.random() * parsed.sides) + 1);
  }
  const total = Math.max(0, rolls.reduce((a, b) => a + b, 0) + parsed.modifier);
  return { total, rolls, modifier: parsed.modifier };
}
