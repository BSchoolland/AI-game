import type { EntityStats } from "shared";
import { createSword, createDagger, createGreataxe, createShield, createLightArmor, createHeavyArmor, createHealthPotion } from "./items/index.js";

export type GearSlot = "weapon" | "shield" | "armor";

export interface Item {
  id: string;
  name: string;
  type: "weapon" | "shield" | "armor" | "consumable";
  slot?: GearSlot;
  hands?: 1 | 2;
  stats: Partial<EntityStats>;
  movePenalty?: number;
  /** For consumables: how much HP to restore. */
  healAmount?: number;
  /** If true, using this item is a free action (doesn't consume a turn). */
  quickUse?: boolean;
}

let nextItemId = 0;
export function itemId(): string {
  return `item_${nextItemId++}`;
}

// === Base player stats (without gear) ===

const BASE_PLAYER_STATS: EntityStats = {
  hp: 10,
  maxHp: 10,
  name: "Player",
  accuracy: 0,
  damage: 0,
};

const BASE_MOVE_STEPS = 3;
const DEFAULT_DODGE_RATING = 5;

export class Inventory {
  equipped: { weapon: Item | null; shield: Item | null; armor: Item | null } = {
    weapon: null,
    shield: null,
    armor: null,
  };
  backpack: Item[] = [];

  /** Equip an item from the backpack into its slot. Auto-unequips current; 2H weapons remove shield. */
  equip(item: Item): void {
    const slot = item.slot;
    if (!slot) return;

    // Remove from backpack
    const idx = this.backpack.indexOf(item);
    if (idx >= 0) this.backpack.splice(idx, 1);

    // Unequip current item in that slot
    const current = this.equipped[slot];
    if (current) {
      this.backpack.push(current);
    }

    this.equipped[slot] = item;

    // 2H weapon → auto-unequip shield
    if (slot === "weapon" && item.hands === 2 && this.equipped.shield) {
      this.backpack.push(this.equipped.shield);
      this.equipped.shield = null;
    }

    // Equipping a shield with a 2H weapon → unequip weapon
    if (slot === "shield" && this.equipped.weapon?.hands === 2) {
      this.backpack.push(this.equipped.weapon);
      this.equipped.weapon = null;
    }
  }

  /** Unequip a slot, moving the item to backpack. */
  unequip(slot: GearSlot): void {
    const item = this.equipped[slot];
    if (!item) return;
    this.equipped[slot] = null;
    this.backpack.push(item);
  }

  /** Use a consumable item. Returns true if used. Caller must apply effects (e.g. heal). */
  useConsumable(item: Item): boolean {
    if (item.type !== "consumable") return false;
    const idx = this.backpack.indexOf(item);
    if (idx < 0) return false;
    this.backpack.splice(idx, 1);
    return true;
  }

  /** Compute final EntityStats from base + all equipped gear. */
  getComputedStats(): EntityStats {
    const stats: EntityStats = { ...BASE_PLAYER_STATS };

    // Sum stats from all equipped gear
    for (const slot of ["weapon", "shield", "armor"] as GearSlot[]) {
      const item = this.equipped[slot];
      if (!item) continue;
      for (const [key, value] of Object.entries(item.stats)) {
        if (key === "name" || key === "hp") continue;
        if (key === "maxHp") {
          stats.maxHp += value as number;
        } else {
          (stats as any)[key] = ((stats as any)[key] ?? 0) + (value as number);
        }
      }
    }

    // No shield → dodge with default rating
    if (!this.equipped.shield) {
      stats.dodgeRating = DEFAULT_DODGE_RATING;
      stats.blockAccuracy = undefined;
      stats.blockStrength = undefined;
    }

    return stats;
  }

  /** Max move steps (base 3, minus armor penalty). */
  getMaxMoveSteps(): number {
    const armor = this.equipped.armor;
    return BASE_MOVE_STEPS - (armor?.movePenalty ?? 0);
  }
}

/** Create the starting inventory with default gear equipped. */
export function createStartingInventory(): Inventory {
  const inv = new Inventory();

  // Equip starting gear directly
  inv.equipped.weapon = createSword();
  inv.equipped.shield = createShield();
  inv.equipped.armor = createLightArmor();

  // Backpack items
  inv.backpack.push(createDagger());
  inv.backpack.push(createGreataxe());
  inv.backpack.push(createHeavyArmor());
  inv.backpack.push(createHealthPotion());
  inv.backpack.push(createHealthPotion());

  return inv;
}
