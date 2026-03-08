import type { Item } from "../Inventory.js";
import { itemId } from "../Inventory.js";

export function createShield(): Item {
  return {
    id: itemId(),
    name: "Shield",
    type: "shield",
    slot: "shield",
    hands: 1,
    modifiers: [
      { stat: "damageReduction", phase: "flat", value: 1, source: "Shield" },
    ],
  };
}
