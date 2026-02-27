import type { Direction } from "shared";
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

    // Enemies act
    const ctx: TurnContext = { room: this.room, entities: this.allEntities };
    for (const enemy of this.enemies) {
      enemy.decideTurn(ctx);
    }

    this.turnNumber++;
    for (const cb of this.listeners) {
      cb(this.turnNumber);
    }
  }
}
