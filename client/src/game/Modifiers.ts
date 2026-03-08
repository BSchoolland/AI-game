import type { Entity } from "./Entity.js";
import type { Room } from "./Room.js";
import type { CombatSystem, AttackResult } from "./CombatSystem.js";

// === Modifier System ===

export type ModifierPhase = "flat" | "multiply" | "override";

export interface ModifierContext {
  owner: Entity;
  room: Room;
  entities: Entity[];
}

export interface StatModifier {
  /** Which stat this modifier affects (key of EntityStats, or custom). */
  stat: string;
  /** When in the resolution pipeline this applies. */
  phase: ModifierPhase;
  /** The modifier value: additive for flat, multiplier for multiply, absolute for override. */
  value: number;
  /** Human-readable source, e.g. "Sword", "Poison debuff". */
  source: string;
  /** Optional condition — modifier only applies when this returns true. */
  condition?: (ctx: ModifierContext) => boolean;
  /** Turns remaining. undefined = permanent (gear). 0 = expires this tick. */
  duration?: number;
}

/**
 * Resolve a single stat through the modifier pipeline: base → flat → multiply → override.
 */
export function resolveStat(
  base: number,
  modifiers: StatModifier[],
  stat: string,
  ctx: ModifierContext,
): number {
  const relevant = modifiers.filter(
    (m) => m.stat === stat && (!m.condition || m.condition(ctx)),
  );

  let value = base;
  for (const m of relevant) {
    if (m.phase === "flat") value += m.value;
  }
  for (const m of relevant) {
    if (m.phase === "multiply") value *= m.value;
  }
  for (const m of relevant) {
    if (m.phase === "override") value = m.value;
  }
  return Math.floor(value);
}

/**
 * Decrement durations and remove expired modifiers. Returns the surviving modifiers.
 */
export function tickModifiers(modifiers: StatModifier[]): StatModifier[] {
  return modifiers.filter((m) => {
    if (m.duration === undefined) return true; // permanent
    m.duration--;
    return m.duration > 0;
  });
}

// === Item Hooks ===

export interface ItemEventContext {
  owner: Entity;
  target?: Entity;
  room: Room;
  entities: Entity[];
  combat: CombatSystem;
  result?: AttackResult;
}

export interface ItemHooks {
  onAttackHit?: (ctx: ItemEventContext) => void;
  onAttackMiss?: (ctx: ItemEventContext) => void;
  onDefend?: (ctx: ItemEventContext) => void;
  onBlockSuccess?: (ctx: ItemEventContext) => void;
  onTurnStart?: (ctx: ItemEventContext) => void;
  onTurnEnd?: (ctx: ItemEventContext) => void;
  onUse?: (ctx: ItemEventContext) => void;
  onEquip?: (ctx: ItemEventContext) => void;
  onUnequip?: (ctx: ItemEventContext) => void;
  onMove?: (ctx: ItemEventContext) => void;
  onKill?: (ctx: ItemEventContext) => void;
}
