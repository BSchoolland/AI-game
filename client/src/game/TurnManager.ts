import type { Direction, GridPosition } from "shared";
import type { Entity, Enemy, Player } from "./Entity.js";
import type { Room } from "./Room.js";
import type { TurnContext } from "./TurnContext.js";
import { CombatSystem } from "./CombatSystem.js";

export type TurnCallback = (turnNumber: number) => void;

export class TurnManager {
  readonly room: Room;
  readonly player: Player;
  enemies: Enemy[];
  readonly combat: CombatSystem;
  private turnNumber = 0;
  private listeners: TurnCallback[] = [];
  onPlayerDeath: (() => void) | null = null;

  constructor(room: Room, player: Player, enemies: Enemy[]) {
    this.room = room;
    this.player = player;
    this.enemies = enemies;
    this.combat = new CombatSystem();
  }

  get turn(): number {
    return this.turnNumber;
  }

  get allEntities(): Entity[] {
    return [this.player, ...this.enemies];
  }

  onTurnEnd(cb: TurnCallback): void {
    this.listeners.push(cb);
  }

  // === Phased turn API ===

  /** Phase 0: Snapshot all entity starting positions and clear turn events. */
  beginTurn(): void {
    this.combat.clearTurnEvents();
    for (const entity of this.allEntities) {
      entity.clearPath();
      entity.path.push({ pos: { ...entity.pos }, style: "slide" });
    }
  }

  /** Phase 1a: Move the player along a pre-computed path. */
  movePlayer(path: GridPosition[]): void {
    for (let i = 1; i < path.length; i++) {
      this.player.pos = { ...path[i] };
      this.player.path.push({ pos: { ...path[i] }, style: "slide" });
    }
  }

  /** Phase 1b: Move the player in a single direction. */
  movePlayerDir(dir: Direction): void {
    this.player.tryMove(dir, this.room, this.allEntities);
  }

  /** Phase 1c: Player attacks a target. */
  playerAttack(target: Entity): AttackResult {
    return this.combat.attack(this.player, target);
  }

  /** Phase 2: Run enemy turns, remove dead, advance turn counter. */
  finishTurn(): void {
    const ctx: TurnContext = { room: this.room, entities: this.allEntities, combat: this.combat };
    const sorted = [...this.enemies].sort((a, b) => {
      const da = Math.abs(a.pos.x - this.player.pos.x) + Math.abs(a.pos.y - this.player.pos.y);
      const db = Math.abs(b.pos.x - this.player.pos.x) + Math.abs(b.pos.y - this.player.pos.y);
      return da - db;
    });
    for (const enemy of sorted) {
      if (enemy.stats.hp <= 0) continue;
      enemy.decideTurn(ctx);
    }

    this.enemies = this.combat.removeDeadEnemies(this.enemies);

    this.turnNumber++;
    for (const cb of this.listeners) {
      cb(this.turnNumber);
    }

    if (this.player.stats.hp <= 0 && this.onPlayerDeath) {
      this.onPlayerDeath();
    }
  }

  // === Convenience one-shot methods (for simple flows) ===

  submitPlayerAction(action: Direction | "wait"): void {
    this.beginTurn();
    if (action !== "wait") {
      this.movePlayerDir(action);
    }
    this.finishTurn();
  }

  submitPlayerPath(path: GridPosition[]): void {
    this.beginTurn();
    this.movePlayer(path);
    this.finishTurn();
  }

  submitPlayerAttack(target: Entity): void {
    this.beginTurn();
    this.playerAttack(target);
    this.finishTurn();
  }
}

// Re-export for convenience
import type { AttackResult } from "./CombatSystem.js";
export type { AttackResult };
