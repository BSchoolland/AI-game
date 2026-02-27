import type { GridPosition } from "shared";
import { Enemy } from "../Entity.js";
import type { TurnContext } from "../TurnContext.js";

export class SlimeEnemy extends Enemy {
  constructor(pos: GridPosition) {
    super(pos, { hp: 3, maxHp: 3, name: "Slime", accuracy: 6, damage: 2 }, 0x44bd32, 2);
  }

  decideTurn(ctx: TurnContext): void {
    const player = this.findNearest("player", ctx);

    // Move first (skip if already adjacent to player)
    for (let i = 0; i < this.speed; i++) {
      if (player && this.isAdjacentTo(player.pos)) break;
      if (player && Math.random() < 0.5) {
        this.moveToward(player.pos, ctx, "leap");
      } else {
        this.moveRandom(ctx, "leap");
      }
    }

    // Then attack if adjacent (same rule as player: move then attack)
    if (player && this.isAdjacentTo(player.pos) && Math.random() < 0.5) {
      ctx.combat.attack(this, player);
    }
  }
}
