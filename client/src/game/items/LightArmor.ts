import type { Item } from "../Inventory.js";
import { itemId } from "../Inventory.js";

export function createLightArmor(): Item {
  return {
    id: itemId(),
    name: "Light Armor",
    type: "armor",
    slot: "armor",
    modifiers: [
      { stat: "maxHp", phase: "flat", value: 2, source: "Light Armor" },
    ],
  };
}
