import type { Item } from "../Inventory.js";
import { itemId } from "../Inventory.js";

export function createSword(): Item {
  return {
    id: itemId(),
    name: "Sword",
    type: "weapon",
    slot: "weapon",
    hands: 1,
    modifiers: [
      { stat: "accuracy", phase: "flat", value: 9, source: "Sword" },
      { stat: "damage", phase: "flat", value: 4, source: "Sword" },
    ],
  };
}
