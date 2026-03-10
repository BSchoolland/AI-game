import type { EntityStats } from "shared";
import type { StatModifier, ItemHooks } from "./Modifiers.js";
import { createSword, createDagger, createShield, createLightArmor, createHeavyArmor } from "./items/index.js";

export type GearSlot = "weapon" | "shield" | "armor";

export interface Item {
  id: string;
  name: string;
  type: "weapon" | "shield" | "armor" | "consumable";
  slot?: GearSlot;
  hands?: 1 | 2;
  modifiers: StatModifier[];
  movePenalty?: number;
  /** If true, using this item is a free action (doesn't consume a turn). */
  quickUse?: boolean;
  hooks?: Partial<ItemHooks>;
}

let nextItemId = 0;
export function itemId(): string {
  return `item_${nextItemId++}`;
}

// === Base player stats (without gear) ===

export const BASE_PLAYER_STATS: EntityStats = {
  hp: 10,
  maxHp: 10,
  name: "Player",
  damage: 0,
};

const BASE_MOVE_STEPS = 3;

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

  /** Get base player stats (before modifiers). Used by Player constructor. */
  getBaseStats(): EntityStats {
    return { ...BASE_PLAYER_STATS };
  }

  /** Max move steps (base 3, minus armor penalty). */
  getMaxMoveSteps(): number {
    const armor = this.equipped.armor;
    return BASE_MOVE_STEPS - (armor?.movePenalty ?? 0);
  }
}

/** Fighter preset: Sword + Shield + Heavy Armor (tanky, 2 move steps due to armor penalty). */
export function createFighterInventory(): Inventory {
  const inv = new Inventory();
  inv.equipped.weapon = createSword();
  inv.equipped.shield = createShield();
  inv.equipped.armor = createHeavyArmor();
  return inv;
}

/** Rogue preset: Dagger + Light Armor, no shield (fragile, fast, 3 move steps). */
export function createRogueInventory(): Inventory {
  const inv = new Inventory();
  inv.equipped.weapon = createDagger();
  inv.equipped.armor = createLightArmor();
  return inv;
}

/** Sentinel preset: Sword + Shield + Light Armor (balanced, 3 move steps). */
export function createSentinelInventory(): Inventory {
  const inv = new Inventory();
  inv.equipped.weapon = createSword();
  inv.equipped.shield = createShield();
  inv.equipped.armor = createLightArmor();
  return inv;
}
