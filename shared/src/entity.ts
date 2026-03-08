export type EntityId = string;

export type EntityType = "player" | "enemy";

export interface EntityStats {
  hp: number;
  maxHp: number;
  name: string;
  damage: number;            // flat
  damageReduction?: number;  // flat damage negated, optional
}
