import type { Item } from "../Inventory.js";
import { itemId } from "../Inventory.js";

export function createHeavyArmor(): Item {
  return {
    id: itemId(),
    name: "Heavy Armor",
    type: "armor",
    slot: "armor",
    modifiers: [
      { stat: "maxHp", phase: "flat", value: 5, source: "Heavy Armor" },
    ],
    movePenalty: 1,
  };
}
