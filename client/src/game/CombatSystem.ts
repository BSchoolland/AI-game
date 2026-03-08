import type { EntityId, GridPosition } from "shared";
import type { Entity, Enemy } from "./Entity.js";
import type { ItemEventContext } from "./Modifiers.js";
import type { Room } from "./Room.js";

export interface AttackResult {
  attackerName: string;
  defenderName: string;
  attackerId: EntityId;
  targetId: EntityId;
  attackerPos: GridPosition;
  targetPos: GridPosition;
  rawDamage: number;
  finalDamage: number;
  isPlayerAttack: boolean;
}

export class CombatSystem {
  recentEvents: AttackResult[] = [];
  /** Events from the current turn only — cleared each turn for animation. */
  turnEvents: AttackResult[] = [];

  /** Set by TurnManager each turn so hooks have room/entity context. */
  room: Room | null = null;
  entities: Entity[] = [];

  clearTurnEvents(): void {
    this.turnEvents = [];
  }

  /** Build an ItemEventContext for hook calls. */
  private hookCtx(owner: Entity, target?: Entity, result?: AttackResult): ItemEventContext {
    return { owner, target, room: this.room!, entities: this.entities, combat: this, result };
  }

  /** Fire a named hook on all equipped items of an entity. */
  private fireHook(entity: Entity, hook: keyof import("./Modifiers.js").ItemHooks, target?: Entity, result?: AttackResult): void {
    const ctx = this.hookCtx(entity, target, result);
    for (const item of entity.getEquippedItems()) {
      const fn = item.hooks?.[hook];
      if (fn) (fn as (ctx: ItemEventContext) => void)(ctx);
    }
  }

  /**
   * Deterministic attack resolution. Always hits.
   * Damage reduced by defender's damageReduction (minimum 1 damage).
   */
  attack(attacker: Entity, defender: Entity): AttackResult {
    const isPlayerAttack = attacker.entityType === "player";

    const rawDamage = attacker.stats.damage;
    const finalDamage = Math.max(1, rawDamage - (defender.stats.damageReduction ?? 0));
    defender.hp = Math.max(0, defender.hp - finalDamage);

    const event: AttackResult = {
      attackerName: attacker.stats.name,
      defenderName: defender.stats.name,
      attackerId: attacker.id,
      targetId: defender.id,
      attackerPos: { ...attacker.pos },
      targetPos: { ...defender.pos },
      rawDamage,
      finalDamage,
      isPlayerAttack,
    };

    this.recentEvents.push(event);
    if (this.recentEvents.length > 8) {
      this.recentEvents.shift();
    }
    this.turnEvents.push(event);

    // Fire item hooks
    this.fireHook(attacker, "onAttackHit", defender, event);
    this.fireHook(defender, "onDefend", attacker, event);
    if (defender.hp <= 0) {
      this.fireHook(attacker, "onKill", defender, event);
    }

    return event;
  }

  removeDeadEnemies(enemies: Enemy[]): Enemy[] {
    return enemies.filter((e) => e.hp > 0);
  }
}
