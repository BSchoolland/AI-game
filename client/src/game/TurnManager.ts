import type { GridPosition } from "shared";
import type { Entity, Enemy, Player } from "./Entity.js";
import type { Room } from "./Room.js";
import type { TurnContext } from "./TurnContext.js";
import { CombatSystem } from "./CombatSystem.js";

export type TurnCallback = (turnNumber: number) => void;

export class TurnManager {
  readonly room: Room;
  players: Player[];
  enemies: Enemy[];
  readonly combat: CombatSystem;
  private turnNumber = 0;
  private listeners: TurnCallback[] = [];
  onPlayerDeath: (() => void) | null = null;

  constructor(room: Room, players: Player[], enemies: Enemy[]) {
    this.room = room;
    this.players = players;
    this.enemies = enemies;
    this.combat = new CombatSystem();
  }

  get turn(): number {
    return this.turnNumber;
  }

  get allEntities(): Entity[] {
    return [...this.players, ...this.enemies];
  }

  get livingPlayers(): Player[] {
    return this.players.filter((p) => p.hp > 0);
  }

  onTurnEnd(cb: TurnCallback): void {
    this.listeners.push(cb);
  }

  // === Phased turn API ===

  /** Phase 0: Snapshot all entity starting positions and clear turn events. */
  beginTurn(): void {
    this.combat.clearTurnEvents();
    this.combat.room = this.room;
    this.combat.entities = this.allEntities;

    for (const entity of this.allEntities) {
      entity.clearPath();
      entity.path.push({ pos: { ...entity.pos }, style: "slide" });
    }

    // Fire onTurnStart hooks for all player items
    for (const player of this.livingPlayers) {
      const hookCtx = { owner: player, room: this.room, entities: this.allEntities, combat: this.combat };
      for (const item of player.getEquippedItems()) {
        item.hooks?.onTurnStart?.(hookCtx);
      }
    }
  }

  /** Move a player along a pre-computed path. */
  movePlayer(player: Player, path: GridPosition[]): void {
    for (let i = 1; i < path.length; i++) {
      player.pos = { ...path[i] };
      player.path.push({ pos: { ...path[i] }, style: "slide" });
    }
  }

  /** Player attacks a target (sync — Game.ts handles visuals). */
  playerAttack(attacker: Player, target: Entity): AttackResult {
    return this.combat.attack(attacker, target);
  }

  /** Get enemies sorted by distance to nearest living player (closest first). */
  getSortedEnemies(): Enemy[] {
    const living = this.livingPlayers;
    return [...this.enemies].sort((a, b) => {
      const da = Math.min(...living.map((p) => Math.abs(a.pos.x - p.pos.x) + Math.abs(a.pos.y - p.pos.y)));
      const db = Math.min(...living.map((p) => Math.abs(b.pos.x - p.pos.x) + Math.abs(b.pos.y - p.pos.y)));
      return da - db;
    });
  }

  /** Run a single enemy's turn. Returns new attacks made during this turn. */
  runSingleEnemyTurn(enemy: Enemy): AttackResult[] {
    if (enemy.hp <= 0) return [];

    const ctx: TurnContext = { room: this.room, entities: this.allEntities, combat: this.combat };
    const eventsBefore = this.combat.turnEvents.length;
    enemy.decideTurn(ctx);
    return this.combat.turnEvents.slice(eventsBefore);
  }

  /** Remove dead enemies immediately (e.g. after player attack, before enemy turns). */
  removeDeadEnemies(): void {
    this.enemies = this.combat.removeDeadEnemies(this.enemies);
  }

  /** Post-enemy cleanup: remove dead, advance turn counter, fire callbacks + death check. */
  endTurn(): void {
    this.removeDeadEnemies();

    // Fire onTurnEnd hooks for all living player items
    for (const player of this.livingPlayers) {
      const hookCtx = { owner: player, room: this.room, entities: this.allEntities, combat: this.combat };
      for (const item of player.getEquippedItems()) {
        item.hooks?.onTurnEnd?.(hookCtx);
      }
    }

    // Tick modifier durations on all entities
    for (const entity of this.allEntities) {
      entity.tickModifiers();
    }

    this.turnNumber++;
    for (const cb of this.listeners) {
      cb(this.turnNumber);
    }

    // Game over only if ALL players are dead
    if (this.players.every((p) => p.hp <= 0) && this.onPlayerDeath) {
      this.onPlayerDeath();
    }
  }
}

// Re-export for convenience
import type { AttackResult } from "./CombatSystem.js";
export type { AttackResult };
