import type { Direction, GridPosition } from "shared";
import type { Entity, Enemy, Player } from "./Entity.js";
import type { Room } from "./Room.js";
import type { TurnContext } from "./TurnContext.js";

export type TurnCallback = (turnNumber: number) => void;

export class TurnManager {
  readonly room: Room;
  readonly player: Player;
  readonly enemies: Enemy[];
  private turnNumber = 0;
  private listeners: TurnCallback[] = [];

  constructor(room: Room, player: Player, enemies: Enemy[]) {
    this.room = room;
    this.player = player;
    this.enemies = enemies;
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

  submitPlayerAction(action: Direction | "wait"): void {
    // Snapshot starting positions for animation paths
    for (const entity of this.allEntities) {
      entity.clearPath();
      entity.path.push({ pos: { ...entity.pos }, style: "slide" });
    }

    // Player acts
    if (action !== "wait") {
      this.player.tryMove(action, this.room, this.allEntities);
    }

    this.runEnemiesAndAdvance();
  }

  /** Walk the player along a pre-computed path, then run enemy turns. */
  submitPlayerPath(path: GridPosition[]): void {
    // Snapshot starting positions for animation paths
    for (const entity of this.allEntities) {
      entity.clearPath();
      entity.path.push({ pos: { ...entity.pos }, style: "slide" });
    }

    // Walk player through each position in the path (skip index 0, which is current pos)
    for (let i = 1; i < path.length; i++) {
      this.player.pos = { ...path[i] };
      this.player.path.push({ pos: { ...path[i] }, style: "slide" });
    }

    this.runEnemiesAndAdvance();
  }

  private runEnemiesAndAdvance(): void {
    const ctx: TurnContext = { room: this.room, entities: this.allEntities };
    const sorted = [...this.enemies].sort((a, b) => {
      const da = Math.abs(a.pos.x - this.player.pos.x) + Math.abs(a.pos.y - this.player.pos.y);
      const db = Math.abs(b.pos.x - this.player.pos.x) + Math.abs(b.pos.y - this.player.pos.y);
      return da - db;
    });
    for (const enemy of sorted) {
      enemy.decideTurn(ctx);
    }

    this.turnNumber++;
    for (const cb of this.listeners) {
      cb(this.turnNumber);
    }
  }
}
