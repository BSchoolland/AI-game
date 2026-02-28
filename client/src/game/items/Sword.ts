import type { Item } from "../Inventory.js";
import { itemId } from "../Inventory.js";

export function createSword(): Item {
  return { id: itemId(), name: "Sword", type: "weapon", slot: "weapon", hands: 1, stats: { accuracy: 9, damage: 4 } };
}
