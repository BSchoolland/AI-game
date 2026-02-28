import type { Item } from "../Inventory.js";
import { itemId } from "../Inventory.js";

export function createLightArmor(): Item {
  return { id: itemId(), name: "Light Armor", type: "armor", slot: "armor", stats: { maxHp: 2 } };
}
