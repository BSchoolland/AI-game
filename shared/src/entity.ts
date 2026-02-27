export type EntityId = string;

export type EntityType = "player" | "enemy";

export interface EntityStats {
  hp: number;
  maxHp: number;
  name: string;
  accuracy: number;          // out of 12
  damage: number;            // flat
  dodgeRating?: number;      // out of 12, optional
  blockAccuracy?: number;    // out of 12, optional
  blockStrength?: number;    // flat damage negated, optional
}
