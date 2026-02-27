import type { GridPosition } from "shared";
import { Enemy } from "../Entity.js";
import type { TurnContext } from "../TurnContext.js";

/**
 * Tracker — a simple enemy that relentlessly pathfinds toward the player.
 * Speed 3 (standard). Exists purely to stress-test A* through maze corridors.
 */
export class TrackerEnemy extends Enemy {
  constructor(pos: GridPosition) {
    super(pos, { hp: 5, maxHp: 5, name: "Tracker", accuracy: 8, damage: 3 }, 0xe74c3c, 3);
  }

  decideTurn(ctx: TurnContext): void {
    const player = this.findNearest("player", ctx);
    if (!player) return;

    // Move first (skip if already adjacent)
    for (let i = 0; i < this.speed; i++) {
      if (this.isAdjacentTo(player.pos)) break;
      this.moveToward(player.pos, ctx, "slide");
    }

    // Then attack if adjacent (same rule as player: move then attack)
    if (this.isAdjacentTo(player.pos)) {
      ctx.combat.attack(this, player);
    }
  }
}
