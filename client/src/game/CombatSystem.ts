import type { EntityId, GridPosition } from "shared";
import type { Entity, Enemy } from "./Entity.js";
import { rollD20, rollDice, parseDice } from "./dice.js";

export interface AttackResult {
  hit: boolean;
  critical: boolean;
  attackRoll: number;
  attackTotal: number;
  defenderAC: number;
  damageTotal: number;
  damageRolls: number[];
  attackerName: string;
  defenderName: string;
  attackerId: EntityId;
  attackerPos: GridPosition;
  targetId: EntityId;
  targetPos: GridPosition;
}

export class CombatSystem {
  recentEvents: AttackResult[] = [];
  /** Events from the current turn only — cleared each turn for animation. */
  turnEvents: AttackResult[] = [];

  clearTurnEvents(): void {
    this.turnEvents = [];
  }

  attack(attacker: Entity, defender: Entity): AttackResult {
    const attackRoll = rollD20();
    const attackTotal = attackRoll + attacker.stats.attackBonus;
    const defenderAC = defender.stats.ac;

    const critical = attackRoll === 20;
    const fumble = attackRoll === 1;
    const hit = !fumble && (critical || attackTotal >= defenderAC);

    let damageTotal = 0;
    let damageRolls: number[] = [];

    if (hit) {
      const result = rollDice(attacker.stats.damageDice);
      damageRolls = result.rolls;
      damageTotal = result.total;

      if (critical) {
        const parsed = parseDice(attacker.stats.damageDice);
        const bonusRolls: number[] = [];
        for (let i = 0; i < parsed.count; i++) {
          bonusRolls.push(Math.floor(Math.random() * parsed.sides) + 1);
        }
        damageRolls = [...damageRolls, ...bonusRolls];
        damageTotal += bonusRolls.reduce((a, b) => a + b, 0);
      }

      defender.stats.hp = Math.max(0, defender.stats.hp - damageTotal);
    }

    const event: AttackResult = {
      hit,
      critical,
      attackRoll,
      attackTotal,
      defenderAC,
      damageTotal,
      damageRolls,
      attackerName: attacker.stats.name,
      defenderName: defender.stats.name,
      attackerId: attacker.id,
      attackerPos: { ...attacker.pos },
      targetId: defender.id,
      targetPos: { ...defender.pos },
    };

    this.recentEvents.push(event);
    if (this.recentEvents.length > 8) {
      this.recentEvents.shift();
    }

    this.turnEvents.push(event);

    return event;
  }

  removeDeadEnemies(enemies: Enemy[]): Enemy[] {
    return enemies.filter((e) => e.stats.hp > 0);
  }
}
