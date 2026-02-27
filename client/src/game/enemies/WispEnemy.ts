import type { GridPosition } from "shared";
import { Enemy } from "../Entity.js";
import type { TurnContext } from "../TurnContext.js";

/**
 * Wisp — a fragile, erratic spirit that blinks around the room.
 * Very fast (speed 5) but only 1 HP. Mostly moves randomly,
 * but occasionally locks onto the player and darts toward them.
 * Becomes aggressive when close (distance <= 3).
 */
export class WispEnemy extends Enemy {
  private agitated = false;

  constructor(pos: GridPosition) {
    super(pos, { hp: 1, maxHp: 1, name: "Wisp", ac: 15, attackBonus: 4, damageDice: "1d3" }, 0x7ec8e3, 5);
  }

  decideTurn(ctx: TurnContext): void {
    const player = this.findNearest("player", ctx);
    const dist = player ? this.distanceTo(player.pos) : Infinity;

    // Become agitated when the player gets close
    this.agitated = dist <= 3;

    for (let i = 0; i < this.speed; i++) {
      if (this.agitated && player && this.isAdjacentTo(player.pos)) {
        ctx.combat.attack(this, player);
        return;
      }
      if (this.agitated && player) {
        // When agitated: dart toward the player
        this.moveToward(player.pos, ctx, "blink");
      } else if (player && Math.random() < 0.2) {
        // Occasionally lunge toward the player from afar
        this.moveToward(player.pos, ctx, "blink");
      } else {
        // Otherwise blink around erratically
        this.moveRandom(ctx, "blink");
      }
    }
  }
}
