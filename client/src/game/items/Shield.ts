import type { Item } from "../Inventory.js";
import { itemId } from "../Inventory.js";

export function createShield(): Item {
  return { id: itemId(), name: "Shield", type: "shield", slot: "shield", hands: 1, stats: { blockAccuracy: 8, blockStrength: 3 } };
}
