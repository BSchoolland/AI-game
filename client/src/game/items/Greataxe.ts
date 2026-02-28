import type { Item } from "../Inventory.js";
import { itemId } from "../Inventory.js";

export function createGreataxe(): Item {
  return { id: itemId(), name: "Greataxe", type: "weapon", slot: "weapon", hands: 2, stats: { accuracy: 7, damage: 7 } };
}
