import type { Item } from "../Inventory.js";
import { itemId } from "../Inventory.js";

export function createGreataxe(): Item {
  return {
    id: itemId(),
    name: "Greataxe",
    type: "weapon",
    slot: "weapon",
    hands: 2,
    modifiers: [
      { stat: "accuracy", phase: "flat", value: 7, source: "Greataxe" },
      { stat: "damage", phase: "flat", value: 7, source: "Greataxe" },
    ],
  };
}
