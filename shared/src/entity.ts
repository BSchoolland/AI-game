export type EntityId = string;

export type EntityType = "player" | "enemy";

export interface EntityStats {
  hp: number;
  maxHp: number;
  name: string;
  ac: number;
  attackBonus: number;
  damageDice: string;
}
