import type { GridPosition } from "shared";
import { Enemy } from "../Entity.js";
import type { TurnContext } from "../TurnContext.js";

/**
 * Wisp — a fragile, erratic spirit that blinks around the room.
 * Very fast (speed 5) but only 1 HP. Mostly moves randomly,
 * but occasionally locks onto the player and darts toward them.
 * Becomes aggressive when close (distance <= 3).
 * Has a high dodge rating (9/12).
 */
export class WispEnemy extends Enemy {
  private agitated = false;

  constructor(pos: GridPosition) {
    super(pos, { hp: 1, maxHp: 1, name: "Wisp", accuracy: 10, damage: 2, dodgeRating: 9 }, 0x7ec8e3, 5);
    this.lightRadius = 3;
    this.lightColor = 0x4488cc;
    this.lightIntensity = 0.2;
  }

  decideTurn(ctx: TurnContext): void {
    const player = this.findNearest("player", ctx);
    const dist = player ? this.distanceTo(player.pos) : Infinity;

    this.agitated = dist <= 3;

    // Move first (skip if already adjacent and agitated)
    for (let i = 0; i < this.speed; i++) {
      if (this.agitated && player && this.isAdjacentTo(player.pos)) break;
      if (this.agitated && player) {
        this.moveToward(player.pos, ctx, "slide");
      } else if (player && Math.random() < 0.2) {
        this.moveToward(player.pos, ctx, "slide");
      } else {
        this.moveRandom(ctx, "slide");
      }
    }

    // Then attack if adjacent and agitated (same rule as player: move then attack)
    if (this.agitated && player && this.isAdjacentTo(player.pos)) {
      ctx.combat.attack(this, player);
    }
  }
}
