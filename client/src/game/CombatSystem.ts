import type { EntityId, GridPosition } from "shared";
import type { Entity, Enemy } from "./Entity.js";
import { roll2d6, type Roll2d6Result } from "./dice.js";
import type { ItemEventContext } from "./Modifiers.js";
import type { Room } from "./Room.js";

export type DefenseType = "dodge" | "block";

export interface DefenseResult {
  type: DefenseType | "none" | "pending";
  roll?: Roll2d6Result;
  accuracy?: number;
  success: boolean;
  damageNegated: number;
}

export interface AttackResult {
  attackerName: string;
  defenderName: string;
  attackerId: EntityId;
  targetId: EntityId;
  attackerPos: GridPosition;
  targetPos: GridPosition;
  attackRoll: Roll2d6Result;
  accuracy: number;
  hit: boolean;
  rawDamage: number;
  defense: DefenseResult;
  finalDamage: number;
  isPlayerAttack: boolean;
  isPlayerDefending: boolean;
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
   * Synchronous attack resolution.
   * - If defender is NOT the player: fully resolves (enemy defense auto-rolled, damage applied).
   * - If defender IS the player and attack hits: defense = "pending", NO damage applied.
   *   Game.ts must call resolveDefense() or resolveNoDefense() later.
   */
  attack(attacker: Entity, defender: Entity): AttackResult {
    const isPlayerAttack = attacker.entityType === "player";
    const isPlayerDefending = defender.entityType === "player";

    const attackRoll = roll2d6();
    const accuracy = attacker.stats.accuracy;
    const hit = attackRoll.total <= accuracy;

    let rawDamage = attacker.stats.damage;
    let defense: DefenseResult = { type: "none", success: false, damageNegated: 0 };
    let finalDamage = 0;

    if (hit) {
      if (isPlayerDefending) {
        // Defer defense resolution — Game.ts will handle interactively
        defense = { type: "pending", success: false, damageNegated: 0 };
        finalDamage = 0; // Will be set by resolveDefense/resolveNoDefense
      } else {
        // Auto-resolve enemy defense
        defense = this.autoResolveDefense(defender);
        if (defense.success && defense.type === "dodge") {
          finalDamage = 0;
        } else if (defense.success && defense.type === "block") {
          finalDamage = Math.max(0, rawDamage - defense.damageNegated);
        } else {
          finalDamage = rawDamage;
        }
        defender.hp = Math.max(0, defender.hp - finalDamage);
      }
    }

    const event: AttackResult = {
      attackerName: attacker.stats.name,
      defenderName: defender.stats.name,
      attackerId: attacker.id,
      targetId: defender.id,
      attackerPos: { ...attacker.pos },
      targetPos: { ...defender.pos },
      attackRoll,
      accuracy,
      hit,
      rawDamage,
      defense,
      finalDamage,
      isPlayerAttack,
      isPlayerDefending,
    };

    this.recentEvents.push(event);
    if (this.recentEvents.length > 8) {
      this.recentEvents.shift();
    }
    this.turnEvents.push(event);

    // Fire item hooks (only for fully resolved attacks — player defense deferred)
    if (hit && !isPlayerDefending) {
      this.fireHook(attacker, "onAttackHit", defender, event);
      this.fireHook(defender, "onDefend", attacker, event);
      if (defense.success && defense.type === "block") {
        this.fireHook(defender, "onBlockSuccess", attacker, event);
      }
      if (defender.hp <= 0) {
        this.fireHook(attacker, "onKill", defender, event);
      }
    } else if (!hit) {
      this.fireHook(attacker, "onAttackMiss", defender, event);
    }

    return event;
  }

  /** Resolve player defense interactively. Rolls defense dice, applies damage, mutates result. */
  resolveDefense(result: AttackResult, choice: DefenseType, defender: Entity): void {
    const roll = roll2d6();

    if (choice === "dodge") {
      const rating = defender.stats.dodgeRating!;
      const success = roll.total <= rating;
      result.defense = { type: "dodge", roll, accuracy: rating, success, damageNegated: success ? Infinity : 0 };
    } else {
      const blockAcc = defender.stats.blockAccuracy!;
      const blockStr = defender.stats.blockStrength!;
      const success = roll.total <= blockAcc;
      result.defense = { type: "block", roll, accuracy: blockAcc, success, damageNegated: success ? blockStr : 0 };
    }

    // Apply damage
    if (result.defense.success && result.defense.type === "dodge") {
      result.finalDamage = 0;
    } else if (result.defense.success && result.defense.type === "block") {
      result.finalDamage = Math.max(0, result.rawDamage - result.defense.damageNegated);
    } else {
      result.finalDamage = result.rawDamage;
    }
    defender.hp = Math.max(0, defender.hp - result.finalDamage);

    // Fire deferred hooks now that defense is resolved
    this.fireHook(defender, "onDefend", undefined, result);
    if (result.defense.success && result.defense.type === "block") {
      this.fireHook(defender, "onBlockSuccess", undefined, result);
    }
  }

  /** Apply raw damage when player has no defense options. Mutates result. */
  resolveNoDefense(result: AttackResult, defender: Entity): void {
    result.defense = { type: "none", success: false, damageNegated: 0 };
    result.finalDamage = result.rawDamage;
    defender.hp = Math.max(0, defender.hp - result.finalDamage);
  }

  /** Get available defense options for an entity. */
  getDefenseOptions(defender: Entity): DefenseType[] {
    const options: DefenseType[] = [];
    if (defender.stats.dodgeRating != null && defender.stats.dodgeRating > 0) {
      options.push("dodge");
    }
    if (defender.stats.blockAccuracy != null && defender.stats.blockAccuracy > 0) {
      options.push("block");
    }
    return options;
  }

  /** Silently roll defense for an enemy (non-player). */
  private autoResolveDefense(defender: Entity): DefenseResult {
    const options = this.getDefenseOptions(defender);
    if (options.length === 0) {
      return { type: "none", success: false, damageNegated: 0 };
    }

    const choice = options.includes("dodge") ? "dodge" : options[0];
    const roll = roll2d6();

    if (choice === "dodge") {
      const rating = defender.stats.dodgeRating!;
      const success = roll.total <= rating;
      return { type: "dodge", roll, accuracy: rating, success, damageNegated: success ? Infinity : 0 };
    }

    const blockAcc = defender.stats.blockAccuracy!;
    const blockStr = defender.stats.blockStrength!;
    const success = roll.total <= blockAcc;
    return { type: "block", roll, accuracy: blockAcc, success, damageNegated: success ? blockStr : 0 };
  }

  removeDeadEnemies(enemies: Enemy[]): Enemy[] {
    return enemies.filter((e) => e.hp > 0);
  }
}
