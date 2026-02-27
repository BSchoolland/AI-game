import type { GridPosition } from "shared";
import { Enemy } from "../Entity.js";
import type { TurnContext } from "../TurnContext.js";

export class SlimeEnemy extends Enemy {
  constructor(pos: GridPosition) {
    super(pos, { hp: 3, maxHp: 3, name: "Slime", ac: 8, attackBonus: 1, damageDice: "1d4" }, 0x44bd32, 2);
  }

  decideTurn(ctx: TurnContext): void {
    const player = this.findNearest("player", ctx);

    for (let i = 0; i < this.speed; i++) {
      if (player && this.isAdjacentTo(player.pos) && Math.random() < 0.5) {
        ctx.combat.attack(this, player);
        return;
      }
      if (player && Math.random() < 0.5) {
        this.moveToward(player.pos, ctx, "leap");
      } else {
        this.moveRandom(ctx, "leap");
      }
    }
  }
}
