import type { Item } from "../Inventory.js";
import { itemId } from "../Inventory.js";

export function createHealthPotion(): Item {
  return { id: itemId(), name: "Health Potion", type: "consumable", stats: {}, healAmount: 5, quickUse: true };
}
