import type { EntityId } from "shared";
import type { Player } from "./Entity.js";

export interface CharacterActions {
  hasMove: boolean;
  maxMoveSteps: number;
  hasAttack: boolean;
}

export class ActionTracker {
  private actions = new Map<EntityId, CharacterActions>();

  resetForTurn(players: Player[]): void {
    this.actions.clear();
    for (const player of players) {
      if (player.hp <= 0) continue;
      this.actions.set(player.id, {
        hasMove: true,
        maxMoveSteps: player.inventory.getMaxMoveSteps(),
        hasAttack: true,
      });
    }
  }

  get(id: EntityId): CharacterActions | undefined {
    return this.actions.get(id);
  }

  spendMove(id: EntityId): void {
    const a = this.actions.get(id);
    if (!a) return;
    a.hasMove = false;
  }

  spendAttack(id: EntityId): void {
    const a = this.actions.get(id);
    if (!a) return;
    a.hasAttack = false;
  }

  allSpent(): boolean {
    for (const a of this.actions.values()) {
      if (a.hasMove || a.hasAttack) return false;
    }
    return true;
  }
}
