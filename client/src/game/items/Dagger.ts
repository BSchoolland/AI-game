import type { Item } from "../Inventory.js";
import { itemId } from "../Inventory.js";

export function createDagger(): Item {
  return { id: itemId(), name: "Dagger", type: "weapon", slot: "weapon", hands: 1, stats: { accuracy: 10, damage: 2 } };
}
