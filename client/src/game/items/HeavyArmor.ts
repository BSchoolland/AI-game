import type { Item } from "../Inventory.js";
import { itemId } from "../Inventory.js";

export function createHeavyArmor(): Item {
  return { id: itemId(), name: "Heavy Armor", type: "armor", slot: "armor", stats: { maxHp: 5 }, movePenalty: 1 };
}
