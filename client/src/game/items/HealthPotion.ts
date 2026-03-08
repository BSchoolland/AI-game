import type { Item } from "../Inventory.js";
import { itemId } from "../Inventory.js";

export function createHealthPotion(): Item {
  return {
    id: itemId(),
    name: "Health Potion",
    type: "consumable",
    modifiers: [],
    quickUse: true,
    hooks: {
      onUse(ctx) {
        const owner = ctx.owner;
        owner.hp = Math.min(owner.hp + 5, owner.stats.maxHp);
      },
    },
  };
}
