import type { Item } from "../Inventory.js";
import { itemId } from "../Inventory.js";

export function createDagger(): Item {
  return {
    id: itemId(),
    name: "Dagger",
    type: "weapon",
    slot: "weapon",
    hands: 1,
    modifiers: [
      { stat: "damage", phase: "flat", value: 2, source: "Dagger" },
    ],
  };
}
