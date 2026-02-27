import type { Direction } from "shared";
import type { Entity, Enemy, Player } from "./Entity.js";
import type { Room } from "./Room.js";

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
    // Player acts
    if (action !== "wait") {
      this.player.tryMove(action, this.room, this.allEntities);
    }

    // Enemies act
    for (const enemy of this.enemies) {
      const decision = enemy.decideTurn(this.room, this.allEntities);
      if (decision !== "wait") {
        enemy.tryMove(decision, this.room, this.allEntities);
      }
    }

    this.turnNumber++;
    for (const cb of this.listeners) {
      cb(this.turnNumber);
    }
  }
}
