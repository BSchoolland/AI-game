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
      { stat: "accuracy", phase: "flat", value: 10, source: "Dagger" },
      { stat: "damage", phase: "flat", value: 2, source: "Dagger" },
    ],
  };
}
