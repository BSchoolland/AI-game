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
      { stat: "blockAccuracy", phase: "flat", value: 8, source: "Shield" },
      { stat: "blockStrength", phase: "flat", value: 3, source: "Shield" },
    ],
  };
}
